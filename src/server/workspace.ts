// Local project store. Layout under the app-owned workspace directory:
//
//   projects/<id>/current.json            pointer { revision, updatedAt }
//   projects/<id>/revisions/<n>/           immutable campaign.json, scene.json, cues.json
//   projects/<id>/assets/<asset>.<ext>     working copies referenced by relative path
//   projects/<id>/originals/<asset>.<ext>  unchanged uploads + <asset>.json credit note
//   staging/                               in-progress writes (ours; cleaned at start)
//
// A save stages a complete revision, validates it, renames the directory into
// place and only then atomically replaces the pointer. An interruption at any
// step leaves the previous pointer, and therefore the previous revision, intact.
import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { relativePathProblem } from '../core/paths.ts'
import { formatIssue, loadProject, type SourceDocuments } from '../core/validate.ts'
import { inspectImage, type ImageInfo } from './images.ts'
import { inspectModel, type ModelStats } from './models.ts'

export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024
const MEMBERS = ['campaign.json', 'scene.json', 'cues.json'] as const
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/
const ASSET_FILE = /^[a-z0-9][a-z0-9-]{0,63}\.(png|jpg|webp|mp4|glb)$/

export class WorkspaceError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 413 | 415 | 422 | 500,
    message: string,
    readonly details: { issues?: string[]; currentRevision?: number } = {},
  ) {
    super(message)
  }
}

export type ProjectSummary = {
  id: string
  title: string
  revision: number
  kind: string
  template?: { id: string; version: number }
  canvas: { width: number; height: number }
  updatedAt: string
}

export type ProjectRecord = { id: string; revision: number; updatedAt: string; documents: SourceDocuments; warnings: string[] }

export type Failpoint = 'after-stage' | 'after-revision'

type Pointer = { revision: number; updatedAt: string }

export class Workspace {
  private locks = new Map<string, Promise<unknown>>()
  /** Test hook: throw at a named step to simulate an interrupted write. */
  failpoint: ((step: Failpoint) => void) | undefined

  constructor(readonly root: string) {}

  private get projectsDir() {
    return join(this.root, 'projects')
  }
  private get stagingDir() {
    return join(this.root, 'staging')
  }
  private projectDir(id: string) {
    return join(this.projectsDir, id)
  }

  /** Project root that relative asset paths resolve against (for builds). */
  async projectPath(id: string): Promise<string> {
    await this.pointer(id)
    return this.projectDir(id)
  }

  /** Create directories and remove leftovers of interrupted writes (only our own staging and unpublished revisions). */
  async init(): Promise<{ removed: string[] }> {
    await mkdir(this.projectsDir, { recursive: true })
    await mkdir(this.stagingDir, { recursive: true })
    const removed: string[] = []
    for (const name of await readdir(this.stagingDir)) {
      await rm(join(this.stagingDir, name), { recursive: true, force: true })
      removed.push(`staging/${name}`)
    }
    for (const id of await this.projectIds()) {
      const pointer = await this.pointer(id).catch(() => undefined)
      if (!pointer) continue
      for (const rev of await readdir(join(this.projectDir(id), 'revisions')).catch(() => [] as string[])) {
        if (/^\d+$/.test(rev) && Number(rev) > pointer.revision) {
          await rm(join(this.projectDir(id), 'revisions', rev), { recursive: true, force: true })
          removed.push(`projects/${id}/revisions/${rev}`)
        }
      }
    }
    return { removed }
  }

  private async projectIds(): Promise<string[]> {
    const names = await readdir(this.projectsDir).catch(() => [] as string[])
    return names.filter((n) => ID.test(n) && existsSync(join(this.projectsDir, n, 'current.json')))
  }

  private async pointer(id: string): Promise<Pointer> {
    if (!ID.test(id) || relativePathProblem(id)) throw new WorkspaceError(404, `No project ${id}`)
    let text: string
    try {
      text = await readFile(join(this.projectDir(id), 'current.json'), 'utf8')
    } catch {
      throw new WorkspaceError(404, `No project ${id}`)
    }
    const p = JSON.parse(text) as Pointer
    if (!Number.isInteger(p.revision) || p.revision < 1) throw new WorkspaceError(500, `Project ${id} has a damaged revision pointer`)
    return p
  }

  /** Serialize writes per project inside this process. */
  private async withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(id) ?? Promise.resolve()
    const run = previous.then(fn, fn)
    this.locks.set(id, run.catch(() => undefined))
    return run
  }

  async list(): Promise<ProjectSummary[]> {
    const out: ProjectSummary[] = []
    for (const id of await this.projectIds()) {
      try {
        const record = await this.read(id)
        const c = record.documents.campaign as Record<string, any>
        out.push({
          id,
          title: String(c.title ?? id),
          revision: record.revision,
          kind: String(c.kind ?? 'layered'),
          ...(c.template ? { template: c.template } : {}),
          canvas: { width: c.canvas?.width, height: c.canvas?.height },
          updatedAt: record.updatedAt,
        })
      } catch {
        // A damaged project is skipped in the list; opening it reports the error.
      }
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async read(id: string): Promise<ProjectRecord> {
    const pointer = await this.pointer(id)
    const dir = join(this.projectDir(id), 'revisions', String(pointer.revision))
    const docs: Record<string, unknown> = {}
    for (const member of MEMBERS) {
      try {
        docs[member] = JSON.parse(await readFile(join(dir, member), 'utf8'))
      } catch {
        throw new WorkspaceError(500, `Project ${id} revision ${pointer.revision} · ${member} is missing or damaged`)
      }
    }
    const documents = { campaign: docs['campaign.json'], scene: docs['scene.json'], cues: docs['cues.json'] }
    const warnings = (await this.missingAssets(id, documents)).map((m) => `campaign.json · ${m.id} · path refers to a missing file ${m.path}`)
    return { id, revision: pointer.revision, updatedAt: pointer.updatedAt, documents, warnings }
  }

  /** Unique id derived from `base`. */
  private async freeId(base: string): Promise<string> {
    const clean = base.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56) || 'campaign'
    const safe = relativePathProblem(clean) ? `campaign-${clean}` : clean
    const taken = new Set(await readdir(this.projectsDir).catch(() => [] as string[]))
    if (!taken.has(safe)) return safe
    for (let n = 2; n < 1000; n++) if (!taken.has(`${safe}-${n}`)) return `${safe}-${n}`
    throw new WorkspaceError(409, 'Too many projects share this name')
  }

  private async missingAssets(id: string, documents: SourceDocuments): Promise<{ id: string; path: string }[]> {
    const assets = ((documents.campaign as any)?.assets ?? []) as { id: string; path?: string }[]
    const missing: { id: string; path: string }[] = []
    for (const a of assets) {
      if (typeof a.path !== 'string') continue
      const file = await this.assetPath(id, a.path)
      if (!file) missing.push({ id: a.id, path: a.path })
    }
    return missing
  }

  /** Validate documents for project `id` at `revision`; the server owns id and revision. */
  private async prepare(id: string, revision: number, documents: SourceDocuments): Promise<SourceDocuments> {
    const size = JSON.stringify(documents).length
    if (size > MAX_DOCUMENT_BYTES) throw new WorkspaceError(413, `The project documents exceed ${MAX_DOCUMENT_BYTES} bytes`)
    if (typeof documents.campaign !== 'object' || documents.campaign === null) throw new WorkspaceError(422, 'campaign.json must be an object')
    const campaign = { ...(documents.campaign as Record<string, unknown>), id, revision }
    const prepared = { campaign, scene: documents.scene, cues: documents.cues }
    const result = loadProject(prepared)
    if (!result.ok) throw new WorkspaceError(422, 'The project failed validation', { issues: result.errors.map(formatIssue) })
    const missing = await this.missingAssets(id, prepared)
    if (missing.length)
      throw new WorkspaceError(422, 'The project refers to missing files', {
        issues: missing.map((m) => `campaign.json · ${m.id} · path refers to a missing file ${m.path}`),
      })
    return prepared
  }

  private async publish(id: string, revision: number, documents: SourceDocuments, expectedPrevious: number | null): Promise<Pointer> {
    const staged = join(this.stagingDir, `${id}-r${revision}-${randomBytes(4).toString('hex')}`)
    await mkdir(staged, { recursive: true })
    try {
      const values = [documents.campaign, documents.scene, documents.cues]
      for (let i = 0; i < MEMBERS.length; i++) await writeFile(join(staged, MEMBERS[i]!), `${JSON.stringify(values[i], null, 2)}\n`, { flush: true })
      // Re-read what was written and validate it before publishing.
      const check = loadProject({
        campaign: JSON.parse(await readFile(join(staged, 'campaign.json'), 'utf8')),
        scene: JSON.parse(await readFile(join(staged, 'scene.json'), 'utf8')),
        cues: JSON.parse(await readFile(join(staged, 'cues.json'), 'utf8')),
      })
      if (!check.ok) throw new WorkspaceError(500, 'The staged revision did not read back correctly')
      this.failpoint?.('after-stage')

      const revisions = join(this.projectDir(id), 'revisions')
      await mkdir(revisions, { recursive: true })
      const target = join(revisions, String(revision))
      if (existsSync(target)) await rm(target, { recursive: true, force: true }) // unpublished leftover
      await rename(staged, target)
      this.failpoint?.('after-revision')

      // Recheck the base revision at publish time, then swap the pointer atomically.
      if (expectedPrevious !== null) {
        const current = await this.pointer(id)
        if (current.revision !== expectedPrevious) {
          await rm(target, { recursive: true, force: true })
          throw new WorkspaceError(409, 'A newer revision was saved meanwhile', { currentRevision: current.revision })
        }
      }
      const pointer: Pointer = { revision, updatedAt: new Date().toISOString() }
      const tmp = join(this.projectDir(id), `current.json.${randomBytes(4).toString('hex')}.tmp`)
      await writeFile(tmp, `${JSON.stringify(pointer)}\n`, { flush: true })
      await rename(tmp, join(this.projectDir(id), 'current.json'))
      return pointer
    } finally {
      if (existsSync(staged)) await rm(staged, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  /** Create a new project from validated documents. `assetsFrom` copies referenced files from another project. */
  async create(
    documents: SourceDocuments | ((id: string) => SourceDocuments),
    opts: { preferredId?: string; title?: string; assetsFrom?: string; files?: { path: string; from: string; original?: { from: string; note: Record<string, unknown> } }[] } = {},
  ): Promise<ProjectRecord> {
    const first = typeof documents === 'function' ? documents('campaign') : documents
    const campaign = (first.campaign ?? {}) as Record<string, unknown>
    // Claim the id atomically: a non-recursive mkdir fails if another create won the race.
    let id = ''
    for (let attempt = 0; ; attempt++) {
      id = await this.freeId(opts.preferredId ?? String(campaign.id ?? 'campaign'))
      try {
        await mkdir(this.projectDir(id))
        break
      } catch (error) {
        if ((error as { code?: string }).code !== 'EEXIST' || attempt > 20) throw error
      }
    }
    return this.withLock(id, async () => {
      try {
        const base = typeof documents === 'function' ? documents(id) : documents
        if (opts.assetsFrom) await this.copyAssets(opts.assetsFrom, id, base)
        for (const file of opts.files ?? []) {
          const name = file.path.split('/').pop()!
          if (file.path !== `assets/${name}` || !ASSET_FILE.test(name)) throw new WorkspaceError(400, `Invalid asset path ${file.path}`)
          for (const folder of ['assets', 'originals']) await mkdir(join(this.projectDir(id), folder), { recursive: true })
          await copyFile(file.from, join(this.projectDir(id), 'assets', name))
          if (file.original) {
            const ext = file.original.from.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'bin'
            const stem = name.replace(/\.[a-z0-9]+$/, '')
            await copyFile(file.original.from, join(this.projectDir(id), 'originals', `${stem}.original.${ext}`))
            await writeFile(join(this.projectDir(id), 'originals', `${stem}.json`), `${JSON.stringify(file.original.note, null, 2)}\n`)
          }
        }
        const docs = { ...base, campaign: { ...(base.campaign as Record<string, unknown>), ...(opts.title ? { title: opts.title } : {}) } }
        const prepared = await this.prepare(id, 1, docs)
        await this.publish(id, 1, prepared, null)
      } catch (error) {
        await rm(this.projectDir(id), { recursive: true, force: true })
        throw error
      }
      return this.read(id)
    })
  }

  private async copyAssets(fromId: string, toId: string, documents: SourceDocuments): Promise<void> {
    const assets = ((documents.campaign as any)?.assets ?? []) as { path?: string }[]
    for (const a of assets) {
      if (typeof a.path !== 'string') continue
      const src = await this.assetPath(fromId, a.path)
      if (!src) throw new WorkspaceError(422, `campaign.json · path refers to a missing file ${a.path}`)
      const name = a.path.split('/').pop()!
      for (const folder of ['assets', 'originals']) await mkdir(join(this.projectDir(toId), folder), { recursive: true })
      await copyFile(src, join(this.projectDir(toId), 'assets', name))
      const original = join(this.projectDir(fromId), 'originals', name)
      if (existsSync(original)) {
        await copyFile(original, join(this.projectDir(toId), 'originals', name))
        const note = original.replace(/\.[a-z]+$/, '.json')
        if (existsSync(note)) await copyFile(note, join(this.projectDir(toId), 'originals', name.replace(/\.[a-z]+$/, '.json')))
      }
    }
  }

  async save(id: string, expectedRevision: number, documents: SourceDocuments): Promise<ProjectRecord> {
    if (!Number.isInteger(expectedRevision)) throw new WorkspaceError(400, 'expectedRevision must be an integer')
    return this.withLock(id, async () => {
      const current = await this.pointer(id)
      if (current.revision !== expectedRevision) {
        throw new WorkspaceError(409, `This project is at revision ${current.revision}; your edit was based on revision ${expectedRevision}`, {
          currentRevision: current.revision,
        })
      }
      const next = current.revision + 1
      const prepared = await this.prepare(id, next, documents)
      await this.publish(id, next, prepared, current.revision)
      return this.read(id)
    })
  }

  async duplicate(id: string, title?: string): Promise<ProjectRecord> {
    const source = await this.read(id)
    const c = source.documents.campaign as Record<string, unknown>
    return this.create(source.documents, { preferredId: `${id}-copy`, title: title ?? `${String(c.title)} (copy)`, assetsFrom: id })
  }

  /**
   * Validate and store an uploaded GLB (D38). The original is kept unchanged
   * beside the working copy, registered by SHA-256; the documents are not changed.
   */
  async importModel(id: string, bytes: Uint8Array, opts: { credit: string; originalName?: string }): Promise<{ asset: Record<string, unknown>; stats: ModelStats; warnings: string[] }> {
    await this.pointer(id)
    const report = inspectModel(bytes)
    if (!report.ok) throw new WorkspaceError(report.status, report.errors[0]!, { issues: report.errors })
    const credit = opts.credit.trim().slice(0, 500)
    if (!credit) throw new WorkspaceError(422, 'A credit or source note is required for an imported model.')
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const assetId = `model-${sha256.slice(0, 8)}-${randomBytes(2).toString('hex')}`
    const file = `${assetId}.glb`
    return this.withLock(id, async () => {
      const dir = this.projectDir(id)
      for (const folder of ['assets', 'originals']) await mkdir(join(dir, folder), { recursive: true })
      await writeFile(join(dir, 'originals', file), bytes, { flush: true })
      await writeFile(join(dir, 'assets', file), bytes, { flush: true })
      const note = {
        assetId,
        credit,
        originalName: (opts.originalName ?? '').replace(/[^\w .()-]+/g, '_').split(/[\\/]/).pop()!.slice(0, 120),
        mediaType: 'model/gltf-binary',
        bytes: bytes.length,
        sha256,
        stats: report.stats,
        warnings: report.warnings,
        importedAt: new Date().toISOString(),
      }
      await writeFile(join(dir, 'originals', `${assetId}.json`), `${JSON.stringify(note, null, 2)}\n`)
      const asset = { id: assetId, path: `assets/${file}`, mediaType: 'model/gltf-binary', credit, sha256, bytes: bytes.length, triangles: report.stats.triangles, bounds: report.stats.bounds }
      return { asset, stats: report.stats, warnings: report.warnings }
    })
  }

  /** Validate and store an uploaded image. The project documents are not changed. */
  async importAsset(id: string, bytes: Uint8Array, opts: { declaredType?: string | null; credit: string; originalName?: string }): Promise<{ asset: Record<string, unknown>; info: ImageInfo }> {
    await this.pointer(id)
    const check = inspectImage(bytes, opts.declaredType)
    if (!check.ok) throw new WorkspaceError(check.status, check.message)
    const credit = opts.credit.trim().slice(0, 500)
    if (!credit) throw new WorkspaceError(422, 'A credit or source note is required for imported artwork.')
    const assetId = `img-${randomBytes(4).toString('hex')}`
    const file = `${assetId}.${check.info.ext}`
    return this.withLock(id, async () => {
      const dir = this.projectDir(id)
      for (const folder of ['assets', 'originals']) await mkdir(join(dir, folder), { recursive: true })
      // Original kept unchanged; the working copy is separate so derivatives never touch it.
      await writeFile(join(dir, 'originals', file), bytes, { flush: true })
      await writeFile(join(dir, 'assets', file), bytes, { flush: true })
      const note = {
        assetId,
        credit,
        originalName: (opts.originalName ?? '').replace(/[^\w .()-]+/g, '_').slice(0, 120),
        mediaType: check.info.mediaType,
        width: check.info.width,
        height: check.info.height,
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        importedAt: new Date().toISOString(),
      }
      await writeFile(join(dir, 'originals', `${assetId}.json`), `${JSON.stringify(note, null, 2)}\n`)
      const asset = { id: assetId, path: `assets/${file}`, mediaType: check.info.mediaType, credit, width: check.info.width, height: check.info.height }
      return { asset, info: check.info }
    })
  }

  /** Absolute path of a project asset given its relative path, or undefined if missing or not contained. */
  async assetPath(id: string, relPath: string): Promise<string | undefined> {
    if (!ID.test(id) || relativePathProblem(relPath)) return undefined
    const parts = relPath.split('/')
    if (parts.length !== 2 || parts[0] !== 'assets' || !ASSET_FILE.test(parts[1]!)) return undefined
    try {
      const root = await realpath(this.projectDir(id))
      const real = await realpath(join(root, relPath))
      const rel = relative(root, real)
      if (rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) return undefined
      return (await stat(real)).isFile() ? real : undefined
    } catch {
      return undefined
    }
  }
}
