// Hono application: loopback-only local API plus the built Studio bundle.
import { Hono, type Context } from 'hono'
import { join } from 'node:path'
import { SOURCE_FORMAT_VERSION } from '../core/schema.ts'
import { formatIssue, loadProject } from '../core/validate.ts'
import { SERVICE_NAME, SERVICE_VERSION } from './config.ts'
import { REFERENCE_PROJECTS, SourceReadError, readSourceDirectory, type ReferenceProjectId } from './examples.ts'
import { serveStaticFile } from './static.ts'
import { MAX_UPLOAD_BYTES } from './images.ts'
import { registerMediaRoutes } from './media-routes.ts'
import { fileResponse } from './range.ts'
import type { JobManager } from '../build/jobs.ts'
import { MAX_DOCUMENT_BYTES, WorkspaceError, type Workspace } from './workspace.ts'
import { TEMPLATES, instantiateBrief } from '../core/template.ts'
import { readdir, readFile } from 'node:fs/promises'
import type { ToolReport } from './tools.ts'

export type AppOptions = {
  /** Project root (contains examples/). */
  root: string
  /** Built web bundle to serve; omitted in development where Vite serves the UI. */
  staticDir?: string
  mode: 'development' | 'production' | 'test'
  tools: ToolReport[]
  startedAt?: number
  /** Local project store. Without it, the service is read-only (reference preview only). */
  workspace?: Workspace
  /** Media jobs (M3). Without it, building and video import are unavailable. */
  jobs?: JobManager
}

/** Writes must carry this header. A foreign page cannot add it without a CORS preflight, which is never granted. */
export const CLIENT_HEADER = 'x-immersive-client'

const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]'])

function hostnameOf(hostHeader: string | undefined): string | undefined {
  if (!hostHeader) return undefined
  const m = hostHeader.match(/^(\[[^\]]+\]|[^:]+)(?::\d+)?$/)
  return m?.[1]?.toLowerCase()
}

export function isLoopbackHost(hostHeader: string | undefined): boolean {
  const name = hostnameOf(hostHeader)
  return name !== undefined && LOOPBACK_HOSTNAMES.has(name)
}

export function isLoopbackOrigin(origin: string | undefined): boolean {
  if (!origin) return true
  try {
    const url = new URL(origin)
    return (url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK_HOSTNAMES.has(url.hostname.toLowerCase())
  } catch {
    return false
  }
}

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join('; ')

/**
 * Loopback-only guards shared by the Studio and the Player services: Host and
 * Origin must be local, writes need the client header (CSRF), no CORS, and the
 * production bundle gets a strict Content-Security-Policy.
 */
export function installLocalGuards(app: Hono, mode: AppOptions['mode']): void {
  app.use('*', async (c, next) => {
    if (!isLoopbackHost(c.req.header('host'))) return c.json({ error: 'Host not allowed. The service is local-only.' }, 403)
    if (!isLoopbackOrigin(c.req.header('origin'))) return c.json({ error: 'Origin not allowed.' }, 403)
    const method = c.req.method
    if (method !== 'GET' && method !== 'HEAD' && c.req.header(CLIENT_HEADER) !== 'studio') {
      return c.json({ error: 'Changes must come from the local app (missing request header).' }, 403)
    }
    await next()
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'no-referrer')
    c.header('Cross-Origin-Opener-Policy', 'same-origin')
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=()')
    if (mode === 'production') c.header('Content-Security-Policy', CONTENT_SECURITY_POLICY)
  })
}

export function createApp(options: AppOptions): Hono {
  const app = new Hono()
  const startedAt = options.startedAt ?? Date.now()

  // Reject requests that did not arrive on a loopback host (DNS rebinding) or
  // that come from a foreign page. No permissive CORS headers are ever sent.
  installLocalGuards(app, options.mode)

  app.get('/api/health', (c) => {
    const missing = options.tools.filter((t) => !t.available)
    return c.json({
      ok: true,
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      mode: options.mode,
      runtime: { bun: Bun.version, platform: process.platform },
      formats: { source: SOURCE_FORMAT_VERSION, package: '1.0.0' },
      capabilities: {
        sourcePreview: true,
        simulatedLighting: true,
        saving: Boolean(options.workspace),
        rendering: Boolean(options.jobs && options.tools.every((t) => t.available)),
        physicalOutput: false,
      },
      outputMode: 'simulation',
      tools: options.tools.map(({ name, available, version, neededBy }) => ({ name, available, version, neededBy })),
      missingOptional: missing.map((t) => ({ name: t.name, neededBy: t.neededBy })),
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    })
  })

  // Read-only trusted reference projects. Raw documents are returned after the
  // server has validated them with the same core loader the browser uses.
  app.get('/api/reference/:id', async (c) => {
    const id = c.req.param('id')
    if (!Object.hasOwn(REFERENCE_PROJECTS, id)) return c.json({ error: `Unknown reference project ${id}` }, 404)
    try {
      const docs = await readSourceDirectory(join(options.root, REFERENCE_PROJECTS[id as ReferenceProjectId]))
      const result = loadProject(docs)
      if (!result.ok) return c.json({ error: 'Reference project failed validation', issues: result.errors.map(formatIssue) }, 422)
      return c.json({ id, readOnly: true, documents: docs, warnings: result.warnings.map(formatIssue) })
    } catch (error) {
      if (error instanceof SourceReadError) return c.json({ error: error.message }, 422)
      return c.json({ error: 'Could not read the reference project' }, 500)
    }
  })

  // ---- Sample briefs (read-only inputs for create-from-template).
  app.get('/api/briefs', async (c) => {
    const dir = join(options.root, 'examples', 'briefs')
    const briefs = []
    for (const name of (await readdir(dir).catch(() => [] as string[])).filter((n) => /^[a-z0-9-]+\.json$/.test(n)).sort()) {
      try {
        const brief = JSON.parse(await readFile(join(dir, name), 'utf8'))
        const check = instantiateBrief(brief)
        briefs.push({ name, brief, valid: check.ok, ...(check.ok ? {} : { issues: check.errors }) })
      } catch {
        briefs.push({ name, brief: null, valid: false, issues: [`${name} is not valid JSON`] })
      }
    }
    const templates = Object.entries(TEMPLATES).flatMap(([id, versions]) => Object.entries(versions).map(([v, t]) => ({ id, version: Number(v), title: t.title })))
    return c.json({ briefs, templates })
  })

  const ws = options.workspace
  if (ws) {
    const fail = (c: Context, error: unknown) => {
      if (error instanceof WorkspaceError) return c.json({ error: error.message, ...error.details }, error.status)
      console.error('[service]', error)
      return c.json({ error: 'The local service could not complete the request.' }, 500)
    }
    const jsonBody = async (c: Context): Promise<Record<string, unknown>> => {
      if (!(c.req.header('content-type') ?? '').startsWith('application/json')) throw new WorkspaceError(415, 'Send JSON (application/json).')
      const text = await c.req.text()
      if (text.length > MAX_DOCUMENT_BYTES + 4096) throw new WorkspaceError(413, 'The request is too large.')
      try {
        const value = JSON.parse(text)
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error()
        return value as Record<string, unknown>
      } catch {
        throw new WorkspaceError(400, 'The request body is not a JSON object.')
      }
    }

    app.get('/api/projects', async (c) => {
      try {
        const references = Object.keys(REFERENCE_PROJECTS).map((id) => ({ id, title: 'AUREL · Golden Hour', readOnly: true }))
        return c.json({ references, projects: await ws.list() })
      } catch (error) {
        return fail(c, error)
      }
    })

    app.post('/api/projects', async (c) => {
      try {
        const body = await jsonBody(c)
        const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : undefined
        if (body.brief !== undefined) {
          const result = instantiateBrief(body.brief)
          if (!result.ok) throw new WorkspaceError(422, 'The brief is not valid', { issues: result.errors })
          return c.json(await ws.create(result.documents, { preferredId: result.brief.id, ...(title ? { title } : {}) }), 201)
        }
        if (typeof body.fromReference === 'string') {
          const ref = body.fromReference
          if (!Object.hasOwn(REFERENCE_PROJECTS, ref)) throw new WorkspaceError(404, `Unknown reference project ${ref}`)
          const docs = await readSourceDirectory(join(options.root, REFERENCE_PROJECTS[ref as ReferenceProjectId]))
          const c0 = docs.campaign as Record<string, unknown>
          return c.json(await ws.create(docs, { preferredId: `${String(c0.id)}-copy`, title: title ?? `${String(c0.title)} (copy)` }), 201)
        }
        if (body.documents && typeof body.documents === 'object') {
          const docs = body.documents as { campaign: unknown; scene: unknown; cues: unknown }
          const from = typeof body.assetsFrom === 'string' ? body.assetsFrom : undefined
          const c0 = (docs.campaign ?? {}) as Record<string, unknown>
          return c.json(await ws.create(docs, { preferredId: `${String(c0.id ?? 'campaign')}-copy`, ...(title ? { title } : {}), ...(from ? { assetsFrom: from } : {}) }), 201)
        }
        throw new WorkspaceError(400, 'Provide a brief, a reference project or documents.')
      } catch (error) {
        return fail(c, error)
      }
    })

    if (options.jobs) registerMediaRoutes({ app, root: options.root, workspace: ws, jobs: options.jobs, references: REFERENCE_PROJECTS })

    app.get('/api/projects/:id', async (c) => {
      try {
        return c.json(await ws.read(c.req.param('id')))
      } catch (error) {
        return fail(c, error)
      }
    })

    app.put('/api/projects/:id', async (c) => {
      try {
        const body = await jsonBody(c)
        const docs = body.documents as { campaign: unknown; scene: unknown; cues: unknown } | undefined
        if (!docs || typeof docs !== 'object') throw new WorkspaceError(400, 'documents are required')
        return c.json(await ws.save(c.req.param('id'), Number(body.expectedRevision), docs))
      } catch (error) {
        return fail(c, error)
      }
    })

    app.post('/api/projects/:id/duplicate', async (c) => {
      try {
        const body = await jsonBody(c)
        const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : undefined
        return c.json(await ws.duplicate(c.req.param('id'), title), 201)
      } catch (error) {
        return fail(c, error)
      }
    })

    app.post('/api/projects/:id/assets', async (c) => {
      try {
        const declared = Number(c.req.header('content-length') ?? 0)
        if (declared > MAX_UPLOAD_BYTES) throw new WorkspaceError(413, `The upload is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`)
        const bytes = new Uint8Array(await c.req.arrayBuffer())
        const decode = (v: string | undefined) => {
          try {
            return decodeURIComponent(v ?? '')
          } catch {
            return ''
          }
        }
        // A GLB is recognised by its own magic bytes, never by a name or declared type.
        const glb = bytes.length >= 4 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46
        if (glb || c.req.header('content-type') === 'model/gltf-binary') {
          const model = await ws.importModel(c.req.param('id'), bytes, { credit: decode(c.req.header('x-asset-credit')), originalName: decode(c.req.header('x-file-name')) })
          return c.json(model, 201)
        }
        const result = await ws.importAsset(c.req.param('id'), bytes, {
          declaredType: c.req.header('content-type') ?? null,
          credit: decode(c.req.header('x-asset-credit')),
          originalName: decode(c.req.header('x-file-name')),
        })
        return c.json(result, 201)
      } catch (error) {
        return fail(c, error)
      }
    })

    app.get('/api/projects/:id/assets/:file', async (c) => {
      const path = await ws.assetPath(c.req.param('id'), `assets/${c.req.param('file')}`)
      if (!path) return c.json({ error: 'Asset not found' }, 404)
      const ext = path.split('.').pop()
      const type = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'mp4' ? 'video/mp4' : ext === 'glb' ? 'model/gltf-binary' : 'image/jpeg'
      // Assets are immutable (new upload = new name); videos need byte ranges for seeking.
      return fileResponse(path, c.req.raw, type, 'private, max-age=31536000, immutable')
    })
  }

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

  if (options.staticDir) {
    const dir = options.staticDir
    app.get('*', async (c) => (await serveStaticFile(dir, new URL(c.req.url).pathname)) ?? c.text('Not found', 404))
  }

  return app
}
