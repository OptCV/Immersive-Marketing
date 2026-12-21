// Player installation store (display computer). Layout under the player root:
//
//   packages/<package-id>/   installed copies: a v1 package (manifest.json, video.mp4, lighting.rgb,
//                            poster.webp) or a live edition (live-manifest.json, runtime/, fallback/)
//   active.json              { active, history[], updatedAt } — replaced atomically
//   profiles/<id>.json       local installation profiles (never part of a package)
//   device.json              selected profile, kept apart from the package pointer so a
//                            damaged pointer can never change the brightness cap in use
//   output.json              operator-configured physical destination (DDP); never in a package
//   live-health.json         unfinished live starts per edition (restart-loop guard, D42)
//   staging/                 in-progress installs (ours; cleaned at start)
//
// No campaign sources, FFmpeg or internet are needed. Every candidate is
// verified (file set, manifest, sizes, SHA-256) before it can become active;
// a failed candidate never replaces the last valid selection.
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { checkManifest, type Manifest } from '../core/package.ts'
import { loadProfile, type InstallationProfile } from '../core/profile.ts'
import { verifyPackage, type PackageReport } from '../build/verify.ts'
import { verifyLivePackage } from '../build/verify-live.ts'
import { LIVE_MANIFEST, type LiveManifest } from '../core/live.ts'
import { checkDestination, type Destination } from '../devices/ddp.ts'

const ID = /^[a-z0-9][a-z0-9-]{0,127}$/

export class PlayerError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 422,
    message: string,
    readonly issues: string[] = [],
  ) {
    super(message)
  }
}

type Pointer = { active: string | null; history: string[]; profile: string | null; updatedAt: string }

export type Recovery = { active: string | null; notes: string[] }

export type Edition = 'standard' | 'live'
/** v1 report; for a live edition `manifest` is its fallback's v1 manifest and `live` the envelope. */
export type StoreReport = PackageReport & { edition: Edition; live?: LiveManifest }

/** Unfinished live starts before the player opens the film directly (an operator retry clears it). */
export const LIVE_START_LIMIT = 3
export type LiveHealth = { attempts: number; lastReason: string | null; updatedAt: string }

export class PlayerStore {
  private pointer: Pointer = { active: null, history: [], profile: null, updatedAt: '' }
  private ffprobe: string | undefined

  constructor(
    readonly root: string,
    opts: { ffprobe?: string } = {},
  ) {
    this.ffprobe = opts.ffprobe
  }

  private dir(id: string) {
    return join(this.root, 'packages', id)
  }

  editionOf(id: string): Edition {
    return ID.test(id) && existsSync(join(this.dir(id), LIVE_MANIFEST)) ? 'live' : 'standard'
  }

  private liveCache = new Map<string, LiveManifest>()

  async verify(id: string): Promise<StoreReport> {
    if (!ID.test(id)) return { ok: false, errors: [`invalid package id ${id}`], checks: [], edition: 'standard' }
    return verifyDir(this.dir(id), this.ffprobe ? { ffprobe: this.ffprobe, countFrames: false } : {}, this.liveCache)
  }

  /** Prepare folders, clean our staging, and recover the last valid active package. */
  async init(): Promise<Recovery> {
    for (const d of ['packages', 'profiles', 'staging']) await mkdir(join(this.root, d), { recursive: true })
    for (const name of await readdir(join(this.root, 'staging'))) await rm(join(this.root, 'staging', name), { recursive: true, force: true })
    const notes: string[] = []
    try {
      this.selectedProfile = (JSON.parse(await readFile(join(this.root, 'device.json'), 'utf8')) as { profile?: string }).profile ?? null
    } catch {
      this.selectedProfile = null
    }
    try {
      this.pointer = { ...this.pointer, ...(JSON.parse(await readFile(join(this.root, 'active.json'), 'utf8')) as Pointer) }
    } catch {
      if (existsSync(join(this.root, 'active.json'))) notes.push('active.json was damaged; starting without an active package')
    }
    const candidates = [this.pointer.active, ...this.pointer.history].filter((x): x is string => !!x)
    let chosen: string | null = null
    for (const id of [...new Set(candidates)]) {
      const report = await this.verify(id)
      if (report.ok) {
        chosen = id
        break
      }
      notes.push(`${id} failed verification at start: ${report.errors[0] ?? 'unknown error'}`)
    }
    if (chosen !== this.pointer.active) {
      if (chosen) notes.push(`Recovered to the last valid package ${chosen}`)
      await this.writePointer({ ...this.pointer, active: chosen, history: this.pointer.history.filter((h) => h !== chosen) })
    }
    return { active: chosen, notes }
  }

  private async writePointer(p: Pointer): Promise<void> {
    const next = { ...p, updatedAt: new Date().toISOString() }
    const tmp = join(this.root, `active.json.${randomBytes(4).toString('hex')}.tmp`)
    await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, { flush: true })
    await rename(tmp, join(this.root, 'active.json'))
    this.pointer = next
  }

  get active(): string | null {
    return this.pointer.active
  }

  /** Copy a package directory (v1 or live edition) into the store after verifying it (source and copy). */
  async install(sourceDir: string): Promise<string> {
    const report = await verifyDir(sourceDir, this.ffprobe ? { ffprobe: this.ffprobe, countFrames: true } : {})
    if (!report.ok || !report.manifest) throw new PlayerError(422, `The ${report.edition === 'live' ? 'live edition' : 'package'} failed verification and was not installed`, report.errors)
    const id = report.live?.packageId ?? report.manifest.packageId
    if (existsSync(this.dir(id))) {
      const existing = await this.verify(id)
      if (existing.ok) return id // already installed (packages are immutable)
      await rm(this.dir(id), { recursive: true, force: true })
    }
    const staged = join(this.root, 'staging', `${id}-${randomBytes(3).toString('hex')}`)
    try {
      await cp(sourceDir, staged, { recursive: true })
      const copy = await verifyDir(staged, {})
      if (!copy.ok) throw new PlayerError(422, 'The copied package failed verification', copy.errors)
      await rename(staged, this.dir(id))
    } finally {
      await rm(staged, { recursive: true, force: true }).catch(() => undefined)
    }
    return id
  }

  /** Verify, then switch the active pointer atomically. A failure keeps the current selection. */
  async activate(id: string): Promise<Manifest> {
    const report = await this.verify(id)
    if (!report.ok || !report.manifest) throw new PlayerError(422, `Package ${id} failed verification; the current package stays active`, report.errors)
    if (report.edition === 'live') await this.setLiveHealth(id, null)
    const history = [this.pointer.active, ...this.pointer.history].filter((h): h is string => !!h && h !== id).slice(0, 10)
    await this.writePointer({ ...this.pointer, active: id, history })
    return report.manifest
  }

  async list(): Promise<{ packageId: string; title: string; sourceRevision: number; mode: string; builtAt: string; active: boolean; edition: Edition }[]> {
    const out = []
    for (const name of (await readdir(join(this.root, 'packages')).catch(() => [] as string[])).filter((n) => ID.test(n))) {
      try {
        if (this.editionOf(name) === 'live') {
          const lm = await this.liveManifest(name)
          if (lm) out.push({ packageId: lm.packageId, title: lm.title, sourceRevision: lm.sourceRevision, mode: `live · ${lm.lighting.mode}`, builtAt: lm.builtAt, active: lm.packageId === this.pointer.active, edition: 'live' as const })
          continue
        }
        const check = checkManifest(JSON.parse(await readFile(join(this.dir(name), 'manifest.json'), 'utf8')))
        if (!check.ok) continue
        const m = check.manifest
        out.push({ packageId: m.packageId, title: m.title, sourceRevision: m.sourceRevision, mode: m.lighting.mode, builtAt: m.builtAt, active: m.packageId === this.pointer.active, edition: 'standard' as const })
      } catch {
        // Unreadable folders are not offered.
      }
    }
    return out.sort((a, b) => b.builtAt.localeCompare(a.builtAt))
  }

  /** The v1 manifest that plays: the package's own, or a live edition's fallback. */
  async manifest(id: string): Promise<Manifest | null> {
    try {
      const base = this.editionOf(id) === 'live' ? join(this.dir(id), 'fallback') : this.dir(id)
      const check = checkManifest(JSON.parse(await readFile(join(base, 'manifest.json'), 'utf8')))
      return check.ok ? check.manifest : null
    } catch {
      return null
    }
  }

  /** A live edition's envelope (verified at install, activation or start; cached per id). */
  async liveManifest(id: string): Promise<LiveManifest | null> {
    if (this.editionOf(id) !== 'live') return null
    const cached = this.liveCache.get(id)
    if (cached) return cached
    const report = await this.verify(id)
    return report.ok && report.live ? report.live : null
  }

  /** Film files. For a live edition these are its fallback's members. */
  filePath(id: string, file: string): string | null {
    if (!ID.test(id) || !['video.mp4', 'lighting.rgb', 'poster.webp', 'manifest.json'].includes(file)) return null
    return this.editionOf(id) === 'live' ? join(this.dir(id), 'fallback', file) : join(this.dir(id), file)
  }

  /** A runtime member of a verified live edition; only paths its manifest lists. */
  async runtimePath(id: string, rel: string): Promise<string | null> {
    const m = await this.liveManifest(id)
    const f = m?.files.find((x) => x.path === rel && x.path.startsWith('runtime/'))
    return f ? join(this.dir(id), ...f.path.split('/')) : null
  }

  // ---------------------------------------------------------------- live start health (restart-loop guard)

  async liveHealth(id: string): Promise<LiveHealth> {
    try {
      const all = JSON.parse(await readFile(join(this.root, 'live-health.json'), 'utf8')) as Record<string, LiveHealth>
      const h = all[id]
      if (h && Number.isInteger(h.attempts) && h.attempts >= 0) return h
    } catch {
      // none yet, or damaged: start clean
    }
    return { attempts: 0, lastReason: null, updatedAt: '' }
  }

  /** Record a live start attempt (+1), a failure reason, or a healthy run / operator retry (null clears). */
  async setLiveHealth(id: string, change: { attempt?: true; reason?: string } | null): Promise<LiveHealth> {
    let all: Record<string, LiveHealth> = {}
    try {
      all = JSON.parse(await readFile(join(this.root, 'live-health.json'), 'utf8')) as Record<string, LiveHealth>
    } catch {
      all = {}
    }
    const prev = all[id] ?? { attempts: 0, lastReason: null, updatedAt: '' }
    const next: LiveHealth = change === null ? { attempts: 0, lastReason: null, updatedAt: new Date().toISOString() } : { attempts: prev.attempts + (change.attempt ? 1 : 0), lastReason: change.reason ?? prev.lastReason, updatedAt: new Date().toISOString() }
    all = Object.fromEntries(Object.entries({ ...all, [id]: next }).filter(([k]) => ID.test(k)).slice(-20))
    const tmp = join(this.root, `live-health.json.${randomBytes(4).toString('hex')}.tmp`)
    await writeFile(tmp, `${JSON.stringify(all, null, 2)}\n`, { flush: true })
    await rename(tmp, join(this.root, 'live-health.json'))
    return next
  }

  // ---------------------------------------------------------------- profiles

  async installProfile(raw: unknown): Promise<InstallationProfile> {
    const r = loadProfile(raw)
    if (!r.ok) throw new PlayerError(422, 'The installation profile is invalid', r.errors)
    await writeFile(join(this.root, 'profiles', `${r.profile.id}.json`), `${JSON.stringify(r.profile, null, 2)}\n`)
    return r.profile
  }

  async profiles(): Promise<InstallationProfile[]> {
    const out: InstallationProfile[] = []
    for (const name of (await readdir(join(this.root, 'profiles')).catch(() => [] as string[])).filter((n) => n.endsWith('.json')).sort()) {
      try {
        const r = loadProfile(JSON.parse(await readFile(join(this.root, 'profiles', name), 'utf8')))
        if (r.ok) out.push(r.profile)
      } catch {
        // Skip unreadable profiles.
      }
    }
    return out
  }

  private selectedProfile: string | null = null

  get profileId(): string | null {
    return this.selectedProfile
  }

  async selectProfile(id: string): Promise<InstallationProfile> {
    const p = (await this.profiles()).find((x) => x.id === id)
    if (!p) throw new PlayerError(404, `No installation profile ${id}`)
    const tmp = join(this.root, `device.json.${randomBytes(4).toString('hex')}.tmp`)
    await writeFile(tmp, `${JSON.stringify({ profile: id, updatedAt: new Date().toISOString() }, null, 2)}\n`, { flush: true })
    await rename(tmp, join(this.root, 'device.json'))
    this.selectedProfile = id
    return p
  }

  // ---------------------------------------------------------------- physical output destination

  async output(): Promise<Destination | null> {
    try {
      const r = checkDestination(JSON.parse(await readFile(join(this.root, 'output.json'), 'utf8')))
      return r.ok ? r.destination : null
    } catch {
      return null
    }
  }

  async setOutput(raw: unknown): Promise<Destination> {
    const r = checkDestination(raw)
    if (!r.ok) throw new PlayerError(422, `Invalid destination: ${r.error}`)
    const tmp = join(this.root, `output.json.${randomBytes(4).toString('hex')}.tmp`)
    await writeFile(tmp, `${JSON.stringify({ ...r.destination, updatedAt: new Date().toISOString() }, null, 2)}\n`, { flush: true })
    await rename(tmp, join(this.root, 'output.json'))
    return r.destination
  }
}

/** Verify a v1 package or a live edition, by what the folder contains. */
async function verifyDir(dir: string, opts: { ffprobe?: string; countFrames?: boolean }, cache?: Map<string, LiveManifest>): Promise<StoreReport> {
  if (existsSync(join(dir, LIVE_MANIFEST))) {
    const r = await verifyLivePackage(dir, opts)
    let manifest: Manifest | undefined
    if (r.ok) {
      try {
        const check = checkManifest(JSON.parse(await readFile(join(dir, 'fallback', 'manifest.json'), 'utf8')))
        if (check.ok) manifest = check.manifest
      } catch {
        // reported below
      }
    }
    if (r.ok && r.manifest) cache?.set(r.manifest.packageId, r.manifest)
    return { ok: r.ok && !!manifest, errors: r.errors, checks: r.checks, edition: 'live', ...(manifest ? { manifest } : {}), ...(r.manifest ? { live: r.manifest } : {}) }
  }
  return { ...(await verifyPackage(dir, opts)), edition: 'standard' }
}
