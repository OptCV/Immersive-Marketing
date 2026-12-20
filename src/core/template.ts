// Campaign templates: a validated brief instantiates the three editable source
// documents. Pure and deterministic. The `fragrance-window` v1 template
// reproduces the AUREL reference exactly from the Golden Hour brief, and derives
// every other level from that warm reference so new briefs stay consistent.
import { z } from 'zod'
import { hexToLinear, linearToByte, rgb8ToHex } from '../lighting/color.ts'
import { SOURCE_FORMAT, SOURCE_FORMAT_VERSION } from './schema.ts'
import { formatIssue, loadProject, type SourceDocuments } from './validate.ts'

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'must be a six-digit sRGB hex color such as #FFC276')
const evenPixels = z
  .number()
  .int()
  .min(320)
  .max(7680)
  .refine((n) => n % 2 === 0, 'must be an even number of pixels')

export const briefSchema = z.strictObject({
  template: z.strictObject({ id: z.string().min(1).max(64), version: z.number().int().positive() }),
  title: z.string().trim().min(1).max(120),
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'must be a lowercase identifier using a-z, 0-9 and hyphens'),
  artwork: z.enum(['faceted', 'round']),
  wordmark: z.string().trim().min(1).max(40),
  headline: z.string().trim().min(1).max(80),
  cta: z.string().trim().min(1).max(120),
  palette: z.strictObject({ back: hex, glass: hex, metal: hex, light: hex, type: hex }),
  lightIntensity: z.number().min(0).max(1),
  glintExit: z.number().int(),
  /** Optional output size. Portrait (default 1080 × 1920) or landscape; the template picks a matching layout. */
  canvas: z.strictObject({ width: evenPixels, height: evenPixels }).optional(),
})
export type Brief = z.infer<typeof briefSchema>

export type InstantiateResult = { ok: true; documents: SourceDocuments; brief: Brief } | { ok: false; errors: string[] }

/** The warm reference values every derived level is measured against. */
export const FRAGRANCE_REFERENCE = {
  light: '#FFC276',
  baseColor: '#160B08',
  peakIntensity: 0.55,
  dawn: 0.18,
  sweep: 0.42,
  halo: 0.16,
  seed: 8721,
} as const

const round4 = (n: number) => Math.round(n * 10_000) / 10_000

/** Scale the reference base color channel-wise by the brief's light relative to the reference light, in linear light. */
export function deriveBaseColor(light: string): string {
  const refBase = hexToLinear(FRAGRANCE_REFERENCE.baseColor)
  const refLight = hexToLinear(FRAGRANCE_REFERENCE.light)
  const target = hexToLinear(light)
  const rgb = [0, 1, 2].map((c) => linearToByte((refBase[c]! * target[c]!) / Math.max(refLight[c]!, 1e-6))) as [number, number, number]
  return rgb8ToHex(...rgb)
}

type Layout = {
  hero: { position: [number, number]; box: [number, number] }
  wordmark: { position: [number, number]; fontSize: number }
  headline: { position: [number, number]; fontSize: number }
  cta: { position: [number, number]; fontSize: number }
  zones: [number, number, number, number]
}

const PORTRAIT: Layout = {
  hero: { position: [0.5, 0.71], box: [0.52, 0.48] },
  wordmark: { position: [0.5, 0.11], fontSize: 0.05 },
  headline: { position: [0.5, 0.802], fontSize: 0.046 },
  cta: { position: [0.5, 0.87], fontSize: 0.018 },
  zones: [18, 32, 18, 32],
}

const LANDSCAPE: Layout = {
  hero: { position: [0.34, 0.78], box: [0.3, 0.62] },
  wordmark: { position: [0.7, 0.3], fontSize: 0.075 },
  headline: { position: [0.7, 0.5], fontSize: 0.07 },
  cta: { position: [0.7, 0.6], fontSize: 0.028 },
  zones: [32, 18, 32, 18],
}

function fragranceWindowV1(brief: Brief): SourceDocuments {
  const canvas = brief.canvas ?? { width: 1080, height: 1920 }
  const L = canvas.width > canvas.height ? LANDSCAPE : PORTRAIT
  const k = brief.lightIntensity / FRAGRANCE_REFERENCE.peakIntensity
  const light = brief.palette.light
  const opacityHold = [
    { at: 190, value: 0 },
    { at: 210, value: 1 },
    { at: 300, value: 1 },
    { at: 345, value: 0 },
  ]
  const campaign = {
    format: SOURCE_FORMAT,
    version: SOURCE_FORMAT_VERSION,
    id: brief.id,
    revision: 1,
    title: brief.title,
    template: { id: 'fragrance-window', version: 1 },
    kind: 'layered',
    canvas: { width: canvas.width, height: canvas.height, colorSpace: 'srgb' },
    fps: 30,
    frameCount: 360,
    loop: true,
    seed: FRAGRANCE_REFERENCE.seed,
    markers: { glintExit: brief.glintExit },
    scene: 'scene.json',
    lighting: 'cues.json',
    palette: { ...brief.palette },
    assets: [
      { id: 'set', generator: 'stoneStage', overscan: 0.1 },
      { id: 'bottle', generator: 'perfumeBottle', shape: brief.artwork },
      { id: 'dust', generator: 'goldDust', count: 48 },
    ],
  }
  const scene = {
    elements: [
      { id: 'environment', role: 'background', z: 0, kind: 'asset', visible: true, assetId: 'set', fit: 'cover' },
      { id: 'motes-back', role: 'atmosphere', z: 10, kind: 'asset', visible: true, assetId: 'dust', plane: 'back', opacity: 0.44 },
      { id: 'base-shadow', role: 'visualEffects', z: 20, kind: 'shadow', visible: true, subjectId: 'hero', binding: 'anchor' },
      {
        id: 'hero',
        role: 'subject',
        z: 30,
        kind: 'asset',
        visible: true,
        assetId: 'bottle',
        anchor: [0.5, 1],
        position: [...L.hero.position],
        fit: 'contain',
        box: [...L.hero.box],
      },
      {
        id: 'reflection',
        role: 'visualEffects',
        z: 40,
        kind: 'glint',
        visible: true,
        subjectId: 'hero',
        binding: 'alpha',
        colorSlot: 'light',
        tracks: {
          progress: [
            { at: 0, value: 0 },
            { at: 60, value: 0.08 },
            { at: 150, value: 0.9 },
            { at: { marker: 'glintExit', offset: 0 }, value: 1 },
            { at: 300, value: 1 },
            { at: 359, value: 0 },
          ],
          opacity: [
            { at: 0, value: 0 },
            { at: 45, value: 0.65 },
            { at: 150, value: 1 },
            { at: { marker: 'glintExit', offset: 0 }, value: 0 },
          ],
        },
      },
      {
        id: 'edge-trail',
        role: 'visualEffects',
        z: 50,
        kind: 'trail',
        visible: true,
        subjectId: 'hero',
        binding: 'anchor',
        edge: 'right',
        peakMarker: 'glintExit',
        attackFrames: 30,
        releaseFrames: 30,
        colorSlot: 'light',
      },
      { id: 'motes-front', role: 'atmosphere', z: 60, kind: 'asset', visible: true, assetId: 'dust', plane: 'front', opacity: 0.3 },
      {
        id: 'wordmark',
        role: 'branding',
        z: 80,
        kind: 'text',
        visible: true,
        content: brief.wordmark,
        position: [...L.wordmark.position],
        fontSize: L.wordmark.fontSize,
        colorSlot: 'type',
      },
      {
        id: 'headline',
        role: 'branding',
        z: 90,
        kind: 'text',
        visible: true,
        content: brief.headline,
        position: [...L.headline.position],
        fontSize: L.headline.fontSize,
        colorSlot: 'type',
        tracks: { opacity: opacityHold.map((key) => ({ ...key })) },
      },
      {
        id: 'cta',
        role: 'branding',
        z: 100,
        kind: 'text',
        visible: true,
        content: brief.cta,
        position: [...L.cta.position],
        fontSize: L.cta.fontSize,
        colorSlot: 'type',
        tracks: { opacity: opacityHold.map((key) => ({ ...key })) },
      },
    ],
  }
  const cues = {
    role: 'environmentalLighting',
    mode: 'hybrid',
    layout: [...L.zones],
    baseColor: deriveBaseColor(light),
    sampleDepth: 0.04,
    cues: [
      { id: 'dawn', effect: 'fade', start: 0, end: 60, target: { edge: 'left', from: 0, to: 1 }, color: light, intensity: round4(FRAGRANCE_REFERENCE.dawn * k), priority: 5 },
      { id: 'sweep', effect: 'sweep', start: 60, end: 150, target: { edge: 'top', from: 0, to: 1 }, color: light, intensity: round4(FRAGRANCE_REFERENCE.sweep * k), priority: 10 },
      {
        id: 'bottle-glint-wall',
        effect: 'bloom',
        target: { edge: 'right', from: 0.2, to: 0.8 },
        peakMarker: 'glintExit',
        attackFrames: 30,
        releaseFrames: 30,
        color: light,
        intensity: brief.lightIntensity,
        easing: 'smoothstep',
        blend: 'mix',
        priority: 10,
      },
      {
        id: 'hero-halo',
        effect: 'hold',
        start: 210,
        end: 360,
        target: { edge: 'all', from: 0, to: 1 },
        fadeInFrames: 12,
        fadeOutFrames: 60,
        color: light,
        intensity: round4(FRAGRANCE_REFERENCE.halo * k),
        priority: 5,
      },
    ],
  }
  return { campaign, scene, cues }
}

type TemplateDefinition = {
  title: string
  instantiate: (brief: Brief) => SourceDocuments
  /** Semantic brief checks beyond the schema, as `field message` strings. */
  check: (brief: Brief) => string[]
}

export const TEMPLATES: Record<string, Record<number, TemplateDefinition>> = {
  'fragrance-window': {
    1: {
      title: 'Fragrance window · 12 s silent loop with wall light',
      instantiate: fragranceWindowV1,
      check: (b) => (b.glintExit < 151 || b.glintExit > 299 ? ['glintExit must be a frame from 151 to 299 so the glint finishes after the sweep and before the hold'] : []),
    },
  },
}

/** Validate a brief and build its source documents. Never throws for bad input. */
export function instantiateBrief(raw: unknown): InstantiateResult {
  const parsed = briefSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `brief · ${i.path.join('.') || '(document)'} ${i.message.charAt(0).toLowerCase()}${i.message.slice(1)}`) }
  }
  const brief = parsed.data
  const definition = TEMPLATES[brief.template.id]?.[brief.template.version]
  if (!definition) return { ok: false, errors: [`brief · template ${brief.template.id} version ${brief.template.version} is not installed`] }
  const problems = definition.check(brief)
  if (problems.length) return { ok: false, errors: problems.map((p) => `brief · ${p}`) }
  const documents = definition.instantiate(brief)
  const check = loadProject(documents)
  if (!check.ok) return { ok: false, errors: check.errors.map(formatIssue) }
  return { ok: true, documents, brief }
}

/** An empty, annotated brief for designers (mirrored in docs/DESIGNER_GUIDE.md). */
export const EMPTY_BRIEF = {
  template: { id: 'fragrance-window', version: 1 },
  title: '',
  id: '',
  artwork: 'faceted',
  wordmark: '',
  headline: '',
  cta: '',
  palette: { back: '#000000', glass: '#000000', metal: '#000000', light: '#000000', type: '#FFFFFF' },
  lightIntensity: 0.5,
  glintExit: 180,
}
