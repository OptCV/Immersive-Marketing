// Local service client and project session. Same-origin only. Every document
// that crosses the boundary is validated again here with the shared loader.
import { documentsEqual } from '../core/edits.ts'
import { formatIssue, loadProject, withMarkers, type SourceDocuments, type ValidatedProject } from '../core/validate.ts'
import { imageCache } from './images.ts'
import { modelSource } from './models.ts'
import { isModelAsset } from '../core/schema.ts'
import { NEUTRAL_VIEWER } from '../core/evaluate.ts'
import { store, EMPTY_INSPECTION } from './store.ts'
import { bindingSchema, makeInteractiveCampaign, sourceName, type VariantInput } from '../core/interactive.ts'
import { modelEnvelope } from '../core/evaluate.ts'
import type { ModelAsset } from '../core/schema.ts'
import { briefSchema } from '../core/template.ts'

const WRITE_HEADERS = { 'x-immersive-client': 'studio' }
export const MAX_HISTORY = 100

export type ProjectSummary = { id: string; title: string; revision: number; kind: string; template?: { id: string; version: number }; canvas: { width: number; height: number }; updatedAt: string }
export type ProjectList = { references: { id: string; title: string; readOnly: true }[]; projects: ProjectSummary[] }
export type BriefEntry = { name: string; brief: Record<string, unknown> | null; valid: boolean; issues?: string[] }

type ApiError = Error & { status?: number; issues?: string[]; currentRevision?: number }

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, { cache: 'no-store', ...init, headers: { ...(init.method && init.method !== 'GET' ? WRITE_HEADERS : {}), ...(init.headers ?? {}) } })
  } catch {
    throw Object.assign(new Error('The local service is not reachable. Start it with "bun run dev" or "bun run demo".'), { status: 0 })
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw Object.assign(new Error(String(body.error ?? `HTTP ${res.status}`)), {
      status: res.status,
      issues: (body.issues as string[] | undefined) ?? [],
      currentRevision: body.currentRevision as number | undefined,
    }) as ApiError
  }
  return body as T
}

const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

export async function checkHealth(): Promise<void> {
  try {
    const body = await call<{ version: string; mode: string; outputMode: string; missingOptional: { name: string; neededBy: string }[] }>('/api/health')
    store.set({ health: { status: 'ok', version: body.version, mode: body.mode, outputMode: body.outputMode, missingOptional: body.missingOptional, checkedAt: Date.now() } })
  } catch (error) {
    store.set({ health: { status: 'error', message: (error as Error).message, checkedAt: Date.now() } })
  }
}

function setUrl(source: { kind: 'reference' | 'project'; id: string }) {
  const url = new URL(location.href)
  if (source.kind === 'project') url.searchParams.set('project', source.id)
  else url.searchParams.delete('project')
  history.replaceState(null, '', url)
}

/** Install validated documents as the open session. */
function openSession(source: { kind: 'reference' | 'project'; id: string }, documents: SourceDocuments, revision: number, warnings: string[]): boolean {
  const result = loadProject(documents)
  if (!result.ok) {
    store.set({ load: { status: 'error', errors: result.errors.map(formatIssue), warnings } })
    return false
  }
  imageCache.reset(source.kind === 'project' ? source.id : null, Number((documents.campaign as { fps?: number }).fps ?? 30))
  modelSource.reset(source.kind === 'project' ? source.id : null)
  // Preload every 3D product a viewer can switch to, so a swipe never waits on a download.
  modelSource.preload(Object.values(result.project.assets).filter(isModelAsset))
  store.set({
    source,
    readOnly: source.kind === 'reference',
    saved: { documents, revision },
    draft: documents,
    dirty: false,
    undoStack: [],
    redoStack: [],
    save: { status: 'idle' },
    editError: null,
    base: result.project,
    project: result.project,
    markerOverrides: {},
    markerError: null,
    inspection: EMPTY_INSPECTION,
    viewer: NEUTRAL_VIEWER,
    simulation: null,
    selection: { kind: 'project' },
    assetErrors: {},
    load: { status: 'ready', errors: [], warnings: [...result.warnings.map(formatIssue), ...warnings] },
  })
  setUrl(source)
  return true
}

/** Ask before discarding unsaved work. */
export function confirmDiscard(): boolean {
  return !store.get().dirty || window.confirm('You have unsaved changes. Discard them?')
}

export async function loadReference(): Promise<void> {
  store.set({ load: { status: 'loading', errors: [], warnings: [] } })
  try {
    const body = await call<{ documents: SourceDocuments; warnings: string[] }>('/api/reference/aurel')
    openSession({ kind: 'reference', id: 'aurel' }, body.documents, Number((body.documents.campaign as { revision?: number }).revision ?? 1), body.warnings ?? [])
  } catch (error) {
    const e = error as ApiError
    store.set({ load: { status: 'error', errors: [e.status === 0 ? 'Could not reach the local service to open the reference campaign.' : e.message, ...(e.issues ?? [])], warnings: [] } })
  }
}

export async function openProject(id: string): Promise<boolean> {
  store.set({ load: { status: 'loading', errors: [], warnings: [] } })
  try {
    const body = await call<{ id: string; revision: number; documents: SourceDocuments; warnings: string[] }>(`/api/projects/${encodeURIComponent(id)}`)
    return openSession({ kind: 'project', id: body.id }, body.documents, body.revision, body.warnings)
  } catch (error) {
    const e = error as ApiError
    store.set({ load: { status: 'error', errors: [e.status === 404 ? `Project ${id} was not found in the workspace.` : e.message, ...(e.issues ?? [])], warnings: [] } })
    return false
  }
}

/** Reopen whatever the URL names (?project=id), else the reference demo. */
export async function openInitial(): Promise<void> {
  const id = new URLSearchParams(location.search).get('project')
  if (id) await openProject(id)
  else await loadReference()
}

export async function listProjects(): Promise<ProjectList> {
  return call<ProjectList>('/api/projects')
}

export async function listBriefs(): Promise<{ briefs: BriefEntry[]; templates: { id: string; version: number; title: string }[] }> {
  return call('/api/briefs')
}

export async function createFromReference(referenceId: string): Promise<string> {
  const body = await call<{ id: string }>('/api/projects', jsonInit('POST', { fromReference: referenceId }))
  return body.id
}

export async function createFromBrief(brief: unknown): Promise<string> {
  const body = await call<{ id: string }>('/api/projects', jsonInit('POST', { brief }))
  return body.id
}

export async function duplicateProject(id: string): Promise<string> {
  const body = await call<{ id: string }>(`/api/projects/${encodeURIComponent(id)}/duplicate`, jsonInit('POST', {}))
  return body.id
}

// ---------------------------------------------------------------- editing

/** Apply a pure edit to the draft. Invalid results are refused and the draft is unchanged. */
export function applyEdit(edit: (docs: SourceDocuments) => SourceDocuments, label: string): boolean {
  const s = store.get()
  if (s.readOnly || !s.draft || !s.saved) return false
  let next: SourceDocuments
  try {
    next = edit(s.draft)
  } catch (error) {
    store.set({ editError: `${label}: ${(error as Error).message}` })
    return false
  }
  if (next === s.draft) return true
  const result = loadProject(next)
  if (!result.ok) {
    const message = `${label} was not applied: ${formatIssue(result.errors[0]!)}`
    store.set({ editError: message, announcement: message })
    return false
  }
  store.set({
    draft: next,
    base: result.project,
    project: result.project,
    undoStack: [...s.undoStack, s.draft].slice(-MAX_HISTORY),
    redoStack: [],
    dirty: !documentsEqual(next, s.saved.documents),
    editError: null,
    save: s.save.status === 'conflict' ? s.save : { status: 'idle' },
    announcement: label,
  })
  return true
}

function restore(docs: SourceDocuments, undoStack: SourceDocuments[], redoStack: SourceDocuments[], label: string) {
  const s = store.get()
  const result = loadProject(docs)
  if (!result.ok || !s.saved) return
  store.set({ draft: docs, base: result.project, project: result.project, undoStack, redoStack, dirty: !documentsEqual(docs, s.saved.documents), editError: null, announcement: label })
}

export function undo(): void {
  const s = store.get()
  const previous = s.undoStack.at(-1)
  if (!previous || !s.draft) return
  restore(previous, s.undoStack.slice(0, -1), [...s.redoStack, s.draft], 'Undone')
}

export function redo(): void {
  const s = store.get()
  const next = s.redoStack.at(-1)
  if (!next || !s.draft) return
  restore(next, [...s.undoStack, s.draft], s.redoStack.slice(0, -1), 'Redone')
}

export async function saveProject(): Promise<boolean> {
  const s = store.get()
  if (s.readOnly || !s.source || s.source.kind !== 'project' || !s.draft || !s.saved || s.save.status === 'saving') return false
  store.set({ save: { status: 'saving' } })
  try {
    const body = await call<{ revision: number; documents: SourceDocuments }>(`/api/projects/${encodeURIComponent(s.source.id)}`, jsonInit('PUT', { expectedRevision: s.saved.revision, documents: s.draft }))
    const current = store.get()
    // Edits made while the request was in flight stay as unsaved changes.
    const editedMeanwhile = current.draft !== s.draft
    const result = loadProject(editedMeanwhile ? current.draft! : body.documents)
    store.set({
      saved: { documents: body.documents, revision: body.revision },
      ...(editedMeanwhile ? {} : { draft: body.documents }),
      ...(result.ok ? { base: result.project, project: result.project } : {}),
      dirty: editedMeanwhile,
      save: { status: 'saved', at: Date.now() },
      announcement: `Saved revision ${body.revision}`,
    })
    return true
  } catch (error) {
    const e = error as ApiError
    if (e.status === 409) store.set({ save: { status: 'conflict', currentRevision: e.currentRevision ?? 0 }, announcement: 'Not saved: this project changed elsewhere' })
    else store.set({ save: { status: 'error', message: e.message, issues: e.issues ?? [] }, announcement: `Not saved: ${e.message}` })
    return false
  }
}

/** After a conflict: keep this tab's work by saving it as a new project. */
export async function saveAsCopy(): Promise<void> {
  const s = store.get()
  if (!s.draft || !s.source || s.source.kind !== 'project') return
  try {
    const title = `${String((s.draft.campaign as { title?: string }).title ?? 'Campaign')} (my version)`
    const body = await call<{ id: string }>('/api/projects', jsonInit('POST', { documents: s.draft, title, assetsFrom: s.source.id }))
    store.set({ dirty: false })
    await openProject(body.id)
  } catch (error) {
    const e = error as ApiError
    store.set({ save: { status: 'error', message: e.message, issues: e.issues ?? [] } })
  }
}

/**
 * “Save as interactive copy”: a new project at source version 2.0.0 with the
 * current draft. The v1 original is never migrated in place (D36).
 */
export async function saveAsInteractiveCopy(): Promise<void> {
  const s = store.get()
  if (!s.draft || !s.source || s.source.kind !== 'project') return
  try {
    const c = s.draft.campaign as Record<string, unknown>
    const documents = { ...s.draft, campaign: { ...c, version: '2.0.0' } }
    const body = await call<{ id: string }>('/api/projects', jsonInit('POST', { documents, title: `${String(c.title ?? 'Campaign')} (interactive)`, assetsFrom: s.source.id }))
    store.set({ dirty: false })
    await openProject(body.id)
  } catch (error) {
    const e = error as ApiError
    store.set({ save: { status: 'error', message: e.message, issues: e.issues ?? [] } })
  }
}

export type UploadResult = { asset: Record<string, unknown>; info: { hasAlpha: boolean; width: number; height: number; mediaType: string } }

/** Upload a local image after decoding it in the browser. The project is unchanged until the caller applies an edit. */
export async function uploadImage(file: File, credit: string): Promise<UploadResult> {
  const s = store.get()
  if (!s.source || s.source.kind !== 'project') throw new Error('Duplicate the reference before importing artwork.')
  try {
    const bitmap = await createImageBitmap(file)
    bitmap.close()
  } catch {
    throw new Error(`${file.name} could not be decoded as an image.`)
  }
  return call<UploadResult>(`/api/projects/${encodeURIComponent(s.source.id)}/assets`, {
    method: 'POST',
    headers: { 'content-type': file.type || 'application/octet-stream', 'x-asset-credit': encodeURIComponent(credit), 'x-file-name': encodeURIComponent(file.name) },
    body: file,
  })
}

export type ModelUpload = { asset: Record<string, unknown>; stats: { triangles: number; bytes: number }; warnings: string[] }

/** Upload a GLB to a workspace project through the local importer (validated, hashed, original kept). */
export async function uploadModel(projectId: string, file: Blob & { name?: string }, credit: string): Promise<ModelUpload> {
  return call<ModelUpload>(`/api/projects/${encodeURIComponent(projectId)}/assets`, {
    method: 'POST',
    headers: { 'content-type': 'model/gltf-binary', 'x-asset-credit': encodeURIComponent(credit), 'x-file-name': encodeURIComponent(file.name ?? 'model.glb') },
    body: file,
  })
}

/** Upload a PNG produced in the browser (e.g. a model's neutral still) to a workspace project. */
export async function uploadPng(projectId: string, png: Blob, name: string, credit: string): Promise<UploadResult> {
  return call<UploadResult>(`/api/projects/${encodeURIComponent(projectId)}/assets`, {
    method: 'POST',
    headers: { 'content-type': 'image/png', 'x-asset-credit': encodeURIComponent(credit), 'x-file-name': encodeURIComponent(name) },
    body: png,
  })
}

export type InteractiveProgress = (message: string) => void

/**
 * T15: build the interactive AUREL campaign through the real importer. The kit
 * files are read once here and never referenced again; afterwards the project
 * needs only its own registered assets.
 */
export async function createInteractiveCampaign(input: { binding: unknown; models: File[]; title?: string }, progress: InteractiveProgress): Promise<{ id: string; warnings: string[] }> {
  const parsed = bindingSchema.safeParse(input.binding)
  if (!parsed.success) throw new Error(`The interaction binding is not valid: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`)
  const binding = parsed.data
  const files = new Map(input.models.map((f) => [f.name.toLowerCase(), f]))
  const pick = binding.variants.map((v, i) => files.get(sourceName(v.source)) ?? input.models[i])
  if (pick.some((f) => !f)) throw new Error(`Choose one GLB for each variant (${binding.variants.map((v) => sourceName(v.source)).join(', ')}).`)
  progress('Creating the project from AUREL · Golden Hour')
  const created = await call<{ id: string }>('/api/projects', jsonInit('POST', { fromReference: 'aurel', title: input.title ?? 'AUREL · Interactive' }))
  const id = created.id
  const warnings: string[] = []
  const inputs: Record<string, VariantInput> = {}
  for (const [i, v] of binding.variants.entries()) {
    const file = pick[i]!
    progress(`Importing ${file.name} (${v.name})`)
    const up = await uploadModel(id, file, `${v.name} product model (${file.name})`)
    warnings.push(...up.warnings.map((w) => `${file.name}: ${w}`))
    const model = up.asset as unknown as ModelAsset
    inputs[v.key] = { model }
    progress(`Rendering the neutral still of ${v.name}`)
    const still = await renderModelStill(id, model).catch((e: Error) => {
      warnings.push(`${v.name}: no still fallback (${e.message})`)
      return null
    })
    if (still) inputs[v.key]!.still = (await uploadPng(id, still, `${v.key}-still.png`, `Neutral still generated from ${file.name} at import`)).asset
  }
  progress('Composing the variants')
  const briefs = (await listBriefs()).briefs.flatMap((b) => {
    const r = briefSchema.safeParse(b.brief)
    return r.success ? [r.data] : []
  })
  const record = await call<{ revision: number; documents: SourceDocuments }>(`/api/projects/${encodeURIComponent(id)}`)
  const made = makeInteractiveCampaign(record.documents, binding, inputs, briefs)
  if (!made.ok) throw new Error(made.errors.join(' '))
  progress('Saving revision 2')
  await call(`/api/projects/${encodeURIComponent(id)}`, jsonInit('PUT', { expectedRevision: record.revision, documents: made.documents }))
  return { id, warnings }
}

/** A transparent still of the model's neutral pose with the same framing as the 3D pass (for the no-WebGL fallback). */
export async function renderModelStill(projectId: string, model: ModelAsset): Promise<Blob> {
  const { ThreeModelSource } = await import('../render3d/three-models.ts')
  const source = new ThreeModelSource(
    async (path) => {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/${path}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.arrayBuffer()
    },
    () => undefined,
  )
  try {
    if (source.unavailableReason) throw new Error(source.unavailableReason)
    const [loaded] = await source.preload([model.path])
    if (loaded?.error) throw new Error(loaded.error)
    const envelope = modelEnvelope(model.bounds, 24)
    const h = 960
    const w = Math.round((h * envelope.w) / envelope.h)
    const r = source.get({ assetId: model.id, path: model.path, sha256: model.sha256, bounds: model.bounds, yawDeg: 0, envelope, tint: '#FFFFFF' }, w, h)
    if (r.state !== 'ready') throw new Error('the model did not render')
    const canvas = r.image as HTMLCanvasElement
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'))
    if (!blob) throw new Error('the still could not be encoded')
    return blob
  } finally {
    source.dispose()
  }
}

// ---------------------------------------------------------------- reference experiments

/** Try a temporary marker value on the read-only reference. Invalid timing is refused. */
export function setMarkerExperiment(name: string, frame: number): boolean {
  const { base, markerOverrides } = store.get()
  if (!base) return false
  const overrides = { ...markerOverrides, [name]: frame }
  for (const [key, value] of Object.entries(overrides)) if (base.markers[key] === value) delete overrides[key]
  if (Object.keys(overrides).length === 0) {
    store.set({ project: base, markerOverrides: {}, markerError: null })
    return true
  }
  const result = withMarkers(base, overrides)
  if (!result.ok) {
    store.set({ markerError: result.errors.map(formatIssue).join('\n') })
    return false
  }
  store.set({ project: result.project, markerOverrides: overrides, markerError: null })
  return true
}

export function resetMarker(name: string): void {
  const { base } = store.get()
  if (base && base.markers[name] !== undefined) setMarkerExperiment(name, base.markers[name]!)
}

export type { ValidatedProject }

// ---------------------------------------------------------------- M3: builds, jobs, packages, video import

export type JobState = {
  id: string
  kind: 'build' | 'import'
  label: string
  projectId?: string
  status: 'running' | 'succeeded' | 'failed' | 'cancelled'
  phase: string
  fraction: number
  message: string
  error?: { message: string; detail?: string }
  result?: Record<string, unknown>
}

export type BuildSummary = { packageId: string; sourceRevision: number; mode: string; builtAt: string; frames: number; width: number; height: number; files: { path: string; bytes: number; sha256: string }[] }

export type PackageInfo = { ok: boolean; errors: string[]; checks: string[]; location: string; proofLocation: string; manifest?: { packageId: string; sourceRevision: number; lighting: { mode: string; edges: number[] }; video: { frameCount: number; width: number; height: number }; poster: { frame: number }; files: { path: string; bytes: number; sha256: string }[] } }

/** Start a build of the saved revision (workspace project) or of the reference. */
export async function startBuild(source: { kind: 'reference' | 'project'; id: string }, opts: { lighting: string; quality: string; edition?: 'standard' | 'live' }): Promise<JobState> {
  const path = source.kind === 'reference' ? `/api/reference/${encodeURIComponent(source.id)}/builds` : `/api/projects/${encodeURIComponent(source.id)}/builds`
  const body = await call<{ job: JobState }>(path, jsonInit('POST', opts))
  return body.job
}

export const getJob = (id: string) => call<JobState>(`/api/jobs/${encodeURIComponent(id)}`)
export const cancelJob = (id: string) => call<JobState>(`/api/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
export const listBuilds = (sourceId: string) => call<{ builds: BuildSummary[] }>(`/api/projects/${encodeURIComponent(sourceId)}/builds`)
export const getPackage = (packageId: string) => call<PackageInfo>(`/api/packages/${encodeURIComponent(packageId)}`)

export type LiveSummary = { packageId: string; sourceRevision: number; builtAt: string; fallbackPackageId: string; variants: { key: string; name: string }[]; defaultVariant: string; bytes: number; files: number }
export type LiveInfo = { ok: boolean; errors: string[]; checks: string[]; location: string }
export const listLive = (sourceId: string) => call<{ editions: LiveSummary[] }>(`/api/projects/${encodeURIComponent(sourceId)}/live`)
export const getLive = (packageId: string) => call<LiveInfo>(`/api/live/${encodeURIComponent(packageId)}`)

/** Poll a job until it ends. */
export async function waitForJob(id: string, onUpdate: (job: JobState) => void, signal?: AbortSignal): Promise<JobState> {
  for (;;) {
    const job = await getJob(id)
    onUpdate(job)
    if (job.status !== 'running' || signal?.aborted) return job
    await new Promise((r) => setTimeout(r, 400))
  }
}

export async function importVideo(file: File, meta: { title: string; credit: string; fit: 'contain' | 'crop'; canvas: 'auto' | 'portrait' | 'landscape' }): Promise<JobState> {
  const body = await call<{ job: JobState }>('/api/projects/import-video', {
    method: 'POST',
    headers: {
      'content-type': file.type || 'application/octet-stream',
      'x-title': encodeURIComponent(meta.title),
      'x-asset-credit': encodeURIComponent(meta.credit),
      'x-file-name': encodeURIComponent(file.name),
      'x-fit': meta.fit,
      'x-canvas': meta.canvas,
    },
    body: file,
  })
  return body.job
}
