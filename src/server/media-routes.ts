// Media routes (M3): build jobs, packages, proofs and flattened video import.
// Heavy work runs as one job at a time; the browser polls job state.
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import type { Context, Hono } from 'hono'
import { PACKAGE_FILES } from '../core/package.ts'
import type { LightingMode } from '../lighting/cues.ts'
import { JobBusyError, type JobManager } from '../build/jobs.ts'
import { MediaError, type Quality } from '../build/ffmpeg.ts'
import { flattenedDocuments, MAX_VIDEO_BYTES, normalizeVideo, type Fit } from '../build/normalize.ts'
import { buildInWorker } from '../build/run-worker.ts'
import { verifyPackage } from '../build/verify.ts'
import { verifyLivePackage } from '../build/verify-live.ts'
import { readSourceDirectory } from './examples.ts'
import { fileResponse } from './range.ts'
import { requireTool, resolveTool } from './tools.ts'
import { WorkspaceError, type Workspace } from './workspace.ts'

const PACKAGE_ID = /^[a-z0-9][a-z0-9-]{0,127}$/
const PROOF_FILE = /^(approval-sheet\.png|report\.json|frame-\d{4}\.png)$/

type Deps = { app: Hono; root: string; workspace: Workspace; jobs: JobManager; references: Record<string, string> }

export function registerMediaRoutes({ app, root, workspace: ws, jobs, references }: Deps): void {
  const packagesDir = join(ws.root, 'packages')
  const proofsDir = join(ws.root, 'proofs')
  const liveDir = join(ws.root, 'live')

  const busy = (c: Context, error: unknown) => {
    if (error instanceof JobBusyError) return c.json({ error: error.message, job: error.running }, 409)
    if (error instanceof WorkspaceError) return c.json({ error: error.message, ...error.details }, error.status)
    return c.json({ error: (error as Error).message }, 500)
  }

  const startBuild = async (
    c: Context,
    sourceId: string,
    label: string,
    load: () => Promise<{ documents: { campaign: unknown; scene: unknown; cues: unknown }; revision: number; assetRoot: string }>,
  ): Promise<Response> => {
    const body = ((await c.req.json().catch(() => ({}))) ?? {}) as { lighting?: string; quality?: string; edition?: string }
    const edition = (body.edition ?? 'standard') as 'standard' | 'live'
    if (edition !== 'standard' && edition !== 'live') return c.json({ error: 'edition must be standard or live' }, 400)
    const mode = (body.lighting ?? 'hybrid') as LightingMode
    const quality = (body.quality ?? 'final') as Quality
    if (!['hybrid', 'cinematic', 'ambient'].includes(mode)) return c.json({ error: 'lighting must be hybrid, cinematic or ambient' }, 400)
    if (!['final', 'draft'].includes(quality)) return c.json({ error: 'quality must be final or draft' }, 400)
    try {
      // Snapshot the saved revision now; later edits never leak into this build.
      const source = await load()
      const id = sourceId || String((source.documents.campaign as { id?: string }).id ?? 'campaign')
      const job = jobs.start('build', `${label} r${source.revision} · ${mode}${edition === 'live' ? ' · film + live' : ''}`, id, async ({ signal, progress }) => {
        // Each build runs in its own short-lived worker process (D31).
        const result = await buildInWorker({ ...source, sourceId: id }, { appRoot: root, workspaceRoot: ws.root, mode, quality, edition, signal, onProgress: (p) => progress(p.phase, p.fraction, p.message) })
        return {
          packageId: result.packageId,
          videoReused: result.videoReused,
          seconds: Math.round(result.seconds * 10) / 10,
          warnings: result.warnings,
          location: result.packageDir,
          proof: join(result.proofDir, 'approval-sheet.png'),
          ...(result.live ? { live: { packageId: result.live.packageId, location: result.live.dir, bytes: result.live.bytes, files: result.live.files, variants: result.live.variants } } : {}),
        }
      })
      return c.json({ job }, 202)
    } catch (error) {
      return busy(c, error)
    }
  }

  app.post('/api/projects/:id/builds', (c) => {
    const id = c.req.param('id')
    return startBuild(c, id, id, async () => {
      const record = await ws.read(id)
      return { documents: record.documents, revision: record.revision, assetRoot: await ws.projectPath(id) }
    })
  })

  app.post('/api/reference/:id/builds', (c) => {
    const id = c.req.param('id')
    if (!Object.hasOwn(references, id)) return c.json({ error: `Unknown reference project ${id}` }, 404)
    const dir = join(root, references[id]!)
    return startBuild(c, '', id, async () => {
      const documents = await readSourceDirectory(dir)
      return { documents, revision: Number((documents.campaign as { revision?: number }).revision ?? 1), assetRoot: dir }
    })
  })

  app.get('/api/jobs', (c) => c.json({ jobs: jobs.list() }))
  app.get('/api/jobs/:id', (c) => {
    const job = jobs.get(c.req.param('id'))
    return job ? c.json(job) : c.json({ error: 'No such job (jobs are kept in memory until the service restarts)' }, 404)
  })
  app.post('/api/jobs/:id/cancel', (c) => {
    const job = jobs.cancel(c.req.param('id'))
    return job ? c.json(job) : c.json({ error: 'No such job' }, 404)
  })

  /** Packages built from a source, newest first. */
  app.get('/api/projects/:id/builds', async (c) => {
    const id = c.req.param('id')
    const out = []
    for (const name of (await readdir(packagesDir).catch(() => [] as string[])).filter((n) => PACKAGE_ID.test(n))) {
      try {
        const m = JSON.parse(await readFile(join(packagesDir, name, 'manifest.json'), 'utf8'))
        if (m.sourceId === id) out.push({ packageId: m.packageId, sourceRevision: m.sourceRevision, mode: m.lighting.mode, builtAt: m.builtAt, frames: m.video.frameCount, width: m.video.width, height: m.video.height, files: m.files })
      } catch {
        // Not a package (or damaged): GET /api/packages/:id reports why.
      }
    }
    return c.json({ builds: out.sort((a, b) => String(b.builtAt).localeCompare(String(a.builtAt))) })
  })

  /** Live editions built from a source, newest first (T16). */
  app.get('/api/projects/:id/live', async (c) => {
    const id = c.req.param('id')
    const out = []
    for (const name of (await readdir(liveDir).catch(() => [] as string[])).filter((n) => PACKAGE_ID.test(n))) {
      try {
        const m = JSON.parse(await readFile(join(liveDir, name, 'live-manifest.json'), 'utf8'))
        if (m.sourceId === id) out.push({ packageId: m.packageId, sourceRevision: m.sourceRevision, builtAt: m.builtAt, fallbackPackageId: m.fallback?.packageId, variants: m.variants, defaultVariant: m.defaultVariant, bytes: (m.files as { bytes: number }[]).reduce((a, f) => a + f.bytes, 0), files: m.files.length + 1 })
      } catch {
        // Not a live edition (or damaged): GET /api/live/:id reports why.
      }
    }
    return c.json({ editions: out.sort((a, b) => String(b.builtAt).localeCompare(String(a.builtAt))) })
  })

  app.get('/api/live/:id', async (c) => {
    const id = c.req.param('id')
    if (!PACKAGE_ID.test(id)) return c.json({ error: 'Not found' }, 404)
    const report = await verifyLivePackage(join(liveDir, id))
    if (!report.manifest && report.errors[0]?.includes('not a readable directory')) return c.json({ error: 'Not found' }, 404)
    const { project: _p, ...rest } = report
    return c.json({ ...rest, location: join(liveDir, id) })
  })

  app.get('/api/packages/:id', async (c) => {
    const id = c.req.param('id')
    if (!PACKAGE_ID.test(id)) return c.json({ error: 'Not found' }, 404)
    const probe = await resolveTool('ffprobe')
    const report = await verifyPackage(join(packagesDir, id), 'error' in probe ? {} : { ffprobe: probe.path, countFrames: false })
    if (!report.manifest && report.errors[0]?.includes('not a readable directory')) return c.json({ error: 'Not found' }, 404)
    return c.json({ ...report, location: join(packagesDir, id), proofLocation: join(proofsDir, id) })
  })

  app.get('/api/packages/:id/files/:file', async (c) => {
    const { id, file } = c.req.param()
    if (!PACKAGE_ID.test(id) || !(PACKAGE_FILES as readonly string[]).includes(file)) return c.json({ error: 'Not found' }, 404)
    const type = file.endsWith('.mp4') ? 'video/mp4' : file.endsWith('.webp') ? 'image/webp' : file.endsWith('.json') ? 'application/json' : 'application/octet-stream'
    try {
      return await fileResponse(join(packagesDir, id, file), c.req.raw, type)
    } catch {
      return c.json({ error: 'Not found' }, 404)
    }
  })

  app.get('/api/packages/:id/proof/:file', async (c) => {
    const { id, file } = c.req.param()
    if (!PACKAGE_ID.test(id) || !PROOF_FILE.test(file)) return c.json({ error: 'Not found' }, 404)
    try {
      return await fileResponse(join(proofsDir, id, file), c.req.raw, file.endsWith('.json') ? 'application/json' : 'image/png')
    } catch {
      return c.json({ error: 'Not found' }, 404)
    }
  })

  /** Import a finished MP4 as a new flattened project. Raw body; streamed to disk with a size cap. */
  app.post('/api/projects/import-video', async (c) => {
    const declared = Number(c.req.header('content-length') ?? 0)
    if (declared > MAX_VIDEO_BYTES) return c.json({ error: `The video is larger than ${MAX_VIDEO_BYTES / 1024 / 1024} MB.` }, 413)
    const decode = (v: string | undefined) => {
      try {
        return decodeURIComponent(v ?? '').trim()
      } catch {
        return ''
      }
    }
    const title = decode(c.req.header('x-title')).slice(0, 120)
    const credit = decode(c.req.header('x-asset-credit')).slice(0, 500)
    const originalName = decode(c.req.header('x-file-name')).replace(/[^\w .()-]+/g, '_').slice(0, 120)
    const fit = c.req.header('x-fit') as Fit
    const format = c.req.header('x-canvas') ?? 'auto'
    if (!title || !credit) return c.json({ error: 'A title and a credit or source note are required.' }, 422)
    if (fit !== 'contain' && fit !== 'crop') return c.json({ error: 'x-fit must be contain or crop' }, 400)
    if (!['auto', 'portrait', 'landscape'].includes(format)) return c.json({ error: 'x-canvas must be auto, portrait or landscape' }, 400)
    const tmpDir = join(ws.root, 'staging', `import-${randomBytes(4).toString('hex')}`)
    await mkdir(tmpDir, { recursive: true })
    const input = join(tmpDir, 'input.bin')
    try {
      // Stream the body to disk with a hard cap (bounded memory).
      const body = c.req.raw.body
      if (!body) throw new WorkspaceError(422, 'The upload is empty.')
      const out = createWriteStream(input)
      let total = 0
      for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
        total += chunk.byteLength
        if (total > MAX_VIDEO_BYTES) throw new WorkspaceError(413, `The video is larger than ${MAX_VIDEO_BYTES / 1024 / 1024} MB.`)
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r))
      }
      await new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(e) : resolve())))
      if (total === 0) throw new WorkspaceError(422, 'The upload is empty.')
      const ffmpeg = await requireTool('ffmpeg')
      const ffprobe = await requireTool('ffprobe')
      const job = jobs.start('import', `Import ${originalName || 'video'}`, undefined, async ({ signal, progress }) => {
        try {
          const output = join(tmpDir, 'normalized.mp4')
          progress('normalize', 0, 'Inspecting and normalizing the video')
          const result = await normalizeVideo({ ffmpeg: ffmpeg.path, ffprobe: ffprobe.path }, input, output, {
            fit,
            ...(format === 'portrait' ? { canvas: { width: 1080, height: 1920 } } : format === 'landscape' ? { canvas: { width: 1920, height: 1080 } } : {}),
            signal,
            onProgress: (f) => progress('normalize', f * 0.9, `Normalizing ${Math.round(f * 100)}%`),
          })
          progress('save', 0.95, 'Creating the flattened project')
          const assetId = `video-${randomBytes(4).toString('hex')}`
          const path = `assets/${assetId}.mp4`
          const record = await ws.create((id) => flattenedDocuments({ id, title, assetId, path, credit, fit, originalName, result }), {
            preferredId: title,
            files: [{ path, from: output, original: { from: input, note: { assetId, credit, originalName, importedAt: new Date().toISOString(), original: result.original, fit, canvas: result.canvas } } }],
          })
          return { projectId: record.id, frameCount: result.frameCount, canvas: result.canvas, activeRect: result.activeRect }
        } finally {
          await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
        }
      })
      return c.json({ job }, 202)
    } catch (error) {
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
      if (error instanceof MediaError) return c.json({ error: error.message, detail: error.detail }, 422)
      return busy(c, error)
    }
  })
}
