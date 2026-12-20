// M3 media pipeline against real FFmpeg/ffprobe and the real capture browser.
// Skipped (with a reason) when FFmpeg or a browser is unavailable.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { findBrowser } from '../../src/build/browser.ts'
import { closeCaptureBrowser } from '../../src/build/capture.ts'
import { CancelledError, decodeFrames, probeVideo, RawVideoEncoder, run } from '../../src/build/ffmpeg.ts'
import { JobManager } from '../../src/build/jobs.ts'
import { buildPackage, type BuildResult } from '../../src/build/pipeline.ts'
import { sha256File, verifyPackage } from '../../src/build/verify.ts'
import { sampleAmbient } from '../../src/lighting/ambient.ts'
import { createApp } from '../../src/server/app.ts'
import { readSourceDirectory } from '../../src/server/examples.ts'
import { resolveTool, ToolMissingError } from '../../src/server/tools.ts'
import { Workspace } from '../../src/server/workspace.ts'

const ROOT = resolve(import.meta.dir, '../..')
const MINI = join(ROOT, 'tests/fixtures/mini')
const ffmpegR = await resolveTool('ffmpeg')
const ffprobeR = await resolveTool('ffprobe')
const ready = !('error' in ffmpegR) && !('error' in ffprobeR) && !!findBrowser()
const ffmpeg = 'error' in ffmpegR ? '' : ffmpegR.path
const ffprobe = 'error' in ffprobeR ? '' : ffprobeR.path
if (!ready) console.warn('media tests SKIPPED: FFmpeg/ffprobe or Edge/Chrome not available')

let dir = ''
let ws = ''
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'immersive media test '))
  ws = join(dir, 'work space')
})
afterAll(async () => {
  await closeCaptureBrowser()
  rmSync(dir, { recursive: true, force: true })
})

const T = 120_000
const mini = () => readSourceDirectory(MINI)
const build = async (mode: 'hybrid' | 'cinematic' | 'ambient', documents?: Awaited<ReturnType<typeof mini>>, extra: Partial<Parameters<typeof buildPackage>[1]> = {}): Promise<BuildResult> =>
  buildPackage({ documents: documents ?? (await mini()), assetRoot: MINI, sourceId: 'mini-aurel', revision: 1 }, { appRoot: ROOT, workspaceRoot: ws, mode, quality: 'draft', ...extra })

/** RGBA frame with four solid edge bands (top red, right green, bottom blue, left white), gray middle and a bright dot travelling along the top. */
function edgeFrame(w: number, h: number, t: number): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  const band = Math.round(h * 0.06)
  const dotX = Math.round((0.1 + 0.8 * t) * w)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      let c = [90, 90, 90]
      if (y < band) c = [230, 20, 20]
      else if (y >= h - band) c = [20, 20, 230]
      else if (x < band) c = [235, 235, 235]
      else if (x >= w - band) c = [20, 230, 20]
      if (y < band && Math.abs(x - dotX) < w * 0.06) c = [255, 255, 255]
      out.set([...c, 255], o)
    }
  return out
}

describe.skipIf(!ready)('FFmpeg helpers', () => {
  test(
    'silent CFR H.264 with zero start, exact frame count and BT.709 tags; colors survive the round trip',
    async () => {
      const out = join(dir, 'edges.mp4')
      const enc = new RawVideoEncoder(ffmpeg, { width: 216, height: 384, fps: 30, quality: 'final', outPath: out })
      for (let i = 0; i < 12; i++) await enc.write(edgeFrame(216, 384, i / 11))
      await enc.finish()
      const p = await probeVideo(ffprobe, out, { countFrames: true })
      expect(p).toMatchObject({ codec: 'h264', width: 216, height: 384, pixelFormat: 'yuv420p', fps: 30, avgFps: 30, timeBase: '1/15360', startTime: 0, frames: 12, audioStreams: 0 })
      expect(p.color).toEqual({ matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', range: 'tv' })
      const frames: Uint8Array[] = []
      for await (const f of decodeFrames(ffmpeg, out, { width: 216, height: 384 })) frames.push(new Uint8Array(f))
      expect(frames).toHaveLength(12)
      const px = (f: Uint8Array, x: number, y: number) => [...f.subarray((y * 216 + x) * 3, (y * 216 + x) * 3 + 3)]
      const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) <= 12)
      expect(near(px(frames[0]!, 100, 190), [90, 90, 90])).toBe(true)
      expect(near(px(frames[0]!, 200, 190), [20, 230, 20])).toBe(true)
    },
    T,
  )

  test(
    'ambient sampling from decoded video: all four edges and travel direction',
    async () => {
      const layout = [6, 10, 6, 10] as const
      const samples: Float32Array[] = []
      for await (const f of decodeFrames(ffmpeg, join(dir, 'edges.mp4'), { width: 216, height: 384 })) {
        samples.push(sampleAmbient({ width: 216, height: 384, channels: 3, data: f }, { layout, depth: 0.04 }))
      }
      const s = samples[0]!
      const dominant = (slot: number) => {
        const [r, g, b] = [s[slot * 3]!, s[slot * 3 + 1]!, s[slot * 3 + 2]!]
        return r > 0.5 && g > 0.5 && b > 0.5 ? 'white' : r > g && r > b ? 'red' : g > r && g > b ? 'green' : 'blue'
      }
      expect(dominant(2)).toBe('red') // top
      expect(dominant(6 + 5)).toBe('green') // right
      expect(dominant(16 + 3)).toBe('blue') // bottom
      expect(dominant(22 + 5)).toBe('white') // left
      // The travelling dot moves left → right across the top zones.
      const brightest = (frame: Float32Array) => [0, 1, 2, 3, 4, 5].reduce((best, z) => (frame[z * 3 + 1]! > frame[best * 3 + 1]! ? z : best), 0)
      expect(brightest(samples[0]!)).toBeLessThan(brightest(samples[11]!))
    },
    T,
  )
})

describe.skipIf(!ready)('packages', () => {
  let first: BuildResult

  test(
    'the fast fixture builds a verified package with the four declared members',
    async () => {
      first = await build('hybrid')
      expect(readdirSync(first.packageDir).sort()).toEqual(['lighting.rgb', 'manifest.json', 'poster.webp', 'video.mp4'])
      const m = first.manifest
      expect(m.files.find((f) => f.path === 'lighting.rgb')!.bytes).toBe(30 * 32 * 3)
      expect(m.video).toMatchObject({ frameCount: 30, width: 216, height: 384, fps: 30, firstPts: 0 })
      const report = await verifyPackage(first.packageDir, { ffprobe })
      expect(report.errors).toEqual([])
      expect(existsSync(join(first.proofDir, 'approval-sheet.png'))).toBe(true)
      expect(readdirSync(join(ws, 'staging'))).toEqual([])
    },
    T,
  )

  test(
    'proof stills are the decoded package video frames',
    async () => {
      const report = JSON.parse(readFileSync(join(first.proofDir, 'report.json'), 'utf8')) as { stills: { frame: number; sha256: string }[] }
      for (const s of report.stills) {
        const again = join(dir, `again-${s.frame}.png`)
        await run(ffmpeg, ['-v', 'error', '-i', join(first.packageDir, 'video.mp4'), '-vf', `select=eq(n\\,${s.frame}),scale=in_color_matrix=bt709:in_range=tv:flags=bicubic+accurate_rnd+full_chroma_int`, '-frames:v', '1', '-c:v', 'png', '-pix_fmt', 'rgb24', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-y', again], { what: 'extract' })
        expect(await sha256File(again)).toBe(s.sha256)
      }
    },
    T,
  )

  test(
    'all three modes compile; repeated builds are identical; a cue-only edit reuses the video',
    async () => {
      const cine = await build('cinematic')
      const amb = await build('ambient')
      const hyb2 = await build('hybrid')
      const bytes = (r: BuildResult) => readFileSync(join(r.packageDir, 'lighting.rgb'))
      expect(new Set([cine, amb, first].map((r) => bytes(r).toString('hex'))).size).toBe(3)
      expect(bytes(hyb2)).toEqual(bytes(first))
      expect(hyb2.videoReused).toBe(true)
      expect(hyb2.packageId).not.toBe(first.packageId)
      // Rebuild the video from scratch: capture + encode is deterministic.
      rmSync(join(ws, 'cache'), { recursive: true, force: true })
      const fresh = await build('hybrid')
      expect(fresh.videoReused).toBe(false)
      expect(await sha256File(join(fresh.packageDir, 'video.mp4'))).toBe(await sha256File(join(first.packageDir, 'video.mp4')))
      // A cue-only edit keeps the video bytes and changes only the light.
      const docs = await mini()
      ;(docs.cues as any).cues[2].intensity = 0.95
      const cue = await build('hybrid', docs)
      expect(cue.videoReused).toBe(true)
      expect(await sha256File(join(cue.packageDir, 'video.mp4'))).toBe(await sha256File(join(first.packageDir, 'video.mp4')))
      expect(bytes(cue)).not.toEqual(bytes(first))
    },
    T,
  )

  test(
    'a shared marker edit re-renders the video and moves the light peak',
    async () => {
      const peak = (r: BuildResult) => {
        const t = readFileSync(join(r.packageDir, 'lighting.rgb'))
        let best = -1
        let frame = -1
        for (let f = 0; f < 30; f++) {
          const o = f * 96 + (6 + 5) * 3 // a central right-edge zone
          const v = t[o]! + t[o + 1]! + t[o + 2]!
          if (v > best) [best, frame] = [v, f]
        }
        return frame
      }
      const base = await build('cinematic')
      const docs = await mini()
      ;(docs.campaign as any).markers.glintExit = 18
      const moved = await build('cinematic', docs)
      expect(moved.videoReused).toBe(false)
      expect(await sha256File(join(moved.packageDir, 'video.mp4'))).not.toBe(await sha256File(join(base.packageDir, 'video.mp4')))
      expect(peak(base)).toBe(15)
      expect(peak(moved)).toBe(18)
    },
    T,
  )

  test(
    'a modified or incomplete payload is rejected',
    async () => {
      const copy = join(dir, 'tampered')
      cpSync(first.packageDir, copy, { recursive: true })
      const light = readFileSync(join(copy, 'lighting.rgb'))
      light[100] = light[100]! ^ 0xff
      writeFileSync(join(copy, 'lighting.rgb'), light)
      expect((await verifyPackage(copy)).errors).toContain('lighting.rgb does not match its SHA-256 digest (damaged or modified)')
      writeFileSync(join(copy, 'lighting.rgb'), light.subarray(0, 10))
      expect((await verifyPackage(copy)).errors[0]).toContain('lighting.rgb has 10 bytes')
      writeFileSync(join(copy, 'notes.txt'), 'x')
      expect((await verifyPackage(copy)).errors[0]).toContain('unexpected files: notes.txt')
      rmSync(join(copy, 'notes.txt'))
      const m = JSON.parse(readFileSync(join(copy, 'manifest.json'), 'utf8'))
      writeFileSync(join(copy, 'manifest.json'), JSON.stringify({ ...m, version: '2.0.0' }))
      expect((await verifyPackage(copy)).errors[0]).toContain('unsupported major version 2')
      writeFileSync(join(copy, 'manifest.json'), JSON.stringify({ ...m, mode: 'realtime' }))
      expect((await verifyPackage(copy)).errors[0]).toContain('is not supported by this player')
    },
    T,
  )

  test(
    'cancelling a running build publishes nothing and cleans up',
    async () => {
      rmSync(join(ws, 'cache'), { recursive: true, force: true })
      const before = readdirSync(join(ws, 'packages')).length
      const controller = new AbortController()
      const p = build('hybrid', undefined, { signal: controller.signal, onProgress: (x) => x.phase === 'capture' && x.fraction > 0.1 && controller.abort() })
      await expect(p).rejects.toBeInstanceOf(CancelledError)
      expect(readdirSync(join(ws, 'packages')).length).toBe(before)
      expect(readdirSync(join(ws, 'staging'))).toEqual([])
      expect(existsSync(first.packageDir)).toBe(true) // the previous output is still there and still valid
      expect((await verifyPackage(first.packageDir)).ok).toBe(true)
    },
    T,
  )

  test(
    'an unavailable encoder is reported clearly',
    async () => {
      const saved = process.env.IMMERSIVE_FFMPEG
      process.env.IMMERSIVE_FFMPEG = join(dir, 'no-such-ffmpeg.exe')
      await resolveTool('ffmpeg', true)
      try {
        const p = build('hybrid')
        await expect(p).rejects.toBeInstanceOf(ToolMissingError)
        await expect(p).rejects.toThrow('IMMERSIVE_FFMPEG points to')
      } finally {
        if (saved === undefined) delete process.env.IMMERSIVE_FFMPEG
        else process.env.IMMERSIVE_FFMPEG = saved
        await resolveTool('ffmpeg', true)
      }
    },
    T,
  )
})

describe.skipIf(!ready)('service: flattened import, build jobs and package routes', () => {
  const H = { host: '127.0.0.1:4317', 'x-immersive-client': 'studio' }
  let app: ReturnType<typeof createApp>
  let jobs: JobManager
  beforeAll(async () => {
    const workspace = new Workspace(ws)
    await workspace.init()
    jobs = new JobManager()
    app = createApp({ root: ROOT, mode: 'test', tools: [{ name: 'ffmpeg', available: true, neededBy: '' }, { name: 'ffprobe', available: true, neededBy: '' }], workspace, jobs })
  })
  const waitJob = async (id: string) => {
    for (;;) {
      const job = (await (await app.request(`/api/jobs/${id}`, { headers: H })).json()) as any
      if (job.status !== 'running') return job
      await Bun.sleep(100)
    }
  }
  const importVideo = (bytes: Uint8Array, headers: Record<string, string> = {}) =>
    app.request('/api/projects/import-video', {
      method: 'POST',
      headers: { ...H, 'content-type': 'video/mp4', 'x-title': encodeURIComponent('Red landscape clip'), 'x-asset-credit': encodeURIComponent('Generated test pattern'), 'x-file-name': 'red.mp4', 'x-fit': 'contain', 'x-canvas': 'portrait', ...headers },
      body: bytes as unknown as BodyInit,
    })

  test(
    'a landscape MP4 is normalized into a portrait flattened project; padding is never sampled',
    async () => {
      const src = join(dir, 'red.mp4')
      await run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0xE01818:s=640x360:r=25:d=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', src], { what: 'fixture' })
      const res = await importVideo(readFileSync(src))
      expect(res.status).toBe(202)
      const job = await waitJob(((await res.json()) as any).job.id)
      expect(job.status).toBe('succeeded')
      const projectId = job.result.projectId
      const project = (await (await app.request(`/api/projects/${projectId}`, { headers: H })).json()) as any
      const c = project.documents.campaign
      expect(c.kind).toBe('flattened')
      expect(c.canvas).toMatchObject({ width: 1080, height: 1920 })
      expect(c.frameCount).toBe(60) // 2 s at 30 fps: the decoded output defines the count
      expect(c.video.fit).toBe('contain')
      expect(c.video.activeRect[1]).toBeGreaterThan(0.3) // letterboxed vertically
      expect(project.documents.scene.elements).toEqual([])
      const projectDir = join(ws, 'projects', projectId)
      expect(readdirSync(join(projectDir, 'originals')).some((f) => f.endsWith('.original.bin'))).toBe(true)
      const probe = await probeVideo(ffprobe, join(projectDir, c.assets[0].path), { countFrames: true })
      expect(probe.audioStreams).toBe(0) // silent policy: the input's audio is dropped

      // Build it: ambient light is red on every edge because black padding is excluded.
      const b = await app.request(`/api/projects/${projectId}/builds`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ lighting: 'ambient', quality: 'draft' }) })
      expect(b.status).toBe(202)
      const built = await waitJob(((await b.json()) as any).job.id)
      expect(built.status).toBe('succeeded')
      const pkg = (await (await app.request(`/api/packages/${built.result.packageId}`, { headers: H })).json()) as any
      expect(pkg.ok).toBe(true)
      const light = readFileSync(join(ws, 'packages', built.result.packageId, 'lighting.rgb'))
      for (const slot of [3, 18 + 10, 50 + 4, 68 + 20]) {
        expect(light[slot * 3]!).toBeGreaterThan(150)
        expect(light[slot * 3 + 1]!).toBeLessThan(60)
      }
      // Packages are listed per source, served with byte ranges, and proofs separately.
      const list = (await (await app.request(`/api/projects/${projectId}/builds`, { headers: H })).json()) as any
      expect(list.builds[0].packageId).toBe(built.result.packageId)
      const range = await app.request(`/api/packages/${built.result.packageId}/files/video.mp4`, { headers: { ...H, range: 'bytes=0-99' } })
      expect(range.status).toBe(206)
      expect(range.headers.get('content-range')).toMatch(/^bytes 0-99\/\d+$/)
      expect((await range.arrayBuffer()).byteLength).toBe(100)
      expect((await app.request(`/api/packages/${built.result.packageId}/files/..%2Fmanifest.json`, { headers: H })).status).toBe(404)
      expect((await app.request(`/api/packages/${built.result.packageId}/proof/approval-sheet.png`, { headers: H })).headers.get('content-type')).toBe('image/png')
    },
    T,
  )

  test(
    'damaged input is refused and leaves nothing behind',
    async () => {
      const good = readFileSync(join(dir, 'red.mp4'))
      const res = await importVideo(good.subarray(0, 900))
      const job = await waitJob(((await res.json()) as any).job.id)
      expect(job.status).toBe('failed')
      expect(job.error.message).toMatch(/damaged|could not be decoded/)
      expect(readdirSync(join(ws, 'staging'))).toEqual([])
      const notVideo = await importVideo(new TextEncoder().encode('<html>not a video</html>'))
      expect(((await waitJob(((await notVideo.json()) as any).job.id)) as any).status).toBe('failed')
      expect((await importVideo(good, { 'x-fit': 'stretch' })).status).toBe(400)
    },
    T,
  )

  test(
    'jobs run one at a time and can be cancelled over HTTP',
    async () => {
      rmSync(join(ws, 'cache'), { recursive: true, force: true })
      const documents = await mini()
      const created = (await (await app.request('/api/projects', { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ documents }) })).json()) as any
      const start = () => app.request(`/api/projects/${created.id}/builds`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: '{"quality":"draft"}' })
      const a = (await (await start()).json()) as any
      const busy = await start()
      expect(busy.status).toBe(409)
      const cancelled = await app.request(`/api/jobs/${a.job.id}/cancel`, { method: 'POST', headers: H })
      expect(cancelled.status).toBe(200)
      const final = await waitJob(a.job.id)
      expect(final.status).toBe('cancelled')
      expect((await (await app.request(`/api/projects/${created.id}/builds`, { headers: H })).json()) as any).toEqual({ builds: [] })
      const again = await waitJob(((await (await start()).json()) as any).job.id)
      expect(again.status).toBe('succeeded')
    },
    T,
  )
})
