// Hono application: loopback-only local API plus the built Studio bundle.
import { Hono } from 'hono'
import { join } from 'node:path'
import { SOURCE_FORMAT_VERSION } from '../core/schema.ts'
import { formatIssue, loadProject } from '../core/validate.ts'
import { SERVICE_NAME, SERVICE_VERSION } from './config.ts'
import { REFERENCE_PROJECTS, SourceReadError, readSourceDirectory, type ReferenceProjectId } from './examples.ts'
import { serveStaticFile } from './static.ts'
import type { ToolReport } from './tools.ts'

export type AppOptions = {
  /** Project root (contains examples/). */
  root: string
  /** Built web bundle to serve; omitted in development where Vite serves the UI. */
  staticDir?: string
  mode: 'development' | 'production' | 'test'
  tools: ToolReport[]
  startedAt?: number
}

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

export function createApp(options: AppOptions): Hono {
  const app = new Hono()
  const startedAt = options.startedAt ?? Date.now()

  // Reject requests that did not arrive on a loopback host (DNS rebinding) or
  // that come from a foreign page. No permissive CORS headers are ever sent.
  app.use('*', async (c, next) => {
    if (!isLoopbackHost(c.req.header('host'))) return c.json({ error: 'Host not allowed. The service is local-only.' }, 403)
    if (!isLoopbackOrigin(c.req.header('origin'))) return c.json({ error: 'Origin not allowed.' }, 403)
    await next()
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'no-referrer')
    c.header('Cross-Origin-Opener-Policy', 'same-origin')
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=()')
    if (options.mode === 'production') c.header('Content-Security-Policy', CONTENT_SECURITY_POLICY)
  })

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
        saving: false,
        rendering: false,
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

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

  if (options.staticDir) {
    const dir = options.staticDir
    app.get('*', async (c) => (await serveStaticFile(dir, new URL(c.req.url).pathname)) ?? c.text('Not found', 404))
  }

  return app
}
