// Build an interactive (v2) campaign from a layered source, a reference
// binding (data, e.g. PostM5/examples/interaction.json), imported 3D models
// and the variant briefs. Pure: every ID in the binding is resolved against
// the real documents, and no path from the binding is persisted — models are
// referenced only by the asset IDs the local importer registered.
import { z } from 'zod'
import { interactionRulesSchema } from './interaction.ts'
import { SOURCE_FORMAT_VERSION_INTERACTIVE, type ModelAsset } from './schema.ts'
import { deriveBaseColor, type Brief } from './template.ts'
import type { SourceDocuments } from './validate.ts'

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/)
const unit = z.number().min(0).max(1)

export const bindingSchema = z.strictObject({
  format: z.literal('studio-reference-binding'),
  version: z.literal(1),
  project: z.string().max(80),
  shot: z.strictObject({ fps: z.number().int().positive(), frameCount: z.number().int().positive(), neutralFrame: z.number().int().min(0), glintExit: z.number().int().min(0) }),
  role: z.literal('subject'),
  targetElementId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  variants: z
    .array(z.strictObject({ key: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/), source: z.string().max(200), name: z.string().min(1).max(60), tint: hex }))
    .min(1)
    .max(8),
  mount: z.strictObject({
    anchor: z.tuple([unit, unit]),
    position: z.tuple([unit, unit]),
    box: z.tuple([z.number().positive().max(1), z.number().positive().max(1)]),
    fit: z.literal('contain'),
    pivot: z.literal('base-center'),
    front: z.literal('+Z'),
    up: z.literal('+Y'),
  }),
  viewer: interactionRulesSchema,
})
export type Binding = z.infer<typeof bindingSchema>

/** Restrained authored turn (degrees), eased; frames 0–359 with −6° at the virtual loop boundary 360. */
export const AUTHORED_TURN = [
  { at: 0, value: -6, easing: 'smoothstep' },
  { at: 120, value: 0, easing: 'smoothstep' },
  { at: 180, value: 6, easing: 'smoothstep' },
  { at: 255, value: 0, easing: 'smoothstep' },
  // 359 of the 255→360 segment (0 → −6, smoothstep): keeps the 359→0 seam continuous.
  { at: 359, value: -5.9935, easing: 'smoothstep' },
] as const

export type VariantInput = { model: ModelAsset; still?: Record<string, unknown> }

export type InteractiveResult = { ok: true; documents: SourceDocuments } | { ok: false; errors: string[] }

/** The file name at the end of a binding source path (used only to match uploads). */
export function sourceName(path: string): string {
  return path.split(/[\\/]/).pop()!.toLowerCase()
}

/** The brief whose title ends with the variant name (e.g. "AUREL · Blue Hour" for "Blue Hour"). */
export function briefFor(name: string, briefs: Brief[]): Brief | undefined {
  const n = name.trim().toLowerCase()
  return briefs.find((b) => b.headline.trim().toLowerCase() === n) ?? briefs.find((b) => b.title.toLowerCase().endsWith(n))
}

export function makeInteractiveCampaign(base: SourceDocuments, rawBinding: unknown, inputs: Record<string, VariantInput>, briefs: Brief[]): InteractiveResult {
  const parsed = bindingSchema.safeParse(rawBinding)
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.slice(0, 8).map((i) => `interaction binding · ${i.path.join('.') || '(file)'} ${i.message}`) }
  const b = parsed.data
  const errors: string[] = []
  const campaign = JSON.parse(JSON.stringify(base.campaign)) as Record<string, any>
  const scene = JSON.parse(JSON.stringify(base.scene)) as { elements: Record<string, any>[] }
  const cues = JSON.parse(JSON.stringify(base.cues)) as { cues: Record<string, any>[] }

  if (campaign.fps !== b.shot.fps || campaign.frameCount !== b.shot.frameCount) errors.push(`The binding is for ${b.shot.frameCount} frames at ${b.shot.fps} fps; this campaign has ${campaign.frameCount} at ${campaign.fps}.`)
  if (campaign.markers?.glintExit !== b.shot.glintExit) errors.push(`The binding expects glintExit at ${b.shot.glintExit}; this campaign has ${String(campaign.markers?.glintExit)}.`)
  const target = scene.elements.find((e) => e.id === b.targetElementId)
  if (!target) errors.push(`The binding targets element ${b.targetElementId}, which this campaign does not have.`)
  else if (target.role !== 'subject') errors.push(`The binding targets ${b.targetElementId}, which is ${target.role}, not subject.`)
  for (const v of b.variants) if (!inputs[v.key]) errors.push(`No imported model for variant ${v.key} (${v.name}).`)
  if (errors.length) return { ok: false, errors }

  const textIds = new Set(scene.elements.filter((e) => e.kind === 'text').map((e) => String(e.id)))
  const variants = b.variants.map((v) => {
    const input = inputs[v.key]!
    const brief = briefFor(v.name, briefs)
    const text: Record<string, string> = {}
    if (brief) {
      if (textIds.has('wordmark')) text.wordmark = brief.wordmark
      if (textIds.has('headline')) text.headline = brief.headline
      if (textIds.has('cta')) text.cta = brief.cta
    }
    const light = brief?.palette.light ?? v.tint
    return {
      key: v.key,
      name: v.name,
      tint: v.tint,
      assetId: input.model.id,
      ...(brief ? { palette: { ...brief.palette } } : {}),
      ...(Object.keys(text).length ? { text } : {}),
      cueColors: Object.fromEntries(cues.cues.map((c) => [String(c.id), light])),
      baseColor: deriveBaseColor(light),
    }
  })

  const first = inputs[b.variants[0]!.key]!
  campaign.version = SOURCE_FORMAT_VERSION_INTERACTIVE
  campaign.assets = [
    ...campaign.assets.filter((a: Record<string, unknown>) => !Object.values(inputs).some((i) => i.model.id === a.id || i.still?.id === a.id)),
    ...Object.values(inputs).flatMap((i) => [...(i.still ? [i.still] : []), { ...i.model, ...(i.still ? { fallbackAssetId: String(i.still.id) } : {}) }]),
  ]
  campaign.interaction = {
    rules: b.viewer,
    subjectId: b.targetElementId,
    reveal: textIds.has('cta') ? ['cta'] : [],
    defaultVariant: b.variants[0]!.key,
    variants,
  }
  // Apply the default variant's look to the base documents too, so the saved source reads naturally.
  const v0 = variants[0]!
  if (v0.palette) campaign.palette = { ...campaign.palette, ...v0.palette }
  const hero = {
    id: target!.id,
    role: 'subject',
    z: target!.z,
    kind: 'model3d',
    visible: target!.visible ?? true,
    assetId: first.model.id,
    anchor: [...b.mount.anchor],
    position: [...b.mount.position],
    box: [...b.mount.box],
    fit: 'contain',
    yawLimitDeg: 24,
    mount: { pivot: b.mount.pivot, front: b.mount.front, up: b.mount.up },
    tracks: { yaw: AUTHORED_TURN.map((k) => ({ ...k })) },
  }
  scene.elements = scene.elements.map((e) => (e.id === target!.id ? hero : e.kind === 'text' && v0.text?.[e.id] ? { ...e, content: v0.text[e.id] } : e))
  for (const c of cues.cues) c.color = v0.cueColors[String(c.id)] ?? c.color
  ;(cues as Record<string, unknown>).baseColor = v0.baseColor
  return { ok: true, documents: { campaign, scene, cues } }
}
