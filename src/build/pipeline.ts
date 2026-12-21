// Build a portable playback package from a saved source revision.
//
//   preflight → video (cache hit, or capture + encode) → verify video
//   → decode for ambient sampling → compile lighting → poster
//   → approval proofs → manifest → verify package → publish (immutable)
//
// Everything is written under workspace/staging first; a failure or cancel
// removes only that staging folder and leaves earlier packages untouched.
import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { compileTrack, type LightingMode } from '../lighting/cues.ts'
import { sampleAmbient, smoothAmbient } from '../lighting/ambient.ts'
import { checkManifest, PACKAGE_FORMAT, PACKAGE_FORMAT_VERSION, type Manifest } from '../core/package.ts'
import { formatIssue, loadProject, type SourceDocuments, type ValidatedProject } from '../core/validate.ts'
import { exportDocuments } from '../core/variants.ts'
import { SERVICE_VERSION } from '../server/config.ts'
import { requireTool } from '../server/tools.ts'
import { ensureCaptureBundle } from './bundle.ts'
import { captureBrowser, runCapture } from './capture.ts'
import { CancelledError, decodeFrames, encoderSettings, extractStill, MediaError, probeVideo, RawVideoEncoder, type Quality } from './ffmpeg.ts'
import { sha256File, verifyPackage } from './verify.ts'

export type BuildSource = {
  documents: SourceDocuments
  /** Directory that relative asset paths resolve against (project root). */
  assetRoot: string
  sourceId: string
  revision: number
}

export type BuildPhase = 'preflight' | 'capture' | 'verify-video' | 'ambient' | 'lighting' | 'poster' | 'proofs' | 'publish' | 'live'

export type BuildProgress = { phase: BuildPhase; fraction: number; message: string }

export type BuildOptions = {
  /** Application root (for the capture bundle). */
  appRoot: string
  workspaceRoot: string
  mode: LightingMode
  quality: Quality
  posterFrame?: number
  signal?: AbortSignal
  onProgress?: (p: BuildProgress) => void
  /** Staging folder name under workspace/staging (lets a supervisor clean up after a killed worker). */
  stagingName?: string
  /** 'live' also publishes a live edition around the film (src/build/live.ts, D41). Default 'standard'. */
  edition?: 'standard' | 'live'
}

export type BuildResult = {
  packageId: string
  packageDir: string
  proofDir: string
  manifest: Manifest
  videoReused: boolean
  videoKey: string
  warnings: string[]
  seconds: number
  /** Present when a live edition was published around this film. */
  live?: { packageId: string; dir: string; bytes: number; files: number; variants: string[]; trackSources: Record<string, string>; seconds: number }
}

/** Frames shown on the approval sheet: the reference moments 0, 120, 180, 255, 359 scaled to the duration. */
export function proofFrames(frameCount: number): number[] {
  return [...new Set([0, 120, 180, 255, 359].map((f) => Math.min(frameCount - 1, Math.round((f * frameCount) / 360))))]
}

export function defaultPosterFrame(frameCount: number): number {
  return Math.min(frameCount - 1, Math.round((255 * frameCount) / 360))
}

const WEIGHTS: Record<BuildPhase, [number, number]> = {
  preflight: [0, 0.02],
  capture: [0.02, 0.7],
  'verify-video': [0.7, 0.72],
  ambient: [0.72, 0.86],
  lighting: [0.86, 0.88],
  poster: [0.88, 0.9],
  proofs: [0.9, 0.97],
  publish: [0.97, 1],
  live: [0, 1],
}

function stamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}-${randomBytes(2).toString('hex')}`
}

async function fileHashes(project: ValidatedProject, assetRoot: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const a of Object.values(project.assets)) {
    if (!('path' in a)) continue
    const file = resolve(assetRoot, a.path)
    if (!existsSync(file)) throw new MediaError(`campaign.json · ${a.id} · path refers to a missing file ${a.path}`)
    out[a.id] = await sha256File(file)
  }
  return out
}

/** Every input that can change a visual frame. Cue documents are deliberately absent. */
function visualKey(parts: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24)
}

export async function buildPackage(source: BuildSource, opts: BuildOptions): Promise<BuildResult> {
  const t0 = performance.now()
  const warnings: string[] = []
  const report = (phase: BuildPhase, within: number, message: string) => {
    const [a, b] = WEIGHTS[phase]
    opts.onProgress?.({ phase, fraction: a + (b - a) * Math.max(0, Math.min(1, within)), message })
  }
  const checkCancel = () => {
    if (opts.signal?.aborted) throw new CancelledError()
  }

  // ---- preflight
  report('preflight', 0, 'Validating the saved revision')
  // An interactive source renders its explicitly saved default variant with a neutral
  // viewer; simulated input lives only in the Studio and never reaches a build (D37).
  const documents = exportDocuments(source.documents)
  const loaded = loadProject(documents)
  if (!loaded.ok) throw new MediaError('The source failed validation', loaded.errors.map(formatIssue).join('\n'))
  const project = loaded.project
  warnings.push(...loaded.warnings.map(formatIssue))
  const c = project.campaign
  const ffmpeg = await requireTool('ffmpeg')
  const ffprobe = await requireTool('ffprobe')
  const assetHashes = await fileHashes(project, source.assetRoot)
  const posterFrame = opts.posterFrame ?? defaultPosterFrame(c.frameCount)
  if (!Number.isInteger(posterFrame) || posterFrame < 0 || posterFrame >= c.frameCount) throw new MediaError(`Poster frame ${posterFrame} is outside 0–${c.frameCount - 1}`)

  const ws = opts.workspaceRoot
  const staging = join(ws, 'staging', opts.stagingName ?? `build-${source.sourceId}-${randomBytes(4).toString('hex')}`)
  const stagedPackage = join(staging, 'package')
  const stagedProof = join(staging, 'proof')
  await mkdir(stagedPackage, { recursive: true })
  await mkdir(stagedProof, { recursive: true })
  const cacheDir = join(ws, 'cache', 'video')
  await mkdir(cacheDir, { recursive: true })

  try {
    // ---- video
    let videoPath: string
    let videoReused = false
    let videoKey: string
    let browserVersion = 'none (flattened source)'
    let rendererVersion = 'none'
    if (c.kind === 'flattened') {
      const asset = project.assets[c.video!.assetId]!
      videoPath = resolve(source.assetRoot, (asset as { path: string }).path)
      videoKey = `flat-${assetHashes[asset.id]!.slice(0, 24)}`
      videoReused = true
      report('capture', 1, 'Using the normalized input video')
    } else {
      const bundle = await ensureCaptureBundle(opts.appRoot)
      rendererVersion = bundle.rendererVersion
      browserVersion = (await captureBrowser()).version
      const { lighting: _cues, ...visualCampaign } = c
      videoKey = visualKey({
        v: 1,
        renderer: rendererVersion,
        browser: browserVersion,
        ffmpeg: ffmpeg.version,
        encoder: encoderSettings(opts.quality),
        campaign: { ...visualCampaign, id: undefined, revision: undefined, title: undefined },
        scene: documents.scene,
        assets: assetHashes,
      })
      const cached = join(cacheDir, `${videoKey}.mp4`)
      if (existsSync(cached)) {
        videoPath = cached
        videoReused = true
        report('capture', 1, 'Reusing the validated video (no visual input changed)')
      } else {
        const partial = join(staging, 'capture.mp4')
        const encoder = new RawVideoEncoder(ffmpeg.path, { width: c.canvas.width, height: c.canvas.height, fps: c.fps, quality: opts.quality, outPath: partial, ...(opts.signal ? { signal: opts.signal } : {}) })
        const frames = Array.from({ length: c.frameCount }, (_, i) => i)
        try {
          await runCapture({
            bundleDir: bundle.dir,
            job: { mode: 'frames', documents, frames },
            assetRoot: source.assetRoot,
            onFrame: async (frame, rgba) => {
              if (frame !== encoder.written) throw new MediaError(`Frame ${frame} arrived out of order (expected ${encoder.written})`)
              await encoder.write(rgba)
              report('capture', encoder.written / c.frameCount, `Captured frame ${encoder.written} of ${c.frameCount}`)
            },
            ...(opts.signal ? { signal: opts.signal } : {}),
          })
          if (encoder.written !== c.frameCount) throw new MediaError(`Captured ${encoder.written} of ${c.frameCount} frames`)
          await encoder.finish()
        } catch (error) {
          encoder.kill()
          throw error
        }
        checkCancel()
        // Publish to the cache only after it verifies (below); keep it in staging for now.
        videoPath = partial
      }
    }

    // ---- verify the video stream
    report('verify-video', 0, 'Inspecting the video with ffprobe')
    const probe = await probeVideo(ffprobe.path, videoPath, { countFrames: true, ...(opts.signal ? { signal: opts.signal } : {}) })
    const problems: string[] = []
    if (probe.codec !== 'h264') problems.push(`codec ${probe.codec}`)
    if (probe.width !== c.canvas.width || probe.height !== c.canvas.height) problems.push(`size ${probe.width}×${probe.height}`)
    if (probe.frames !== c.frameCount) problems.push(`${probe.frames} frames instead of ${c.frameCount}`)
    if (Math.abs(probe.fps - c.fps) > 1e-6) problems.push(`${probe.fps} fps`)
    if (Math.abs(probe.startTime) > 1e-6) problems.push(`first timestamp ${probe.startTime}`)
    if (probe.audioStreams) problems.push('an audio stream')
    if (problems.length) throw new MediaError(`The video does not match the source: ${problems.join(', ')}`)
    if (!videoReused && c.kind === 'layered') {
      const cached = join(cacheDir, `${videoKey}.mp4`)
      await rename(videoPath, cached).catch(async () => copyFile(videoPath, cached))
      videoPath = cached
    }
    await copyFile(videoPath, join(stagedPackage, 'video.mp4'))
    report('verify-video', 1, `Video verified: ${probe.frames} frames, ${probe.width}×${probe.height}`)
    checkCancel()

    // ---- lighting
    const ctx = { markers: project.markers, frameCount: c.frameCount, loop: c.loop }
    let ambient: Float32Array[] | undefined
    if (opts.mode !== 'cinematic') {
      const samples: Float32Array[] = []
      const activeRect = c.video?.activeRect
      for await (const rgb of decodeFrames(ffmpeg.path, join(stagedPackage, 'video.mp4'), { width: c.canvas.width, height: c.canvas.height, ...(opts.signal ? { signal: opts.signal } : {}) })) {
        samples.push(sampleAmbient({ width: c.canvas.width, height: c.canvas.height, channels: 3, data: rgb }, { layout: project.lighting.layout, depth: project.lighting.sampleDepth, ...(activeRect ? { activeRect } : {}) }))
        if (samples.length % 10 === 0) report('ambient', samples.length / c.frameCount, `Sampled frame ${samples.length} of ${c.frameCount}`)
      }
      if (samples.length !== c.frameCount) throw new MediaError(`Decoded ${samples.length} frames for ambient sampling; expected ${c.frameCount}`)
      ambient = smoothAmbient(samples, c.loop)
    }
    report('lighting', 0, `Compiling ${opts.mode} lighting`)
    const track = compileTrack(project.lighting, ctx, opts.mode, ambient)
    await writeFile(join(stagedPackage, 'lighting.rgb'), track)
    checkCancel()

    // ---- poster (clean, from the encoded video)
    report('poster', 0, `Extracting the poster at frame ${posterFrame}`)
    await extractStill(ffmpeg.path, join(stagedPackage, 'video.mp4'), posterFrame, join(stagedPackage, 'poster.webp'), 'webp', opts.signal)

    // ---- manifest
    const packageId = `${source.sourceId}-r${source.revision}-${opts.mode}-${stamp()}`.slice(0, 128)
    const zones = project.lighting.layout.reduce((a, b) => a + b, 0)
    const files = []
    for (const path of ['video.mp4', 'lighting.rgb', 'poster.webp'] as const) {
      const full = join(stagedPackage, path)
      files.push({ path, bytes: (await readFile(full)).byteLength, sha256: await sha256File(full) })
    }
    const manifest: Manifest = {
      format: PACKAGE_FORMAT,
      version: PACKAGE_FORMAT_VERSION,
      mode: 'prerendered',
      packageId,
      sourceId: source.sourceId,
      sourceRevision: source.revision,
      sourceKind: c.kind,
      title: c.title,
      builderVersion: `immersive-studio ${SERVICE_VERSION}; renderer ${rendererVersion}; ${browserVersion}; ffmpeg ${ffmpeg.version}; ${opts.quality}`,
      builtAt: new Date().toISOString(),
      video: {
        path: 'video.mp4',
        codec: 'h264',
        width: c.canvas.width,
        height: c.canvas.height,
        fps: c.fps,
        frameCount: c.frameCount,
        loop: c.loop,
        firstPts: 0,
        pixelFormat: 'yuv420p',
        audio: 'none',
        color: { matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', range: 'limited' },
      },
      lighting: {
        path: 'lighting.rgb',
        mode: opts.mode,
        encoding: 'rgb8',
        order: 'frame-major',
        traversal: 'clockwise-from-top-left',
        edges: [...project.lighting.layout] as [number, number, number, number],
        frames: c.frameCount,
        zonesPerFrame: zones,
      },
      poster: { path: 'poster.webp', frame: posterFrame },
      files,
    }
    const check = checkManifest(manifest)
    if (!check.ok) throw new MediaError('The generated manifest is invalid', check.errors.join('\n'))
    await writeFile(join(stagedPackage, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)

    // ---- approval proofs (separate from the package)
    report('proofs', 0, 'Composing the approval sheet')
    const frames = proofFrames(c.frameCount)
    const stills: string[] = []
    const stillReport = []
    for (const f of frames) {
      const still = join(stagedProof, `frame-${String(f).padStart(4, '0')}.png`)
      await extractStill(ffmpeg.path, join(stagedPackage, 'video.mp4'), f, still, 'png', opts.signal)
      stills.push(still)
      stillReport.push({ frame: f, file: `frame-${String(f).padStart(4, '0')}.png`, sha256: await sha256File(still) })
    }
    const stride = zones * 3
    const bundle = await ensureCaptureBundle(opts.appRoot)
    const proof = await runCapture({
      bundleDir: bundle.dir,
      job: {
        mode: 'proof',
        canvas: c.canvas,
        layout: [...project.lighting.layout],
        title: `${c.title} · approval proof`,
        lines: [`${source.sourceId} r${source.revision}`, `package ${packageId}`, `${opts.mode} lighting`, `${c.canvas.width}×${c.canvas.height} · ${c.fps} fps · ${c.frameCount} frames`],
        panels: frames.map((f, i) => ({
          frame: f,
          label: `Frame ${f} · ${(f / c.fps).toFixed(2)} s`,
          rgb: Array.from(track.subarray(f * stride, (f + 1) * stride)),
          still: `/still/${i}`,
        })),
      },
      stills,
      ...(opts.signal ? { signal: opts.signal } : {}),
    })
    if (!proof.proofPng) throw new MediaError('The approval sheet was not produced')
    await writeFile(join(stagedProof, 'approval-sheet.png'), proof.proofPng)
    await writeFile(
      join(stagedProof, 'report.json'),
      `${JSON.stringify({ packageId, sourceId: source.sourceId, sourceRevision: source.revision, mode: opts.mode, posterFrame, videoKey, videoReused, stills: stillReport, warnings }, null, 2)}\n`,
    )

    // ---- verify and publish
    report('publish', 0, 'Verifying the package')
    const verified = await verifyPackage(stagedPackage, { ffprobe: ffprobe.path, countFrames: false })
    if (!verified.ok) throw new MediaError('The staged package failed verification', verified.errors.join('\n'))
    checkCancel()
    const packageDir = join(ws, 'packages', packageId)
    const proofDir = join(ws, 'proofs', packageId)
    await mkdir(join(ws, 'packages'), { recursive: true })
    await mkdir(join(ws, 'proofs'), { recursive: true })
    if (existsSync(packageDir)) throw new MediaError(`Package ${packageId} already exists; packages are never overwritten`)
    await rename(stagedProof, proofDir)
    await rename(stagedPackage, packageDir)
    report('publish', 1, `Published ${packageId}`)
    return { packageId, packageDir, proofDir, manifest, videoReused, videoKey, warnings, seconds: (performance.now() - t0) / 1000 }
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }
}
