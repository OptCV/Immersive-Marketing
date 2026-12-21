// Live edition builder (T16, D41). From one saved revision it publishes:
//
//   workspace/packages/<v1-id>/   the ordinary v1 film package (buildPackage), transferable on its own
//   workspace/live/<live-id>/     live-manifest.json + runtime/ + fallback/ (a byte copy of that v1 package)
//
// The runtime carries the validated scene as data, the interaction block, the
// approved assets (renamed by asset id), one base light track per variant and
// the accent bounds. Studio files, originals, notes and service code stay out.
// Everything is staged and verified with the live reader before publishing.
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { checkLiveManifest, LIVE_ACCENT, LIVE_BEHAVIORS, LIVE_FORMAT, LIVE_FORMAT_VERSION, LIVE_MANIFEST, LIVE_READER, LIVE_SCENE, type LiveAccent, type LiveBehaviors, type LiveFeature, type LiveFile, type LiveManifest, type LiveScene } from '../core/live.ts'
import { DEFAULT_RULES } from '../core/interaction.ts'
import { isModelAsset } from '../core/schema.ts'
import { formatIssue, loadProject, type ValidatedProject } from '../core/validate.ts'
import { applyVariant } from '../core/variants.ts'
import { ACCENT_FALLOFF } from '../lighting/accent.ts'
import { sampleAmbient, smoothAmbient } from '../lighting/ambient.ts'
import { compileTrack } from '../lighting/cues.ts'
import { MODEL_BUDGET } from '../server/models.ts'
import { SERVICE_VERSION } from '../server/config.ts'
import { ensureCaptureBundle } from './bundle.ts'
import { runCapture } from './capture.ts'
import { CancelledError, MediaError } from './ffmpeg.ts'
import { buildPackage, type BuildOptions, type BuildResult, type BuildSource } from './pipeline.ts'
import { sha256File } from './verify.ts'
import { verifyLivePackage } from './verify-live.ts'

/** Initial render budget per frame (30 fps leaves 33.3 ms; PLAYBACK_VISION.md target). */
export const LIVE_RENDER_P95_MS = 30
export const LIVE_WARMUP_MS = 15_000
/** Input with no new packet for this long expires to neutral. */
export const LIVE_STALE_MS = 1500

export type LiveResult = { packageId: string; dir: string; bytes: number; files: number; variants: string[]; trackSources: Record<string, string> }

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'model/gltf-binary': 'glb' }

function stamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}-${randomBytes(2).toString('hex')}`
}

const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`

/** The light colour a variant's accent uses: its own palette "light" slot, else the campaign's. */
function accentColor(project: ValidatedProject): string {
  return project.campaign.palette.light ?? '#FFC276'
}

/**
 * Build the v1 package, then the live envelope around a copy of it. Progress:
 * the film takes 0–0.75, live assembly 0.75–1.
 */
export async function buildLiveEdition(source: BuildSource, opts: BuildOptions): Promise<BuildResult> {
  const loaded = loadProject(source.documents)
  if (!loaded.ok) throw new MediaError('The source failed validation', loaded.errors.map(formatIssue).join('\n'))
  if (loaded.project.campaign.kind !== 'layered') throw new MediaError('A flattened video has no live scene. Export the standard film instead.')
  const film = await buildPackage(source, { ...opts, ...(opts.onProgress ? { onProgress: (p) => opts.onProgress!({ ...p, fraction: p.fraction * 0.75 }) } : {}) })
  const live = await assembleLive(source, loaded.project, film, opts)
  return { ...film, live, seconds: film.seconds + live.seconds }
}

async function assembleLive(source: BuildSource, project: ValidatedProject, film: BuildResult, opts: BuildOptions): Promise<LiveResult & { seconds: number }> {
  const t0 = performance.now()
  const progress = (within: number, message: string) => opts.onProgress?.({ phase: 'live', fraction: 0.75 + 0.25 * Math.max(0, Math.min(1, within)), message })
  const checkCancel = () => {
    if (opts.signal?.aborted) throw new CancelledError()
  }
  const c = project.campaign
  const ws = opts.workspaceRoot
  const staging = join(ws, 'staging', `live-${source.sourceId}-${randomBytes(4).toString('hex')}`)
  const out = join(staging, 'live')
  await mkdir(join(out, 'runtime', 'assets'), { recursive: true })
  await mkdir(join(out, 'runtime', 'lighting'), { recursive: true })
  try {
    progress(0, 'Copying the fallback film')
    await cp(film.packageDir, join(out, 'fallback'), { recursive: true })

    // ---- runtime documents: interaction moves to behaviors; asset paths become runtime/assets/<id>.<ext>
    const campaign = JSON.parse(JSON.stringify(source.documents.campaign)) as Record<string, unknown> & { assets: Record<string, unknown>[]; interaction?: unknown }
    const interaction = campaign.interaction ?? null
    delete campaign.interaction
    const copies: { from: string; to: string; type: 'model' | 'image' }[] = []
    for (const a of campaign.assets) {
      if (typeof a.path !== 'string') continue
      const type = String(a.mediaType)
      const ext = EXT[type]
      if (!ext) throw new MediaError(`Asset ${String(a.id)} (${type}) cannot be carried by a live edition`)
      const to = `assets/${String(a.id)}.${ext}`
      copies.push({ from: resolve(source.assetRoot, a.path), to, type: type === 'model/gltf-binary' ? 'model' : 'image' })
      a.path = to
    }
    for (const f of copies) {
      if (!existsSync(f.from)) throw new MediaError(`Asset file ${f.from} is missing`)
      await cp(f.from, join(out, 'runtime', f.to))
    }
    const scene: LiveScene = { format: 'immersive-live-scene', version: 1, campaign, scene: source.documents.scene as Record<string, unknown>, cues: source.documents.cues as Record<string, unknown> }
    const behaviors: LiveBehaviors = { format: 'immersive-live-behaviors', version: 1, interaction: interaction as Record<string, unknown> | null, input: { staleMs: LIVE_STALE_MS, sensorLoss: 'neutral' } }
    await writeFile(join(out, LIVE_SCENE), json(scene))
    await writeFile(join(out, LIVE_BEHAVIORS), json(behaviors))

    // ---- variants, accent colours and one base light track per variant
    const ia = c.interaction
    const variants = ia ? ia.variants.map((v) => ({ key: v.key, name: v.name })) : [{ key: 'authored', name: c.title.slice(0, 60) }]
    const defaultVariant = ia?.defaultVariant ?? 'authored'
    const colors: Record<string, string> = {}
    const tracks: Record<string, string> = {}
    const trackSources: Record<string, string> = {}
    const mode = film.manifest.lighting.mode
    for (const [i, v] of variants.entries()) {
      checkCancel()
      const docs = ia ? applyVariant(source.documents, v.key) : source.documents
      const vp = loadProject(docs)
      if (!vp.ok) throw new MediaError(`Variant ${v.key} failed validation`, vp.errors.map(formatIssue).join('\n'))
      colors[v.key] = accentColor(vp.project)
      const path = `runtime/lighting/${v.key}.rgb`
      tracks[v.key] = path
      if (v.key === defaultVariant) {
        // The approved film's own track: identical bytes, so a fallback never changes the light.
        await cp(join(film.packageDir, 'lighting.rgb'), join(out, path))
        trackSources[v.key] = 'fallback/lighting.rgb (identical bytes)'
        continue
      }
      const ctx = { markers: vp.project.markers, frameCount: c.frameCount, loop: c.loop }
      let ambient: Float32Array[] | undefined
      if (mode !== 'cinematic') {
        // Ambient needs this variant's pixels: render it with the shared capture page (no encode).
        const samples: Float32Array[] = []
        const bundle = await ensureCaptureBundle(opts.appRoot)
        await runCapture({
          bundleDir: bundle.dir,
          job: { mode: 'frames', documents: docs, frames: Array.from({ length: c.frameCount }, (_, f) => f) },
          assetRoot: source.assetRoot,
          onFrame: async (frame, rgba) => {
            if (frame !== samples.length) throw new MediaError(`Frame ${frame} arrived out of order`)
            samples.push(sampleAmbient({ width: c.canvas.width, height: c.canvas.height, channels: 4, data: rgba }, { layout: vp.project.lighting.layout, depth: vp.project.lighting.sampleDepth }))
            if (samples.length % 30 === 0) progress((i + samples.length / c.frameCount) / variants.length, `Sampling ${v.name}: frame ${samples.length} of ${c.frameCount}`)
          },
          ...(opts.signal ? { signal: opts.signal } : {}),
        })
        if (samples.length !== c.frameCount) throw new MediaError(`Sampled ${samples.length} of ${c.frameCount} frames for ${v.key}`)
        ambient = smoothAmbient(samples, c.loop)
      }
      await writeFile(join(out, path), compileTrack(vp.project.lighting, ctx, mode, ambient))
      trackSources[v.key] = mode === 'cinematic' ? 'compiled cues' : `compiled ${mode} (ambient from undecoded capture frames)`
    }
    const rules = ia?.rules ?? DEFAULT_RULES
    const accent: LiveAccent = { format: 'immersive-live-accent', version: 1, maxMix: Math.min(0.5, rules.peakLedMix), falloff: ACCENT_FALLOFF, singleViewerOnly: true, colors }
    await writeFile(join(out, LIVE_ACCENT), json(accent))
    checkCancel()

    // ---- manifest
    progress(0.9, 'Writing the live manifest')
    const files: LiveFile[] = []
    const add = async (path: string, type: LiveFile['type']) => {
      const full = join(out, path)
      files.push({ path, type, bytes: (await readFile(full)).byteLength, sha256: await sha256File(full) })
    }
    await add(LIVE_SCENE, 'scene')
    await add(LIVE_BEHAVIORS, 'behaviors')
    await add(LIVE_ACCENT, 'accent')
    for (const p of Object.values(tracks)) await add(p, 'lighting')
    for (const f of copies) await add(`runtime/${f.to}`, f.type)
    for (const m of ['manifest.json', 'video.mp4', 'lighting.rgb', 'poster.webp']) await add(`fallback/${m}`, 'fallback')
    const models = Object.values(project.assets).filter(isModelAsset)
    const features: LiveFeature[] = ['scene-v2', 'lighting-accent']
    if (models.length) features.push('model3d')
    if (copies.some((f) => f.type === 'image')) features.push('raster-assets')
    if (ia) features.push('interaction')
    const packageId = `${source.sourceId}-r${source.revision}-live-${stamp()}`.slice(0, 128)
    const manifest: LiveManifest = {
      format: LIVE_FORMAT,
      version: LIVE_FORMAT_VERSION,
      edition: 'live',
      reader: LIVE_READER,
      packageId,
      sourceId: source.sourceId,
      sourceRevision: source.revision,
      title: c.title,
      builderVersion: `immersive-studio ${SERVICE_VERSION}; fallback ${film.packageId}`,
      builtAt: new Date().toISOString(),
      requiredFeatures: features,
      canvas: { width: c.canvas.width, height: c.canvas.height },
      timebase: { fps: c.fps, frameCount: c.frameCount, loop: c.loop },
      defaultVariant,
      variants,
      budgets: {
        modelBytes: MODEL_BUDGET.bytes * Math.max(1, models.length),
        triangles: MODEL_BUDGET.triangles,
        textureBytes: MODEL_BUDGET.textureMemory,
        renderMsP95: LIVE_RENDER_P95_MS,
        warmupMs: LIVE_WARMUP_MS,
        minTextureSize: 2048,
      },
      runtime: { scene: LIVE_SCENE, behaviors: LIVE_BEHAVIORS, accent: LIVE_ACCENT },
      lighting: {
        mode,
        encoding: 'rgb8',
        order: 'frame-major',
        edges: [...project.lighting.layout] as [number, number, number, number],
        frames: c.frameCount,
        zonesPerFrame: project.lighting.layout.reduce((a, b) => a + b, 0),
        tracks,
      },
      fallback: { path: 'fallback', packageId: film.packageId, manifestSha256: files.find((f) => f.path === 'fallback/manifest.json')!.sha256 },
      files,
    }
    const check = checkLiveManifest(manifest)
    if (!check.ok) throw new MediaError('The generated live manifest is invalid', check.errors.join('\n'))
    await writeFile(join(out, LIVE_MANIFEST), json(manifest))

    // ---- verify with the reader, then publish (never overwrite)
    progress(0.95, 'Verifying the live edition')
    const report = await verifyLivePackage(out)
    if (!report.ok) throw new MediaError('The staged live edition failed verification', report.errors.join('\n'))
    checkCancel()
    const dir = join(ws, 'live', packageId)
    await mkdir(join(ws, 'live'), { recursive: true })
    if (existsSync(dir)) throw new MediaError(`Live edition ${packageId} already exists; editions are never overwritten`)
    await rename(out, dir)
    progress(1, `Published ${packageId}`)
    return {
      packageId,
      dir,
      bytes: files.reduce((a, f) => a + f.bytes, 0),
      files: files.length + 1,
      variants: variants.map((v) => v.key),
      trackSources,
      seconds: (performance.now() - t0) / 1000,
    }
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }
}
