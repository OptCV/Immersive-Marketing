// Zod contracts for the editable source (campaign.json, scene.json, cues.json).
// Structural validation only; cross-file semantics live in validate.ts.
import { z } from 'zod'
import { interactionRulesSchema } from './interaction.ts'

export const SOURCE_FORMAT = 'immersive-source'
export const SOURCE_FORMAT_VERSION = '1.0.0'
/** Version 2 adds 3D subjects, model assets, yaw tracks and interaction variants (D36). A v1 source keeps version 1. */
export const SOURCE_FORMAT_VERSION_INTERACTIVE = '2.0.0'
export const SUPPORTED_SOURCE_MAJOR = 2
export const SUPPORTED_SOURCE_MAJORS = [1, 2] as const

export const VISUAL_ROLES = ['background', 'atmosphere', 'subject', 'visualEffects', 'branding'] as const
export const ROLES = [...VISUAL_ROLES, 'environmentalLighting'] as const
export type VisualRole = (typeof VISUAL_ROLES)[number]
export type Role = (typeof ROLES)[number]

export const ELEMENT_KINDS = ['asset', 'text', 'shadow', 'glint', 'trail', 'model3d'] as const
export type ElementKind = (typeof ELEMENT_KINDS)[number]

export const GENERATORS = ['stoneStage', 'perfumeBottle', 'goldDust'] as const
export type GeneratorName = (typeof GENERATORS)[number]

export const CUE_EFFECTS = ['fade', 'sweep', 'bloom', 'hold'] as const
export type CueEffect = (typeof CUE_EFFECTS)[number]

export const EDGE_NAMES = ['top', 'right', 'bottom', 'left'] as const
export type EdgeName = (typeof EDGE_NAMES)[number]

export const LIGHTING_MODES = ['ambient', 'cinematic', 'hybrid'] as const
export type LightingMode = (typeof LIGHTING_MODES)[number]

/** 'yaw' (degrees about the vertical axis) applies to 3D subjects only and needs source version 2. */
export const ANIMATABLE = ['opacity', 'progress', 'x', 'y', 'scale', 'rotation', 'yaw'] as const
export type AnimatableProperty = (typeof ANIMATABLE)[number]

export const MAX_ELEMENTS = 128
export const MAX_CUES = 64
export const MAX_ASSETS = 64
export const MAX_KEYS_PER_TRACK = 256
export const MAX_ZONES = 4096
export const MAX_IMAGE_SIDE = 8192

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'must be a lowercase identifier using a-z, 0-9 and hyphens')
const name = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/, 'must start with a letter and use letters, digits, _ or -')
const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'must be a six-digit sRGB hex color such as #FFC276')
const finite = z.number().finite()
const unit = z.number().min(0).max(1)
const vec2 = z.tuple([finite, finite])
const vec3 = z.tuple([finite, finite, finite])
const positiveVec2 = z.tuple([z.number().positive().max(4), z.number().positive().max(4)])
const semver = z.string().regex(/^\d+\.\d+\.\d+$/, 'must be a semantic version such as 1.0.0')
const evenPixels = z
  .number()
  .int()
  .positive()
  .max(7680)
  .refine((n) => n % 2 === 0, 'must be an even number of pixels')

export const easingSchema = z.enum(['linear', 'smoothstep'])
export type Easing = z.infer<typeof easingSchema>

// ---------- campaign.json ----------

export const campaignSchema = z.strictObject({
  format: z.literal(SOURCE_FORMAT),
  version: semver,
  id,
  revision: z.number().int().positive(),
  title: z.string().min(1).max(120),
  template: z.strictObject({ id, version: z.number().int().positive() }).optional(),
  kind: z.enum(['layered', 'flattened']),
  canvas: z.strictObject({ width: evenPixels, height: evenPixels, colorSpace: z.literal('srgb') }),
  fps: z.number().int().positive().max(120),
  frameCount: z.number().int().positive().max(36_000),
  loop: z.boolean(),
  seed: z.number().int().min(0).max(0xffffffff),
  markers: z.record(name, z.number()),
  scene: z.string(),
  lighting: z.string(),
  palette: z.record(name, hex),
  // Each asset entry is dispatched by shape in validate.ts so errors can name the asset.
  assets: z.array(z.record(z.string(), z.unknown())).max(MAX_ASSETS),
  /** v2: viewer behavior and the product variants a viewer can switch between (D36, D37). Data only. */
  interaction: z
    .strictObject({
      rules: interactionRulesSchema,
      /** The subject element whose artwork the variants replace. */
      subjectId: id,
      /** Elements revealed while a single viewer is near (e.g. the call to action). */
      reveal: z.array(id).max(8),
      /** The explicitly saved variant that exports and the neutral preview use. */
      defaultVariant: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
      variants: z
        .array(
          z.strictObject({
            key: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/, 'must be a short lowercase key'),
            name: z.string().min(1).max(60),
            tint: hex,
            assetId: id,
            palette: z.record(name, hex).optional(),
            text: z.record(id, z.string().min(1).max(200)).optional(),
            cueColors: z.record(id, hex).optional(),
            baseColor: hex.optional(),
          }),
        )
        .min(1)
        .max(8),
    })
    .optional(),
  /** Flattened sources only: the normalized input video and how it was fitted. */
  video: z
    .strictObject({
      assetId: id,
      fit: z.enum(['contain', 'crop']),
      /** Active image inside the canvas as normalized [x, y, w, h]; padding outside it is never sampled. */
      activeRect: z.tuple([unit, unit, z.number().positive().max(1), z.number().positive().max(1)]),
      original: z.strictObject({ name: z.string().max(200), width: z.number().int().positive(), height: z.number().int().positive(), seconds: z.number().positive() }).optional(),
    })
    .optional(),
})
export type Campaign = z.infer<typeof campaignSchema>

export const generatorAssetSchemas = {
  stoneStage: z.strictObject({ id, generator: z.literal('stoneStage'), overscan: z.number().min(0).max(0.5).default(0.1) }),
  perfumeBottle: z.strictObject({ id, generator: z.literal('perfumeBottle'), shape: z.enum(['faceted', 'round']) }),
  goldDust: z.strictObject({ id, generator: z.literal('goldDust'), count: z.number().int().min(0).max(400) }),
} as const

export const fileAssetSchema = z.strictObject({
  id,
  path: z.string(),
  mediaType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'video/mp4']),
  credit: z.string().min(1).max(500),
  /** Decoded pixel size, recorded at import so the pure evaluator can fit without stretching. */
  width: z.number().int().positive().max(MAX_IMAGE_SIDE),
  height: z.number().int().positive().max(MAX_IMAGE_SIDE),
})

/** A project-local GLB (v2). Measured and hashed by the local importer; the bytes are resolved by path, never by URL. */
export const modelAssetSchema = z.strictObject({
  id,
  path: z.string(),
  mediaType: z.literal('model/gltf-binary'),
  credit: z.string().min(1).max(500),
  sha256: z.string().regex(/^[0-9a-f]{64}$/, 'must be a lowercase SHA-256 hex digest'),
  bytes: z.number().int().positive(),
  triangles: z.number().int().positive(),
  /** Model-space bounds in meters (Y up, front +Z), as measured at import. */
  bounds: z.strictObject({ min: vec3, max: vec3 }),
  /** Transparent still of the neutral pose with identical framing, used only when 3D is unavailable. */
  fallbackAssetId: id.optional(),
})
export type ModelAsset = z.infer<typeof modelAssetSchema>

export type StoneStageAsset = z.infer<(typeof generatorAssetSchemas)['stoneStage']>
export type PerfumeBottleAsset = z.infer<(typeof generatorAssetSchemas)['perfumeBottle']>
export type GoldDustAsset = z.infer<(typeof generatorAssetSchemas)['goldDust']>
export type FileAsset = z.infer<typeof fileAssetSchema>
export type AssetDefinition = StoneStageAsset | PerfumeBottleAsset | GoldDustAsset | FileAsset | ModelAsset

export function isModelAsset(asset: AssetDefinition | undefined): asset is ModelAsset {
  return !!asset && 'mediaType' in asset && asset.mediaType === 'model/gltf-binary'
}

// ---------- scene.json ----------

export const keyTimeSchema = z.union([
  z.number(),
  z.strictObject({ marker: name, offset: z.number().int().min(-36_000).max(36_000).default(0) }),
])
export type KeyTime = z.infer<typeof keyTimeSchema>

export const keyframeSchema = z.strictObject({
  at: keyTimeSchema,
  value: finite,
  easing: easingSchema.optional(),
})
export type Keyframe = z.infer<typeof keyframeSchema>

const tracks = z.partialRecord(z.enum(ANIMATABLE), z.array(keyframeSchema).min(1).max(MAX_KEYS_PER_TRACK))

const common = {
  id,
  role: z.enum(VISUAL_ROLES),
  z: finite,
  visible: z.boolean(),
  start: z.number().optional(),
  end: z.number().optional(),
  opacity: unit.optional(),
  position: vec2.optional(),
  anchor: vec2.optional(),
  scale: z.number().positive().max(10).optional(),
  rotation: finite.optional(),
  tracks: tracks.optional(),
}

export const elementSchemas = {
  asset: z.strictObject({
    ...common,
    kind: z.literal('asset'),
    assetId: id,
    fit: z.enum(['contain', 'cover']).optional(),
    box: positiveVec2.optional(),
    plane: z.enum(['back', 'front']).optional(),
    subjectId: id.optional(),
  }),
  text: z.strictObject({
    ...common,
    kind: z.literal('text'),
    content: z.string().min(1).max(200),
    fontSize: z.number().positive().max(0.3),
    colorSlot: name,
    typeface: z.enum(['serif', 'sans']).optional(),
    letterSpacing: z.number().min(0).max(1).optional(),
    align: z.enum(['left', 'center', 'right']).optional(),
  }),
  shadow: z.strictObject({
    ...common,
    kind: z.literal('shadow'),
    subjectId: id,
    binding: z.literal('anchor'),
    colorSlot: name.optional(),
  }),
  glint: z.strictObject({
    ...common,
    kind: z.literal('glint'),
    subjectId: id,
    binding: z.literal('alpha'),
    colorSlot: name,
  }),
  /** A subject drawn from a GLB (v2): same id, anchor, layout and dependants as any subject. */
  model3d: z.strictObject({
    ...common,
    kind: z.literal('model3d'),
    assetId: id,
    fit: z.enum(['contain']).optional(),
    box: positiveVec2.optional(),
    /** Initial orientation in degrees (added to any authored yaw track). */
    yaw: z.number().min(-180).max(180).optional(),
    /** Final orientation is clamped to ±yawLimitDeg (preflighted turn range). */
    yawLimitDeg: z.number().min(0).max(45).optional(),
    mount: z.strictObject({ pivot: z.literal('base-center'), front: z.literal('+Z'), up: z.literal('+Y') }).optional(),
  }),
  trail: z.strictObject({
    ...common,
    kind: z.literal('trail'),
    subjectId: id,
    binding: z.literal('anchor'),
    edge: z.enum(EDGE_NAMES),
    peakMarker: name,
    attackFrames: z.number().int().min(1).max(36_000),
    releaseFrames: z.number().int().min(1).max(36_000),
    colorSlot: name,
  }),
} as const

export type AssetElement = z.infer<(typeof elementSchemas)['asset']>
export type TextElement = z.infer<(typeof elementSchemas)['text']>
export type ShadowElement = z.infer<(typeof elementSchemas)['shadow']>
export type GlintElement = z.infer<(typeof elementSchemas)['glint']>
export type TrailElement = z.infer<(typeof elementSchemas)['trail']>
export type ModelElement = z.infer<(typeof elementSchemas)['model3d']>
export type SceneElement = AssetElement | TextElement | ShadowElement | GlintElement | TrailElement | ModelElement

export const sceneEnvelopeSchema = z.strictObject({
  elements: z.array(z.record(z.string(), z.unknown())).max(MAX_ELEMENTS),
})

// ---------- cues.json ----------

const target = z
  .strictObject({ edge: z.enum([...EDGE_NAMES, 'all']), from: unit, to: unit })
  .refine((t) => t.from < t.to, { message: 'from must be less than to', path: ['from'] })

const cueCommon = {
  id,
  target,
  color: hex,
  intensity: unit,
  priority: z.number().int().min(-1000).max(1000),
  easing: easingSchema.optional(),
  blend: z.enum(['mix', 'add']).optional(),
}

export const cueSchemas = {
  fade: z.strictObject({ ...cueCommon, effect: z.literal('fade'), start: z.number(), end: z.number() }),
  sweep: z.strictObject({ ...cueCommon, effect: z.literal('sweep'), start: z.number(), end: z.number() }),
  hold: z.strictObject({
    ...cueCommon,
    effect: z.literal('hold'),
    start: z.number(),
    end: z.number(),
    fadeInFrames: z.number().int().min(0).max(36_000).default(0),
    fadeOutFrames: z.number().int().min(0).max(36_000).default(0),
  }),
  bloom: z.strictObject({
    ...cueCommon,
    effect: z.literal('bloom'),
    peakMarker: name,
    attackFrames: z.number().int().min(1).max(36_000),
    releaseFrames: z.number().int().min(1).max(36_000),
  }),
} as const

export type FadeCue = z.infer<(typeof cueSchemas)['fade']>
export type SweepCue = z.infer<(typeof cueSchemas)['sweep']>
export type HoldCue = z.infer<(typeof cueSchemas)['hold']>
export type BloomCue = z.infer<(typeof cueSchemas)['bloom']>
export type Cue = FadeCue | SweepCue | HoldCue | BloomCue

export const cueEnvelopeSchema = z.strictObject({
  role: z.literal('environmentalLighting'),
  mode: z.enum(LIGHTING_MODES),
  layout: z.tuple([
    z.number().int().positive(),
    z.number().int().positive(),
    z.number().int().positive(),
    z.number().int().positive(),
  ]),
  baseColor: hex,
  sampleDepth: z.number().positive().max(0.5),
  cues: z.array(z.record(z.string(), z.unknown())).max(MAX_CUES),
})

export type CueDocument = Omit<z.infer<typeof cueEnvelopeSchema>, 'cues'> & { cues: Cue[] }
