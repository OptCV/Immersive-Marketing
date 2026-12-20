// Player installation store (display computer). Layout under the player root:
//
//   packages/<package-id>/   installed copies (manifest.json, video.mp4, lighting.rgb, poster.webp)
//   active.json              { active, history[], updatedAt } — replaced atomically
//   profiles/<id>.json       local installation profiles (never part of a package)
//   device.json              selected profile, kept apart from the package pointer so a
//                            damaged pointer can never change the brightness cap in use
//   output.json              operator-configured physical destination (DDP); never in a package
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

  async verify(id: string): Promise<PackageReport> {
    if (!ID.test(id)) return { ok: false, errors: [`invalid package id ${id}`], checks: [] }
    return verifyPackage(this.dir(id), this.ffprobe ? { ffprobe: this.ffprobe, countFrames: false } : {})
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

  /** Copy a package directory into the store after verifying it (source and copy). */
  async install(sourceDir: string): Promise<string> {
    const report = await verifyPackage(sourceDir, this.ffprobe ? { ffprobe: this.ffprobe, countFrames: true } : {})
    if (!report.ok || !report.manifest) throw new PlayerError(422, 'The package failed verification and was not installed', report.errors)
    const id = report.manifest.packageId
    if (existsSync(this.dir(id))) {
      const existing = await this.verify(id)
      if (existing.ok) return id // already installed (packages are immutable)
      await rm(this.dir(id), { recursive: true, force: true })
    }
    const staged = join(this.root, 'staging', `${id}-${randomBytes(3).toString('hex')}`)
    try {
      await cp(sourceDir, staged, { recursive: true })
      const copy = await verifyPackage(staged)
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
    const history = [this.pointer.active, ...this.pointer.history].filter((h): h is string => !!h && h !== id).slice(0, 10)
    await this.writePointer({ ...this.pointer, active: id, history })
    return report.manifest
  }

  async list(): Promise<{ packageId: string; title: string; sourceRevision: number; mode: string; builtAt: string; active: boolean }[]> {
    const out = []
    for (const name of (await readdir(join(this.root, 'packages')).catch(() => [] as string[])).filter((n) => ID.test(n))) {
      try {
        const check = checkManifest(JSON.parse(await readFile(join(this.dir(name), 'manifest.json'), 'utf8')))
        if (!check.ok) continue
        const m = check.manifest
        out.push({ packageId: m.packageId, title: m.title, sourceRevision: m.sourceRevision, mode: m.lighting.mode, builtAt: m.builtAt, active: m.packageId === this.pointer.active })
      } catch {
        // Unreadable folders are not offered.
      }
    }
    return out.sort((a, b) => b.builtAt.localeCompare(a.builtAt))
  }

  async manifest(id: string): Promise<Manifest | null> {
    try {
      const check = checkManifest(JSON.parse(await readFile(join(this.dir(id), 'manifest.json'), 'utf8')))
      return check.ok ? check.manifest : null
    } catch {
      return null
    }
  }

  filePath(id: string, file: string): string | null {
    if (!ID.test(id) || !['video.mp4', 'lighting.rgb', 'poster.webp', 'manifest.json'].includes(file)) return null
    return join(this.dir(id), file)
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
