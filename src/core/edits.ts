// Pure edit operations on the raw source documents. Each returns new documents
// with structural sharing; the caller validates with loadProject before
// accepting the result, so an invalid edit never enters the draft.
import type { SourceDocuments } from './validate.ts'

type Json = Record<string, unknown>

const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})

/** Merge `patch` into an object. `undefined` values delete the key. */
function merge(target: Json, patch: Json): Json {
  const out: Json = { ...target }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete out[key]
    else out[key] = value
  }
  return out
}

function elements(docs: SourceDocuments): Json[] {
  const list = obj(docs.scene).elements
  return Array.isArray(list) ? (list as Json[]) : []
}

export function updateElement(docs: SourceDocuments, id: string, patch: Json): SourceDocuments {
  let found = false
  const next = elements(docs).map((el) => {
    if (el.id !== id) return el
    found = true
    return merge(el, patch)
  })
  if (!found) throw new Error(`No element ${id}`)
  return { ...docs, scene: { ...obj(docs.scene), elements: next } }
}

export function updateCampaign(docs: SourceDocuments, patch: Json): SourceDocuments {
  return { ...docs, campaign: merge(obj(docs.campaign), patch) }
}

export function setPaletteColor(docs: SourceDocuments, slot: string, color: string): SourceDocuments {
  const campaign = obj(docs.campaign)
  return updateCampaign(docs, { palette: { ...obj(campaign.palette), [slot]: color } })
}

export function setMarker(docs: SourceDocuments, name: string, frame: number): SourceDocuments {
  const campaign = obj(docs.campaign)
  return updateCampaign(docs, { markers: { ...obj(campaign.markers), [name]: frame } })
}

export function updateCue(docs: SourceDocuments, id: string, patch: Json): SourceDocuments {
  const cuesDoc = obj(docs.cues)
  const list = Array.isArray(cuesDoc.cues) ? (cuesDoc.cues as Json[]) : []
  let found = false
  const next = list.map((cue) => {
    if (cue.id !== id) return cue
    found = true
    return merge(cue, patch)
  })
  if (!found) throw new Error(`No cue ${id}`)
  return { ...docs, cues: { ...cuesDoc, cues: next } }
}

/** Register a project-local file asset (replacing an entry with the same id). */
export function upsertAsset(docs: SourceDocuments, asset: Json): SourceDocuments {
  const campaign = obj(docs.campaign)
  const list = Array.isArray(campaign.assets) ? (campaign.assets as Json[]) : []
  const next = list.some((a) => a.id === asset.id) ? list.map((a) => (a.id === asset.id ? asset : a)) : [...list, asset]
  return updateCampaign(docs, { assets: next })
}

/**
 * Drop registry entries nothing references: no element, no interaction variant
 * (v2), and no model's still fallback. Keeps built-in set, product and dust if used.
 */
export function pruneUnusedAssets(docs: SourceDocuments): SourceDocuments {
  const used = new Set(elements(docs).map((el) => el.assetId).filter((v): v is string => typeof v === 'string'))
  const campaign = obj(docs.campaign)
  const interaction = obj(campaign.interaction)
  for (const v of Array.isArray(interaction.variants) ? (interaction.variants as Json[]) : []) if (typeof v.assetId === 'string') used.add(v.assetId)
  const list = Array.isArray(campaign.assets) ? (campaign.assets as Json[]) : []
  for (const a of list) if (used.has(String(a.id)) && typeof a.fallbackAssetId === 'string') used.add(a.fallbackAssetId)
  const next = list.filter((a) => used.has(String(a.id)))
  return next.length === list.length ? docs : updateCampaign(docs, { assets: next })
}

/** Stable JSON for change detection (key order as authored). */
export function documentsEqual(a: SourceDocuments, b: SourceDocuments): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}
