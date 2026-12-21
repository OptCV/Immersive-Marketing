// Verify a live edition directory before it can be installed or activated (T16).
// Exact file set (nothing unexpected, nothing missing, no links), envelope and
// version, member paths, sizes and SHA-256 digests, GLB intake policy, runtime
// documents through the Studio's own validator, per-variant tracks, and an
// independently valid v1 fallback that matches the envelope. The v1 reader is
// untouched: it still refuses this outer directory.
import { lstat, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { checkLiveManifest, checkLiveRuntime, LIVE_LIMITS, LIVE_MANIFEST, LIVE_ROOT_ENTRIES, type LiveManifest } from '../core/live.ts'
import type { ValidatedProject } from '../core/validate.ts'
import { checkManifest } from '../core/package.ts'
import { inspectModel } from '../server/models.ts'
import { sha256File, verifyPackage } from './verify.ts'

export type LiveReport = { ok: boolean; errors: string[]; checks: string[]; manifest?: LiveManifest; project?: ValidatedProject }

/** Every regular file below `dir`, as forward-slash relative paths. Links and other special entries are reported. */
async function walk(dir: string, rel = '', out: { files: string[]; odd: string[] } = { files: [], odd: [] }) {
  for (const name of await readdir(join(dir, rel))) {
    const path = rel ? `${rel}/${name}` : name
    const info = await lstat(join(dir, path))
    if (info.isSymbolicLink()) out.odd.push(`${path} (link)`)
    else if (info.isDirectory()) await walk(dir, path, out)
    else if (info.isFile()) out.files.push(path)
    else out.odd.push(path)
    if (out.files.length > LIVE_LIMITS.files * 2) break
  }
  return out
}

async function readJson(path: string, limit: number): Promise<unknown> {
  const info = await lstat(path)
  if (info.size > limit) throw new Error(`is larger than ${limit} bytes`)
  return JSON.parse(await readFile(path, 'utf8'))
}

export async function verifyLivePackage(dir: string, opts: { ffprobe?: string; countFrames?: boolean } = {}): Promise<LiveReport> {
  const errors: string[] = []
  const checks: string[] = []
  let root: string[]
  try {
    root = (await readdir(dir)).sort()
  } catch {
    return { ok: false, errors: [`${dir} is not a readable directory`], checks }
  }
  const extraRoot = root.filter((n) => !(LIVE_ROOT_ENTRIES as readonly string[]).includes(n))
  if (extraRoot.length) errors.push(`unexpected entries in the live edition: ${extraRoot.join(', ')}`)
  if (!root.includes(LIVE_MANIFEST)) return { ok: false, errors: [...errors, `missing ${LIVE_MANIFEST} (not a live edition)`], checks }

  let raw: unknown
  try {
    raw = await readJson(join(dir, LIVE_MANIFEST), LIVE_LIMITS.manifestBytes)
  } catch (error) {
    return { ok: false, errors: [...errors, `${LIVE_MANIFEST} could not be read: ${(error as Error).message}`], checks }
  }
  const check = checkLiveManifest(raw)
  if (!check.ok) return { ok: false, errors: [...errors, ...check.errors], checks }
  const m = check.manifest
  checks.push(`envelope ${m.format} ${m.version} · ${m.packageId} · features ${m.requiredFeatures.join(', ')}`)

  // ---- exact file set
  const found = await walk(dir)
  for (const o of found.odd) errors.push(`unsupported entry ${o}`)
  const onDisk = new Set(found.files.filter((f) => f !== LIVE_MANIFEST))
  const declared = new Map(m.files.map((f) => [f.path, f]))
  const unexpected = [...onDisk].filter((f) => !declared.has(f))
  const missing = [...declared.keys()].filter((f) => !onDisk.has(f))
  if (unexpected.length) errors.push(`unexpected files: ${unexpected.join(', ')}`)
  if (missing.length) errors.push(`missing files: ${missing.join(', ')}`)

  // ---- sizes and digests
  let hashed = 0
  for (const f of m.files) {
    if (!onDisk.has(f.path)) continue
    const full = join(dir, ...f.path.split('/'))
    const size = (await lstat(full)).size
    if (size !== f.bytes) {
      errors.push(`${f.path} has ${size} bytes; the manifest declares ${f.bytes}`)
      continue
    }
    if ((await sha256File(full)) !== f.sha256) errors.push(`${f.path} does not match its SHA-256 digest (damaged or modified)`)
    else hashed++
  }
  if (hashed === m.files.length) checks.push(`${hashed} members · sizes and sha256 ok`)
  if (errors.length) return { ok: false, errors, checks, manifest: m }

  // ---- models: the same intake policy as the Studio importer (no external references, bounded)
  for (const f of m.files.filter((x) => x.type === 'model')) {
    const r = inspectModel(new Uint8Array(await readFile(join(dir, ...f.path.split('/')))))
    if (!r.ok) errors.push(`${f.path} is not an approved model: ${r.errors[0] ?? 'refused'}`)
    else {
      if (r.stats.triangles > m.budgets.triangles) errors.push(`${f.path} has ${r.stats.triangles} triangles, above the budget of ${m.budgets.triangles}`)
      if (r.stats.textureMemory > m.budgets.textureBytes) errors.push(`${f.path} needs ${r.stats.textureMemory} bytes of texture memory, above the budget`)
      checks.push(`${f.path} · glb ${r.stats.triangles} triangles · self-contained`)
    }
  }

  // ---- runtime documents through the shared validator
  let project: ValidatedProject | undefined
  try {
    const [scene, behaviors, accent] = await Promise.all([m.runtime.scene, m.runtime.behaviors, m.runtime.accent].map((p) => readJson(join(dir, ...p.split('/')), LIVE_LIMITS.documentBytes)))
    const runtime = checkLiveRuntime(m, scene, behaviors, accent)
    if (!runtime.ok) errors.push(...runtime.errors)
    else {
      project = runtime.project
      checks.push(`runtime scene valid · ${project.elements.length} elements · variants ${m.variants.map((v) => v.key).join(', ')} (default ${m.defaultVariant})`)
    }
  } catch (error) {
    errors.push(`runtime documents could not be read: ${(error as Error).message}`)
  }

  // ---- fallback: an independently valid v1 package describing the same film
  const fb = await verifyPackage(join(dir, m.fallback.path), opts)
  if (!fb.ok || !fb.manifest) errors.push(...fb.errors.map((e) => `fallback · ${e}`))
  else {
    const v = fb.manifest
    const problems: string[] = []
    if (v.packageId !== m.fallback.packageId) problems.push(`package id ${v.packageId}`)
    if (v.sourceId !== m.sourceId || v.sourceRevision !== m.sourceRevision) problems.push(`source ${v.sourceId} r${v.sourceRevision}`)
    if (v.video.width !== m.canvas.width || v.video.height !== m.canvas.height) problems.push('size')
    if (v.video.fps !== m.timebase.fps || v.video.frameCount !== m.timebase.frameCount || v.video.loop !== m.timebase.loop) problems.push('timebase')
    if (v.lighting.mode !== m.lighting.mode || v.lighting.edges.join() !== m.lighting.edges.join()) problems.push('lighting layout or mode')
    const fbTrack = m.files.find((f) => f.path === 'fallback/lighting.rgb')
    const defTrack = m.files.find((f) => f.path === m.lighting.tracks[m.defaultVariant])
    if (!fbTrack || !defTrack || fbTrack.sha256 !== defTrack.sha256) problems.push(`the ${m.defaultVariant} base track is not the fallback's approved track`)
    if (problems.length) errors.push(`fallback does not match the live edition: ${problems.join(', ')}`)
    else checks.push(`fallback ${v.packageId} · valid v1 on its own · same revision, timebase and default light`)
  }
  // The outer folder must never pass as a v1 package (old players refuse it).
  try {
    const outer = checkManifest(JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')))
    if (outer.ok) errors.push('the outer folder must not contain a v1 manifest.json')
  } catch {
    // expected: no manifest.json at the root
  }
  return { ok: errors.length === 0, errors, checks, manifest: m, ...(project ? { project } : {}) }
}
