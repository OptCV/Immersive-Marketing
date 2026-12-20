// Verify a playback package directory: exact file set, manifest contract,
// byte lengths, SHA-256 digests, lighting length and (with ffprobe) the video
// stream and poster. Integrity checks detect damage; they do not prove who made it.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { checkManifest, PACKAGE_FILES, PACKAGE_MEMBERS, type Manifest } from '../core/package.ts'
import { probeVideo } from './ffmpeg.ts'

export type PackageReport = { ok: boolean; errors: string[]; manifest?: Manifest; checks: string[] }

export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

export async function verifyPackage(dir: string, opts: { ffprobe?: string; countFrames?: boolean } = {}): Promise<PackageReport> {
  const errors: string[] = []
  const checks: string[] = []
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return { ok: false, errors: [`${dir} is not a readable directory`], checks }
  }
  const extra = names.filter((n) => !(PACKAGE_FILES as readonly string[]).includes(n))
  const missing = PACKAGE_FILES.filter((n) => !names.includes(n))
  if (extra.length) errors.push(`unexpected files: ${extra.join(', ')}`)
  if (missing.length) errors.push(`missing files: ${missing.join(', ')}`)
  if (!names.includes('manifest.json')) return { ok: false, errors, checks }

  let raw: unknown
  try {
    raw = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
  } catch {
    return { ok: false, errors: [...errors, 'manifest.json is not valid JSON'], checks }
  }
  const check = checkManifest(raw)
  if (!check.ok) return { ok: false, errors: [...errors, ...check.errors], checks }
  const m = check.manifest
  checks.push(`manifest ${m.format} ${m.version} · ${m.packageId}`)

  for (const member of PACKAGE_MEMBERS) {
    if (!names.includes(member)) continue
    const declared = m.files.find((f) => f.path === member)!
    const path = join(dir, member)
    const size = (await stat(path)).size
    if (size !== declared.bytes) {
      errors.push(`${member} has ${size} bytes; the manifest declares ${declared.bytes}`)
      continue
    }
    const digest = await sha256File(path)
    if (digest !== declared.sha256) errors.push(`${member} does not match its SHA-256 digest (damaged or modified)`)
    else checks.push(`${member} · ${size} bytes · sha256 ok`)
  }

  if (opts.ffprobe && names.includes('video.mp4')) {
    try {
      const p = await probeVideo(opts.ffprobe, join(dir, 'video.mp4'), { countFrames: opts.countFrames ?? true })
      const v = m.video
      const problems: string[] = []
      if (p.codec !== 'h264') problems.push(`codec ${p.codec}`)
      if (p.width !== v.width || p.height !== v.height) problems.push(`size ${p.width}×${p.height}`)
      if (Math.abs(p.fps - v.fps) > 1e-6 || Math.abs(p.avgFps - v.fps) > 1e-6) problems.push(`frame rate ${p.fps}/${p.avgFps}`)
      if (p.pixelFormat !== 'yuv420p') problems.push(`pixel format ${p.pixelFormat}`)
      if (Math.abs(p.startTime) > 1e-6) problems.push(`first timestamp ${p.startTime}`)
      if (p.audioStreams !== 0) problems.push(`${p.audioStreams} audio stream(s)`)
      if (p.frames !== null && p.frames !== v.frameCount) problems.push(`${p.frames} decoded frames`)
      if (p.color.matrix !== 'bt709' || p.color.range !== 'tv') problems.push(`color ${p.color.matrix}/${p.color.range}`)
      if (problems.length) errors.push(`video.mp4 does not match the manifest: ${problems.join(', ')}`)
      else checks.push(`video.mp4 · h264 ${p.width}×${p.height} · ${p.fps} fps · ${p.frames ?? '?'} frames · starts at 0 · silent · bt709 limited`)
    } catch (error) {
      errors.push(`video.mp4 could not be decoded: ${(error as Error).message}`)
    }
    try {
      const poster = await probeVideo(opts.ffprobe, join(dir, 'poster.webp'))
      if (poster.codec !== 'webp' || poster.width !== m.video.width || poster.height !== m.video.height) errors.push(`poster.webp is ${poster.codec} ${poster.width}×${poster.height}`)
      else checks.push(`poster.webp · webp ${poster.width}×${poster.height} · frame ${m.poster.frame}`)
    } catch (error) {
      errors.push(`poster.webp could not be decoded: ${(error as Error).message}`)
    }
  }
  return { ok: errors.length === 0, errors, manifest: m, checks }
}
