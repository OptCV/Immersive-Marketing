// Interaction variants (v2): each variant overrides the subject artwork,
// palette, copy and light colors as data. Applying one produces new source
// documents that pass the same validator, so a switch is one validated
// update — or nothing (the caller keeps the last complete variant). The saved
// source is never modified.
import type { Campaign } from './schema.ts'
import { loadProject, type SourceDocuments, type ValidatedProject } from './validate.ts'

type Variant = NonNullable<Campaign['interaction']>['variants'][number]
type Json = Record<string, unknown>

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** Documents with variant `key` applied. Unknown key or no interaction block: an unchanged copy. */
export function applyVariant(docs: SourceDocuments, key: string): SourceDocuments {
  const campaign = clone(docs.campaign) as Json & { interaction?: Campaign['interaction']; palette?: Record<string, string> }
  const scene = clone(docs.scene) as { elements?: Json[] }
  const cues = clone(docs.cues) as { cues?: Json[]; baseColor?: string }
  const ia = campaign.interaction
  const v: Variant | undefined = ia?.variants.find((x) => x.key === key)
  if (!ia || !v) return { campaign, scene, cues }
  campaign.palette = { ...(campaign.palette ?? {}), ...(v.palette ?? {}) }
  for (const el of scene.elements ?? []) {
    if (el.id === ia.subjectId) el.assetId = v.assetId
    const text = v.text?.[String(el.id)]
    if (text !== undefined && el.kind === 'text') el.content = text
  }
  for (const cue of cues.cues ?? []) {
    const color = v.cueColors?.[String(cue.id)]
    if (color) cue.color = color
  }
  if (v.baseColor) cues.baseColor = v.baseColor
  return { campaign, scene, cues }
}

/** The documents an export renders: the explicitly saved default variant, never a simulated selection. */
export function exportDocuments(docs: SourceDocuments): SourceDocuments {
  const ia = (docs.campaign as { interaction?: Campaign['interaction'] } | null)?.interaction
  return ia ? applyVariant(docs, ia.defaultVariant) : docs
}

export function variantKeys(project: ValidatedProject): string[] {
  return project.campaign.interaction?.variants.map((v) => v.key) ?? []
}

export function defaultVariantIndex(project: ValidatedProject): number {
  const ia = project.campaign.interaction
  return ia ? Math.max(0, ia.variants.findIndex((v) => v.key === ia.defaultVariant)) : 0
}

const cache = new WeakMap<ValidatedProject, Map<string, ValidatedProject | null>>()

/**
 * The validated project for variant `key` (memoized per project). Returns the
 * project itself for a plain source, and null if the variant fails validation.
 */
export function variantProject(project: ValidatedProject, key: string | undefined): ValidatedProject | null {
  if (!project.campaign.interaction || key === undefined) return project
  let byKey = cache.get(project)
  if (!byKey) cache.set(project, (byKey = new Map()))
  if (!byKey.has(key)) {
    const result = loadProject(applyVariant(project.source, key))
    byKey.set(key, result.ok ? result.project : null)
  }
  return byKey.get(key) ?? null
}
