// Live edition v1 (docs/AD_FORMAT.md, "Live edition"). A second, optional
// distribution format beside the unchanged v1 film package (D41). The outer
// directory holds exactly:
//
//   live-manifest.json             envelope: version, features, budgets, integrity list
//   runtime/scene.json             the validated scene as data (closed element kinds and generators)
//   runtime/behaviors.json         declarative interaction rules and variants, input expiry
//   runtime/lighting/accent.json   approved bounds and colours for the live light accent
//   runtime/lighting/<variant>.rgb per-variant base light tracks (rgb8, frame-major)
//   runtime/assets/<asset-id>.*    approved GLBs and raster artwork
//   fallback/                      an unchanged, independently valid v1 package
//
// Nothing in it is executable: the player interprets the scene with its own
// evaluator and renderer. Pure: callers supply parsed documents and file facts.
import { z } from 'zod'
import { relativePathProblem, describePathProblem } from './paths.ts'
import { loadProject, formatIssue, type SourceDocuments, type ValidatedProject } from './validate.ts'
import { isModelAsset } from './schema.ts'

export const LIVE_FORMAT = 'immersive-live'
export const LIVE_FORMAT_VERSION = '1.0.0'
export const SUPPORTED_LIVE_MAJOR = 1
export const LIVE_READER = 'immersive-live-player/1'
export const LIVE_MANIFEST = 'live-manifest.json'
export const LIVE_ROOT_ENTRIES = ['fallback', LIVE_MANIFEST, 'runtime'] as const
export const LIVE_SCENE = 'runtime/scene.json'
export const LIVE_BEHAVIORS = 'runtime/behaviors.json'
export const LIVE_ACCENT = 'runtime/lighting/accent.json'
export const LIVE_FALLBACK_DIR = 'fallback'
/** Capabilities this reader implements. A package requiring anything else is refused, never partially granted. */
export const LIVE_FEATURES = ['scene-v2', 'model3d', 'raster-assets', 'interaction', 'lighting-accent'] as const
export type LiveFeature = (typeof LIVE_FEATURES)[number]

export const LIVE_MEMBER_TYPES = ['scene', 'behaviors', 'accent', 'lighting', 'model', 'image', 'fallback'] as const
export type LiveMemberType = (typeof LIVE_MEMBER_TYPES)[number]

/** Where each member type may live. Lowercase, flat, no traversal (checked again on disk by the verifier). */
const MEMBER_PATH: Record<LiveMemberType, RegExp> = {
  scene: /^runtime\/scene\.json$/,
  behaviors: /^runtime\/behaviors\.json$/,
  accent: /^runtime\/lighting\/accent\.json$/,
  lighting: /^runtime\/lighting\/[a-z][a-z0-9-]{0,31}\.rgb$/,
  model: /^runtime\/assets\/[a-z0-9][a-z0-9-]{0,63}\.glb$/,
  image: /^runtime\/assets\/[a-z0-9][a-z0-9-]{0,63}\.(png|jpg|webp)$/,
  fallback: /^fallback\/(manifest\.json|video\.mp4|lighting\.rgb|poster\.webp)$/,
}
export const FALLBACK_MEMBERS = ['fallback/manifest.json', 'fallback/video.mp4', 'fallback/lighting.rgb', 'fallback/poster.webp'] as const

/** Upper bounds a reader enforces before reading a document into memory. */
export const LIVE_LIMITS = { manifestBytes: 256 * 1024, documentBytes: 4 * 1024 * 1024, files: 128 } as const

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,127}$/)
const key = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/)
const positiveInt = z.number().int().positive()
const sha = z.string().regex(/^[0-9a-f]{64}$/)
const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/)

export const liveManifestSchema = z.strictObject({
  format: z.literal(LIVE_FORMAT),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  edition: z.literal('live'),
  reader: z.literal(LIVE_READER),
  packageId: id,
  sourceId: id,
  sourceRevision: positiveInt,
  title: z.string().min(1).max(120),
  builderVersion: z.string().min(1).max(300),
  builtAt: z.string().datetime(),
  requiredFeatures: z.array(z.string().max(40)).max(16),
  canvas: z.strictObject({ width: positiveInt, height: positiveInt }),
  timebase: z.strictObject({ fps: positiveInt, frameCount: positiveInt, loop: z.boolean() }),
  defaultVariant: key,
  variants: z.array(z.strictObject({ key, name: z.string().min(1).max(60) })).min(1).max(8),
  budgets: z.strictObject({
    modelBytes: z.number().int().min(0),
    triangles: z.number().int().min(0),
    textureBytes: z.number().int().min(0),
    /** Target p95 render work per frame on the display computer. */
    renderMsP95: z.number().min(1).max(1000),
    /** Preflight must finish (models, fonts, warm-up frames) within this time. */
    warmupMs: z.number().int().min(500).max(120_000),
    /** Smallest WebGL MAX_TEXTURE_SIZE the scene needs. */
    minTextureSize: z.number().int().min(256).max(16_384),
  }),
  runtime: z.strictObject({ scene: z.literal(LIVE_SCENE), behaviors: z.literal(LIVE_BEHAVIORS), accent: z.literal(LIVE_ACCENT) }),
  lighting: z.strictObject({
    mode: z.enum(['ambient', 'cinematic', 'hybrid']),
    encoding: z.literal('rgb8'),
    order: z.literal('frame-major'),
    edges: z.tuple([positiveInt, positiveInt, positiveInt, positiveInt]),
    frames: positiveInt,
    zonesPerFrame: positiveInt,
    tracks: z.record(key, z.string().max(160)),
  }),
  fallback: z.strictObject({ path: z.literal(LIVE_FALLBACK_DIR), packageId: id, manifestSha256: sha }),
  files: z
    .array(z.strictObject({ path: z.string().min(1).max(160), type: z.enum(LIVE_MEMBER_TYPES), bytes: z.number().int().min(0), sha256: sha }))
    .min(1)
    .max(LIVE_LIMITS.files),
})
export type LiveManifest = z.infer<typeof liveManifestSchema>
export type LiveFile = LiveManifest['files'][number]

export const liveSceneSchema = z.strictObject({
  format: z.literal('immersive-live-scene'),
  version: z.literal(1),
  campaign: z.record(z.string(), z.unknown()),
  scene: z.record(z.string(), z.unknown()),
  cues: z.record(z.string(), z.unknown()),
})
export type LiveScene = z.infer<typeof liveSceneSchema>

export const liveBehaviorsSchema = z.strictObject({
  format: z.literal('immersive-live-behaviors'),
  version: z.literal(1),
  /** The campaign's interaction block (rules, subject, reveal, variants), or null for an autonomous-only ad. */
  interaction: z.record(z.string(), z.unknown()).nullable(),
  input: z.strictObject({
    /** Input older than this (no new packet) expires to the neutral authored behavior. */
    staleMs: z.number().int().min(250).max(10_000),
    sensorLoss: z.literal('neutral'),
  }),
})
export type LiveBehaviors = z.infer<typeof liveBehaviorsSchema>

export const liveAccentSchema = z.strictObject({
  format: z.literal('immersive-live-accent'),
  version: z.literal(1),
  /** Largest share of the accent colour mixed into any zone (linear light). */
  maxMix: z.number().min(0).max(0.5),
  /** Horizontal reach of the accent as a fraction of the screen width. */
  falloff: z.number().min(0.1).max(1),
  singleViewerOnly: z.literal(true),
  /** Approved accent colour for each variant. The player never chooses a colour. */
  colors: z.record(key, hex),
})
export type LiveAccent = z.infer<typeof liveAccentSchema>

export type LiveCheck = { ok: true; manifest: LiveManifest } | { ok: false; errors: string[] }

const label = (msg: string) => `${LIVE_MANIFEST} · ${msg}`

/** Envelope, version, features, member paths and internal consistency. File bytes and hashes are checked by the caller. */
export function checkLiveManifest(raw: unknown): LiveCheck {
  if (!raw || typeof raw !== 'object') return { ok: false, errors: [label('is not a JSON object')] }
  const r = raw as Record<string, unknown>
  if (r.format !== LIVE_FORMAT) return { ok: false, errors: [label(`format ${JSON.stringify(r.format)} is not a live edition (${LIVE_FORMAT})`)] }
  if (typeof r.version === 'string') {
    const major = Number(r.version.split('.')[0])
    if (major !== SUPPORTED_LIVE_MAJOR) return { ok: false, errors: [label(`version has unsupported major version ${major}; this player reads ${SUPPORTED_LIVE_MAJOR}.x`)] }
  }
  if (Array.isArray(r.requiredFeatures)) {
    const unknown = r.requiredFeatures.filter((f) => !(LIVE_FEATURES as readonly unknown[]).includes(f))
    if (unknown.length) return { ok: false, errors: [label(`requires ${unknown.map((f) => JSON.stringify(f)).join(', ')}, which this player does not support; use the fallback film`)] }
  }
  const parsed = liveManifestSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.slice(0, 12).map((i) => label(`${i.path.join('.') || '(document)'} ${i.message.charAt(0).toLowerCase()}${i.message.slice(1)}`)) }
  const m = parsed.data
  const errors: string[] = []
  const seen = new Set<string>()
  for (const f of m.files) {
    const problem = relativePathProblem(f.path)
    if (problem) errors.push(label(`files · ${f.path} ${describePathProblem(problem)}`))
    else if (!MEMBER_PATH[f.type].test(f.path)) errors.push(label(`files · ${f.path} is not an allowed location for a ${f.type} member`))
    const folded = f.path.toLowerCase()
    if (seen.has(folded)) errors.push(label(`files · ${f.path} is listed twice`))
    seen.add(folded)
  }
  const has = (path: string, type: LiveMemberType) => m.files.some((f) => f.path === path && f.type === type)
  for (const [path, type] of [[LIVE_SCENE, 'scene'], [LIVE_BEHAVIORS, 'behaviors'], [LIVE_ACCENT, 'accent']] as const) if (!has(path, type)) errors.push(label(`files must list ${path} as ${type}`))
  for (const path of FALLBACK_MEMBERS) if (!has(path, 'fallback')) errors.push(label(`files must list the fallback member ${path}`))
  const keys = m.variants.map((v) => v.key)
  if (new Set(keys).size !== keys.length) errors.push(label('variants have duplicate keys'))
  if (!keys.includes(m.defaultVariant)) errors.push(label(`defaultVariant ${m.defaultVariant} is not one of the variants`))
  const trackKeys = Object.keys(m.lighting.tracks).sort()
  if (trackKeys.join() !== [...keys].sort().join()) errors.push(label('lighting.tracks must name exactly one base track per variant'))
  const zones = m.lighting.edges.reduce((a, b) => a + b, 0)
  if (m.lighting.zonesPerFrame !== zones) errors.push(label(`lighting.zonesPerFrame is ${m.lighting.zonesPerFrame}, but the edges sum to ${zones}`))
  if (m.lighting.frames !== m.timebase.frameCount) errors.push(label(`lighting.frames (${m.lighting.frames}) must equal timebase.frameCount (${m.timebase.frameCount})`))
  const trackBytes = m.lighting.frames * zones * 3
  for (const [k, path] of Object.entries(m.lighting.tracks)) {
    const f = m.files.find((x) => x.path === path)
    if (!f || f.type !== 'lighting') errors.push(label(`lighting.tracks.${k} refers to ${path}, which is not a listed lighting member`))
    else if (f.bytes !== trackBytes) errors.push(label(`${path} is declared as ${f.bytes} bytes; ${m.lighting.frames} frames × ${zones} zones × 3 = ${trackBytes}`))
  }
  const orphanTracks = m.files.filter((f) => f.type === 'lighting' && !Object.values(m.lighting.tracks).includes(f.path))
  if (orphanTracks.length) errors.push(label(`files list lighting tracks no variant uses: ${orphanTracks.map((f) => f.path).join(', ')}`))
  const fbManifest = m.files.find((f) => f.path === 'fallback/manifest.json')
  if (fbManifest && fbManifest.sha256 !== m.fallback.manifestSha256) errors.push(label('fallback.manifestSha256 does not match the listed fallback/manifest.json'))
  const modelBytes = m.files.filter((f) => f.type === 'model').reduce((a, f) => a + f.bytes, 0)
  if (modelBytes > m.budgets.modelBytes) errors.push(label(`the models total ${modelBytes} bytes, above the declared budget of ${m.budgets.modelBytes}`))
  if (m.files.some((f) => f.type === 'model') && !m.requiredFeatures.includes('model3d')) errors.push(label('a package with models must require the model3d feature'))
  return errors.length ? { ok: false, errors } : { ok: true, manifest: m }
}

/** Source documents the player evaluates: the runtime scene with its behaviors put back. */
export function liveDocuments(scene: LiveScene, behaviors: LiveBehaviors): SourceDocuments {
  return {
    campaign: behaviors.interaction ? { ...scene.campaign, interaction: behaviors.interaction } : { ...scene.campaign },
    scene: scene.scene,
    cues: scene.cues,
  }
}

export type LiveRuntime = { ok: true; project: ValidatedProject } | { ok: false; errors: string[] }

/**
 * Cross-checks the runtime documents against the manifest: they must validate
 * with the same loader the Studio uses, describe the same timebase, variants
 * and default, and reference exactly the listed asset files.
 */
export function checkLiveRuntime(m: LiveManifest, rawScene: unknown, rawBehaviors: unknown, rawAccent: unknown): LiveRuntime {
  const errors: string[] = []
  const scene = liveSceneSchema.safeParse(rawScene)
  const behaviors = liveBehaviorsSchema.safeParse(rawBehaviors)
  const accent = liveAccentSchema.safeParse(rawAccent)
  for (const [path, r] of [[LIVE_SCENE, scene], [LIVE_BEHAVIORS, behaviors], [LIVE_ACCENT, accent]] as const) {
    if (!r.success) errors.push(...r.error.issues.slice(0, 6).map((i) => `${path} · ${i.path.join('.') || '(document)'} ${i.message}`))
  }
  if (!scene.success || !behaviors.success || !accent.success) return { ok: false, errors }
  if ('interaction' in scene.data.campaign) errors.push(`${LIVE_SCENE} · campaign.interaction belongs in ${LIVE_BEHAVIORS}`)
  const loaded = loadProject(liveDocuments(scene.data, behaviors.data))
  if (!loaded.ok) return { ok: false, errors: [...errors, ...loaded.errors.slice(0, 12).map((e) => `${LIVE_SCENE} · ${formatIssue(e)}`)] }
  const project = loaded.project
  const c = project.campaign
  if (c.kind !== 'layered') errors.push(`${LIVE_SCENE} · a live scene must be layered`)
  if (c.canvas.width !== m.canvas.width || c.canvas.height !== m.canvas.height) errors.push(`${LIVE_SCENE} · canvas ${c.canvas.width}×${c.canvas.height} differs from the manifest`)
  if (c.fps !== m.timebase.fps || c.frameCount !== m.timebase.frameCount || c.loop !== m.timebase.loop) errors.push(`${LIVE_SCENE} · the timebase differs from the manifest`)
  if (project.lighting.layout.join() !== m.lighting.edges.join()) errors.push(`${LIVE_SCENE} · the lighting layout differs from the manifest`)
  const keys = c.interaction ? c.interaction.variants.map((v) => v.key) : ['authored']
  const declared = m.variants.map((v) => v.key)
  if (keys.join() !== declared.join()) errors.push(`${LIVE_BEHAVIORS} · variants ${keys.join(', ')} differ from the manifest (${declared.join(', ')})`)
  const def = c.interaction?.defaultVariant ?? 'authored'
  if (def !== m.defaultVariant) errors.push(`${LIVE_BEHAVIORS} · defaultVariant ${def} differs from the manifest (${m.defaultVariant})`)
  if (!!c.interaction !== m.requiredFeatures.includes('interaction')) errors.push(`${LIVE_MANIFEST} · requiredFeatures must list "interaction" exactly when the package has behaviors`)
  if (Object.keys(accent.data.colors).sort().join() !== [...declared].sort().join()) errors.push(`${LIVE_ACCENT} · colors must name exactly the package variants`)
  // Asset references ↔ listed files, both ways.
  const referenced = new Map<string, 'model' | 'image'>()
  for (const a of Object.values(project.assets)) {
    if (!('path' in a)) continue
    if (a.mediaType === 'video/mp4') {
      errors.push(`${LIVE_SCENE} · ${a.id} is a video; a live scene carries no video assets`)
      continue
    }
    referenced.set(`runtime/${a.path}`, isModelAsset(a) ? 'model' : 'image')
  }
  for (const [path, type] of referenced) {
    const f = m.files.find((x) => x.path === path)
    if (!f) errors.push(`${LIVE_SCENE} · refers to ${path}, which the manifest does not list`)
    else if (f.type !== type) errors.push(`${LIVE_SCENE} · ${path} is listed as ${f.type}, but used as ${type}`)
  }
  for (const f of m.files.filter((x) => x.type === 'model' || x.type === 'image')) if (!referenced.has(f.path)) errors.push(`${LIVE_MANIFEST} · ${f.path} is not used by the scene`)
  for (const a of Object.values(project.assets)) {
    if (!isModelAsset(a)) continue
    const f = m.files.find((x) => x.path === `runtime/${a.path}`)
    if (f && f.sha256 !== a.sha256) errors.push(`${LIVE_SCENE} · ${a.id} declares a SHA-256 that differs from the listed file`)
  }
  return errors.length ? { ok: false, errors } : { ok: true, project }
}
