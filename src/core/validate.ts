// Loads the three source documents, validates structure with Zod and then
// cross-file semantics. Pure: callers supply already-parsed JSON values.
import type { z } from 'zod'
import { describePathProblem, relativePathProblem } from './paths.ts'
import {
  ANIMATABLE,
  CUE_EFFECTS,
  ELEMENT_KINDS,
  GENERATORS,
  MAX_ZONES,
  ROLES,
  SOURCE_FORMAT,
  SUPPORTED_SOURCE_MAJORS,
  VISUAL_ROLES,
  campaignSchema,
  cueEnvelopeSchema,
  cueSchemas,
  elementSchemas,
  fileAssetSchema,
  generatorAssetSchemas,
  isModelAsset,
  modelAssetSchema,
  sceneEnvelopeSchema,
  type AnimatableProperty,
  type AssetDefinition,
  type Campaign,
  type Cue,
  type CueDocument,
  type Easing,
  type ElementKind,
  type KeyTime,
  type Keyframe,
  type SceneElement,
} from './schema.ts'

export type SourceFile = 'campaign.json' | 'scene.json' | 'cues.json'

export type Issue = {
  severity: 'error' | 'warning'
  file: SourceFile
  element?: string
  field: string
  message: string
}

export function formatIssue(issue: Issue): string {
  const where = issue.field ? `${issue.field} ${issue.message}` : issue.message
  return [issue.file, issue.element, where].filter(Boolean).join(' · ')
}

export type SourceDocuments = { campaign: unknown; scene: unknown; cues: unknown }

export type ResolvedKey = { at: number; value: number; easing: Easing }
export type ResolvedTracks = Partial<Record<AnimatableProperty, ResolvedKey[]>>

export type ResolvedElement = SceneElement & {
  /** Keyframes with markers resolved, sorted ascending by frame. */
  resolvedTracks: ResolvedTracks
  /** Active interval [start, end) in frames. */
  interval: readonly [number, number]
}

export type ValidatedProject = {
  readonly source: SourceDocuments
  readonly campaign: Campaign
  readonly markers: Readonly<Record<string, number>>
  readonly assets: Readonly<Record<string, AssetDefinition>>
  /** Elements in deterministic draw order: z ascending, then id. */
  readonly elements: readonly ResolvedElement[]
  readonly elementsById: Readonly<Record<string, ResolvedElement>>
  /** Cues in application order: priority ascending, then id. */
  readonly lighting: CueDocument
  readonly warnings: readonly Issue[]
  /** Source major version (1 or 2). */
  readonly major: number
}

export type LoadResult =
  | { ok: true; project: ValidatedProject; warnings: Issue[] }
  | { ok: false; errors: Issue[]; warnings: Issue[] }

class Collector {
  readonly errors: Issue[] = []
  readonly warnings: Issue[] = []
  error(file: SourceFile, element: string | undefined, field: string, message: string): void {
    this.errors.push({ severity: 'error', file, ...(element ? { element } : {}), field, message })
  }
  warn(file: SourceFile, element: string | undefined, field: string, message: string): void {
    this.warnings.push({ severity: 'warning', file, ...(element ? { element } : {}), field, message })
  }
  zod(file: SourceFile, element: string | undefined, error: z.ZodError, prefix: (string | number)[] = []): void {
    for (const issue of error.issues) {
      const path = [...prefix, ...issue.path]
      this.error(file, element, pathToField(path), lowerFirst(issue.message))
    }
  }
}

function lowerFirst(s: string): string {
  return s.length > 0 ? s[0]!.toLowerCase() + s.slice(1) : s
}

function pathToField(path: readonly PropertyKey[]): string {
  let out = ''
  for (const part of path) {
    if (typeof part === 'number') out += `[${part}]`
    else out += out ? `.${String(part)}` : String(part)
  }
  return out || '(document)'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rawId(value: unknown, index: number, label: string): string {
  if (isRecord(value) && typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 64) return value.id
  return `${label}[${index}]`
}

function quote(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return `'${String(text).slice(0, 48)}'`
}

/** Validate the three documents of a layered source. Never throws for bad input. */
export function loadProject(docs: SourceDocuments): LoadResult {
  const c = new Collector()
  const fail = (): LoadResult => ({ ok: false, errors: c.errors, warnings: c.warnings })

  // ---- campaign: format and major version first, so a future file gets a precise message.
  if (!isRecord(docs.campaign)) {
    c.error('campaign.json', undefined, '', 'must be a JSON object')
    return fail()
  }
  const rawCampaign = docs.campaign
  if (rawCampaign.format !== SOURCE_FORMAT) {
    c.error('campaign.json', undefined, 'format', `must be '${SOURCE_FORMAT}'`)
    return fail()
  }
  let major = 1
  if (typeof rawCampaign.version === 'string') {
    major = Number(rawCampaign.version.split('.')[0])
    if (Number.isInteger(major) && !(SUPPORTED_SOURCE_MAJORS as readonly number[]).includes(major)) {
      c.error('campaign.json', undefined, 'version', `has unsupported major version ${major}; this build reads ${SUPPORTED_SOURCE_MAJORS.map((m) => `${m}.x`).join(' and ')}`)
      return fail()
    }
  }
  /** v2-only features in a 1.x file are errors: an old reader must never meet them (D36). */
  const needsV2 = (file: SourceFile, element: string | undefined, field: string, what: string) => {
    if (major < 2) c.error(file, element, field, `uses ${what}, which needs source version 2.0.0 (use “Save as interactive copy”)`)
  }
  const campaignParsed = campaignSchema.safeParse(rawCampaign)
  if (!campaignParsed.success) {
    c.zod('campaign.json', undefined, campaignParsed.error)
    return fail()
  }
  const campaign = campaignParsed.data
  const { frameCount } = campaign
  if (campaign.interaction) needsV2('campaign.json', undefined, 'interaction', 'viewer interaction variants')

  if (campaign.kind === 'flattened' && !campaign.video) c.error('campaign.json', undefined, 'video', 'is required for a flattened source')
  if (campaign.kind === 'layered' && campaign.video) c.error('campaign.json', undefined, 'video', 'is only allowed on flattened sources')
  for (const member of ['scene', 'lighting'] as const) {
    const problem = relativePathProblem(campaign[member])
    if (problem) c.error('campaign.json', undefined, member, describePathProblem(problem))
    else if (!campaign[member].toLowerCase().endsWith('.json')) c.error('campaign.json', undefined, member, 'must name a .json member')
  }
  for (const [marker, frame] of Object.entries(campaign.markers)) {
    if (!Number.isInteger(frame) || frame < 0 || frame >= frameCount) {
      c.error('campaign.json', undefined, `markers.${marker}`, `must be an integer frame in [0, ${frameCount})`)
    }
  }

  // ---- assets
  const assets: Record<string, AssetDefinition> = {}
  campaign.assets.forEach((raw, index) => {
    const assetLabel = rawId(raw, index, 'assets')
    let parsed: AssetDefinition | undefined
    if ('generator' in raw) {
      const generator = raw.generator
      if (typeof generator !== 'string' || !(GENERATORS as readonly string[]).includes(generator)) {
        c.error('campaign.json', assetLabel, 'generator', `is not an allowlisted built-in generator: ${quote(generator)}`)
        return
      }
      const schema = generatorAssetSchemas[generator as keyof typeof generatorAssetSchemas]
      const result = schema.safeParse(raw)
      if (!result.success) return c.zod('campaign.json', assetLabel, result.error)
      parsed = result.data
    } else if ('path' in raw && raw.mediaType === 'model/gltf-binary') {
      const result = modelAssetSchema.safeParse(raw)
      if (!result.success) return c.zod('campaign.json', assetLabel, result.error)
      const problem = relativePathProblem(result.data.path)
      if (problem) return c.error('campaign.json', assetLabel, 'path', describePathProblem(problem))
      if (!result.data.path.toLowerCase().endsWith('.glb')) return c.error('campaign.json', assetLabel, 'path', 'must name a .glb file')
      const [lo, hi] = [result.data.bounds.min, result.data.bounds.max]
      if (!(hi[0] > lo[0] && hi[1] > lo[1] && hi[2] > lo[2])) return c.error('campaign.json', assetLabel, 'bounds', 'must have max greater than min on every axis')
      needsV2('campaign.json', assetLabel, 'mediaType', 'a 3D model asset')
      parsed = result.data
    } else if ('path' in raw) {
      const result = fileAssetSchema.safeParse(raw)
      if (!result.success) return c.zod('campaign.json', assetLabel, result.error)
      const problem = relativePathProblem(result.data.path)
      if (problem) return c.error('campaign.json', assetLabel, 'path', describePathProblem(problem))
      parsed = result.data
    } else {
      c.error('campaign.json', assetLabel, '', 'must declare either a built-in generator or a project-local path')
      return
    }
    if (assets[parsed.id]) c.error('campaign.json', parsed.id, 'id', 'is a duplicate asset id')
    else assets[parsed.id] = parsed
  })

  for (const asset of Object.values(assets)) {
    if (!isModelAsset(asset) || asset.fallbackAssetId === undefined) continue
    const still = assets[asset.fallbackAssetId]
    if (!still || !('path' in still) || isModelAsset(still) || !still.mediaType.startsWith('image/'))
      c.error('campaign.json', asset.id, 'fallbackAssetId', `must refer to a project-local image, not ${asset.fallbackAssetId}`)
  }

  // ---- scene
  const sceneEnvelope = sceneEnvelopeSchema.safeParse(docs.scene)
  const elements: SceneElement[] = []
  if (!sceneEnvelope.success) {
    c.zod('scene.json', undefined, sceneEnvelope.error)
  } else {
    sceneEnvelope.data.elements.forEach((raw, index) => {
      const label = rawId(raw, index, 'elements')
      const role = raw.role
      if (!(VISUAL_ROLES as readonly unknown[]).includes(role)) {
        const why =
          role === 'environmentalLighting'
            ? 'environmentalLighting belongs in the cue document, not on the canvas'
            : `is not one of ${VISUAL_ROLES.join(', ')}: ${quote(role)}`
        c.error('scene.json', label, 'role', why)
        return
      }
      const kind = raw.kind
      if (!(ELEMENT_KINDS as readonly unknown[]).includes(kind)) {
        c.error('scene.json', label, 'kind', `is not a supported element kind: ${quote(kind)}`)
        return
      }
      const result = elementSchemas[kind as ElementKind].safeParse(raw)
      if (!result.success) return c.zod('scene.json', label, result.error)
      elements.push(result.data as SceneElement)
    })
  }

  const byId: Record<string, SceneElement> = {}
  for (const el of elements) {
    if (byId[el.id]) c.error('scene.json', el.id, 'id', 'is a duplicate element id')
    else byId[el.id] = el
  }

  const palette = campaign.palette
  const resolved: ResolvedElement[] = []
  for (const el of Object.values(byId)) {
    if (el.kind === 'model3d') {
      needsV2('scene.json', el.id, 'kind', 'a 3D model subject')
      const asset = assets[el.assetId]
      if (!asset) c.error('scene.json', el.id, 'assetId', `refers to missing asset ${el.assetId}`)
      else if (!isModelAsset(asset)) c.error('scene.json', el.id, 'assetId', 'must refer to a 3D model asset (model/gltf-binary)')
      if (el.role !== 'subject') c.error('scene.json', el.id, 'role', 'must be subject: a 3D model is a way to draw the subject, not a role')
    }
    if (el.tracks?.yaw) {
      needsV2('scene.json', el.id, 'tracks.yaw', 'an authored turn')
      if (el.kind !== 'model3d') c.error('scene.json', el.id, 'tracks.yaw', 'only applies to 3D model subjects')
    }
    if (el.kind === 'asset' && isModelAsset(assets[el.assetId])) c.error('scene.json', el.id, 'assetId', 'refers to a 3D model; use kind model3d for a 3D subject')
    if (el.kind === 'asset') {
      const asset = assets[el.assetId]
      if (!asset) c.error('scene.json', el.id, 'assetId', `refers to missing asset ${el.assetId}`)
      else if ('generator' in asset && asset.generator === 'perfumeBottle' && el.role !== 'subject')
        c.warn('scene.json', el.id, 'assetId', 'draws a product but the element is not in the subject role')
      if (el.plane && !(asset && 'generator' in asset && asset.generator === 'goldDust'))
        c.warn('scene.json', el.id, 'plane', 'only affects particle generators')
    }
    if ('colorSlot' in el && el.colorSlot !== undefined && !(el.colorSlot in palette)) {
      c.error('scene.json', el.id, 'colorSlot', `refers to missing palette color ${el.colorSlot}`)
    }
    if (el.kind === 'trail' && !(el.peakMarker in campaign.markers)) {
      c.error('scene.json', el.id, 'peakMarker', `refers to missing marker ${el.peakMarker}`)
    }
    if (el.kind === 'text') checkTextFit(c, el, campaign)

    const start = el.start ?? 0
    const end = el.end ?? frameCount
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > frameCount || start >= end) {
      c.error('scene.json', el.id, 'start', `and end must be integer frames with 0 ≤ start < end ≤ ${frameCount}`)
    }
    const resolvedTracks: ResolvedTracks = {}
    for (const property of ANIMATABLE) {
      const keys = el.tracks?.[property]
      if (!keys) continue
      const resolvedKeys = resolveKeys(c, el.id, property, keys, campaign.markers, frameCount)
      if (resolvedKeys) resolvedTracks[property] = resolvedKeys
    }
    resolved.push({ ...el, resolvedTracks, interval: [start, end] as const })
  }

  // Bindings: existence, cycles, then role expectations.
  const subjectOf = (el: SceneElement): string | undefined => ('subjectId' in el ? el.subjectId : undefined)
  for (const el of Object.values(byId)) {
    const target = subjectOf(el)
    if (target === undefined) continue
    if (target === el.id) c.error('scene.json', el.id, 'subjectId', 'binds the element to itself (cyclic binding)')
    else if (!byId[target]) c.error('scene.json', el.id, 'subjectId', `refers to missing element ${target}`)
  }
  const reported = new Set<string>()
  for (const el of Object.values(byId)) {
    const seen: string[] = []
    let cursor: SceneElement | undefined = el
    while (cursor) {
      if (seen.includes(cursor.id)) {
        const cycle = seen.slice(seen.indexOf(cursor.id))
        const key = [...cycle].sort().join('>')
        if (!reported.has(key) && cycle.length > 1) {
          reported.add(key)
          c.error('scene.json', cycle[0], 'subjectId', `forms a cyclic binding: ${[...cycle, cursor.id].join(' → ')}`)
        }
        break
      }
      seen.push(cursor.id)
      const next = subjectOf(cursor)
      cursor = next ? byId[next] : undefined
    }
  }
  for (const el of Object.values(byId)) {
    if ((el.kind === 'shadow' || el.kind === 'glint' || el.kind === 'trail') && byId[el.subjectId]) {
      const subject = byId[el.subjectId]!
      if (subject.role !== 'subject') c.error('scene.json', el.id, 'subjectId', `must refer to a subject element, but ${subject.id} is ${subject.role}`)
      else if (subject.kind !== 'asset' && subject.kind !== 'model3d') c.error('scene.json', el.id, 'subjectId', `must refer to an artwork subject, but ${subject.id} is ${subject.kind}`)
    }
  }

  // ---- interaction (v2)
  if (campaign.interaction) {
    const ia = campaign.interaction
    const subject = byId[ia.subjectId]
    if (!subject) c.error('campaign.json', undefined, 'interaction.subjectId', `refers to missing element ${ia.subjectId}`)
    else if (subject.role !== 'subject' || (subject.kind !== 'asset' && subject.kind !== 'model3d'))
      c.error('campaign.json', undefined, 'interaction.subjectId', `must refer to a subject artwork element, but ${subject.id} is ${subject.role} ${subject.kind}`)
    if (ia.rules.exitNear > ia.rules.enterNear) c.error('campaign.json', undefined, 'interaction.rules.exitNear', 'must not exceed enterNear (hysteresis)')
    for (const r of ia.reveal) if (!byId[r]) c.error('campaign.json', undefined, 'interaction.reveal', `refers to missing element ${r}`)
    const keys = new Set<string>()
    ia.variants.forEach((v, i) => {
      const field = `interaction.variants[${i}]`
      if (keys.has(v.key)) c.error('campaign.json', v.key, `${field}.key`, 'is a duplicate variant key')
      keys.add(v.key)
      const asset = assets[v.assetId]
      if (!asset) c.error('campaign.json', v.key, `${field}.assetId`, `refers to missing asset ${v.assetId}`)
      else if (subject && subject.kind === 'model3d' && !isModelAsset(asset)) c.error('campaign.json', v.key, `${field}.assetId`, 'must be a 3D model for a 3D subject')
      else if (subject && subject.kind === 'asset' && isModelAsset(asset)) c.error('campaign.json', v.key, `${field}.assetId`, 'must be 2D artwork for a 2D subject')
      for (const id of Object.keys(v.text ?? {})) {
        const el = byId[id]
        if (!el || el.kind !== 'text') c.error('campaign.json', v.key, `${field}.text.${id}`, 'must name a text element')
      }
    })
    if (!keys.has(ia.defaultVariant)) c.error('campaign.json', undefined, 'interaction.defaultVariant', `is not one of the variants: ${ia.defaultVariant}`)
  }

  // ---- flattened video sources
  if (campaign.video) {
    const asset = assets[campaign.video.assetId]
    if (!asset) c.error('campaign.json', undefined, 'video.assetId', `refers to missing asset ${campaign.video.assetId}`)
    else if (!('path' in asset) || asset.mediaType !== 'video/mp4') c.error('campaign.json', undefined, 'video.assetId', 'must refer to a project-local video/mp4 file')
    else if (asset.width !== campaign.canvas.width || asset.height !== campaign.canvas.height) c.error('campaign.json', asset.id, 'width', 'and height must equal the canvas of the normalized video')
    const [x, y, w, h] = campaign.video.activeRect
    if (x + w > 1.000001 || y + h > 1.000001) c.error('campaign.json', undefined, 'video.activeRect', 'must lie inside the canvas')
  }
  if (campaign.kind === 'flattened' && elements.length > 0) {
    c.error('scene.json', undefined, 'elements', 'must be empty for a flattened source: its artwork is baked into the video and cannot be separated into layers')
  }
  for (const el of elements) {
    if (el.kind !== 'asset') continue
    const a = assets[el.assetId]
    if (a && 'path' in a && a.mediaType === 'video/mp4') c.error('scene.json', el.id, 'assetId', 'refers to a video; videos are only used as the input of a flattened source')
  }

  // ---- cues
  let lighting: CueDocument | undefined
  const cueEnvelope = cueEnvelopeSchema.safeParse(docs.cues)
  if (!cueEnvelope.success) {
    c.zod('cues.json', undefined, cueEnvelope.error)
  } else {
    const env = cueEnvelope.data
    const zones = env.layout.reduce((a, b) => a + b, 0)
    if (zones > MAX_ZONES) c.error('cues.json', undefined, 'layout', `has ${zones} zones; the limit is ${MAX_ZONES}`)
    const cues: Cue[] = []
    const cueIds = new Set<string>()
    env.cues.forEach((raw, index) => {
      const label = rawId(raw, index, 'cues')
      const effect = raw.effect
      if (!(CUE_EFFECTS as readonly unknown[]).includes(effect)) {
        c.error('cues.json', label, 'effect', `is not one of ${CUE_EFFECTS.join(', ')}: ${quote(effect)}`)
        return
      }
      const result = cueSchemas[effect as keyof typeof cueSchemas].safeParse(raw)
      if (!result.success) return c.zod('cues.json', label, result.error)
      const cue = result.data as Cue
      if (cueIds.has(cue.id)) return c.error('cues.json', cue.id, 'id', 'is a duplicate cue id')
      cueIds.add(cue.id)
      if (cue.effect === 'bloom') {
        if (!(cue.peakMarker in campaign.markers)) c.error('cues.json', cue.id, 'peakMarker', `refers to missing marker ${cue.peakMarker}`)
      } else {
        const { start, end } = cue
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > frameCount || start >= end) {
          c.error('cues.json', cue.id, 'start', `and end must be integer frames with 0 ≤ start < end ≤ ${frameCount}`)
        }
        if (cue.effect === 'hold' && cue.fadeInFrames + cue.fadeOutFrames > end - start) {
          c.warn('cues.json', cue.id, 'fadeInFrames', 'and fadeOutFrames overlap; the hold never reaches full level')
        }
      }
      cues.push(cue)
    })
    for (const v of campaign.interaction?.variants ?? [])
      for (const id of Object.keys(v.cueColors ?? {})) if (!cueIds.has(id)) c.error('campaign.json', v.key, `interaction.variants.${v.key}.cueColors.${id}`, 'must name a cue')
    cues.sort((a, b) => a.priority - b.priority || compareIds(a.id, b.id))
    lighting = { ...env, cues }
  }

  if (resolved.length === 0 && sceneEnvelope.success && campaign.kind === 'layered') c.warn('scene.json', undefined, 'elements', 'is empty; the ad will show a black frame')

  if (c.errors.length > 0 || !lighting) return fail()

  resolved.sort((a, b) => a.z - b.z || compareIds(a.id, b.id))
  const elementsById: Record<string, ResolvedElement> = {}
  for (const el of resolved) elementsById[el.id] = el

  const project: ValidatedProject = {
    source: docs,
    campaign,
    markers: { ...campaign.markers },
    assets,
    elements: resolved,
    elementsById,
    lighting,
    warnings: c.warnings,
    major,
  }
  return { ok: true, project, warnings: c.warnings }
}

export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function resolveKeys(
  c: Collector,
  elementId: string,
  property: AnimatableProperty,
  keys: readonly Keyframe[],
  markers: Record<string, number>,
  frameCount: number,
): ResolvedKey[] | undefined {
  const out: ResolvedKey[] = []
  let ok = true
  keys.forEach((key, index) => {
    const field = `tracks.${property}[${index}].at`
    const at = resolveTime(key.at, markers)
    if (at.error) {
      c.error('scene.json', elementId, field, at.error)
      ok = false
      return
    }
    if (!Number.isInteger(at.frame) || at.frame < 0 || at.frame >= frameCount) {
      c.error('scene.json', elementId, field, `must resolve to an integer frame in [0, ${frameCount}), got ${at.frame}`)
      ok = false
      return
    }
    if ((property === 'opacity' || property === 'progress') && (key.value < 0 || key.value > 1)) {
      c.error('scene.json', elementId, `tracks.${property}[${index}].value`, 'must be between 0 and 1')
      ok = false
      return
    }
    out.push({ at: at.frame, value: key.value, easing: key.easing ?? 'linear' })
  })
  if (!ok) return undefined
  out.sort((a, b) => a.at - b.at)
  for (let i = 1; i < out.length; i++) {
    if (out[i]!.at === out[i - 1]!.at) {
      c.error('scene.json', elementId, `tracks.${property}`, `has two keyframes at frame ${out[i]!.at} after resolving markers`)
      return undefined
    }
  }
  return out
}

function resolveTime(at: KeyTime, markers: Record<string, number>): { frame: number; error?: undefined } | { frame: number; error: string } {
  if (typeof at === 'number') return { frame: at }
  const base = markers[at.marker]
  if (base === undefined) return { frame: NaN, error: `refers to missing marker ${at.marker}` }
  return { frame: base + at.offset }
}

function checkTextFit(c: Collector, el: Extract<SceneElement, { kind: 'text' }>, campaign: Campaign): void {
  // Conservative estimate (no font metrics in the pure core); the renderer measures precisely.
  const { width, height } = campaign.canvas
  const px = el.fontSize * height
  const spacing = el.letterSpacing ?? 0.1
  const estimate = el.content.length * px * (0.56 + spacing)
  if (estimate > width * 0.88) {
    c.warn('scene.json', el.id, 'content', 'may exceed the safe margins at this font size; check the preview')
  }
  const [, y] = el.position ?? [0.5, 0.5]
  if (y - el.fontSize < 0.04 || y + el.fontSize > 0.96) c.warn('scene.json', el.id, 'position', 'places text close to the top or bottom edge')
}

/** Re-validate with changed marker values. The only data change is the marker map. */
export function withMarkers(project: ValidatedProject, overrides: Record<string, number>): LoadResult {
  const campaign = project.source.campaign as Record<string, unknown>
  const markers = { ...(campaign.markers as Record<string, number>), ...overrides }
  return loadProject({ ...project.source, campaign: { ...campaign, markers } })
}

/** Narrow helper for callers that know the input is valid (fixtures, tests). */
export function loadProjectOrThrow(docs: SourceDocuments): ValidatedProject {
  const result = loadProject(docs)
  if (!result.ok) throw new Error(result.errors.map(formatIssue).join('\n'))
  return result.project
}

export const ALL_ROLES = ROLES
