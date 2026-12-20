// External tool discovery (FFmpeg, ffprobe). Resolution order:
//   1. IMMERSIVE_FFMPEG / IMMERSIVE_FFPROBE (explicit operator override)
//   2. the current process PATH
//   3. on Windows, the saved user and machine PATH from the registry, so a tool
//      installed after this terminal opened still works (with a note).
// Reports never send absolute paths to the browser; only local CLIs print them.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export type ToolName = 'ffmpeg' | 'ffprobe'
export type ToolReport = { name: string; available: boolean; version?: string; neededBy: string; note?: string }
export type ResolvedTool = { name: ToolName; path: string; version: string; source: 'env' | 'path' | 'saved-path' }

const NEEDED_BY: Record<ToolName, string> = { ffmpeg: 'M3 rendering (T06)', ffprobe: 'M3 inspection (T06)' }
const ENV: Record<ToolName, string> = { ffmpeg: 'IMMERSIVE_FFMPEG', ffprobe: 'IMMERSIVE_FFPROBE' }

let savedPathDirs: Promise<string[]> | null = null

/** Directories on the persisted Windows PATH (user + machine), with %VARS% expanded. */
function windowsSavedPath(): Promise<string[]> {
  if (process.platform !== 'win32') return Promise.resolve([])
  savedPathDirs ??= (async () => {
    const dirs: string[] = []
    for (const key of ['HKCU\\Environment', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment']) {
      try {
        const proc = Bun.spawn(['reg', 'query', key, '/v', 'Path'], { stdout: 'pipe', stderr: 'ignore' })
        const text = await new Response(proc.stdout).text()
        await proc.exited
        const value = text.match(/Path\s+REG_(?:EXPAND_)?SZ\s+(.*)/i)?.[1] ?? ''
        for (const raw of value.split(';')) {
          const dir = raw.trim().replace(/%([^%]+)%/g, (_, v: string) => process.env[v] ?? `%${v}%`)
          if (dir) dirs.push(dir)
        }
      } catch {
        // Registry unavailable: nothing to add.
      }
    }
    return dirs
  })()
  return savedPathDirs
}

async function versionOf(path: string): Promise<string | undefined> {
  try {
    const proc = Bun.spawn([path, '-version'], { stdout: 'pipe', stderr: 'ignore' })
    const text = await new Response(proc.stdout).text()
    if ((await proc.exited) !== 0) return undefined
    return text.split(/\r?\n/)[0]?.match(/version\s+(\S+)/)?.[1] ?? 'unknown'
  } catch {
    return undefined
  }
}

const cache = new Map<ToolName, Promise<ResolvedTool | { error: string }>>()

export function resolveTool(name: ToolName, refresh = false): Promise<ResolvedTool | { error: string }> {
  if (refresh) cache.delete(name)
  let hit = cache.get(name)
  if (!hit) {
    hit = (async () => {
      const override = process.env[ENV[name]]
      if (override) {
        const version = existsSync(override) ? await versionOf(override) : undefined
        return version ? { name, path: override, version, source: 'env' as const } : { error: `${ENV[name]} points to ${override}, which is not a working ${name}.` }
      }
      const onPath = Bun.which(name)
      if (onPath) {
        const version = await versionOf(onPath)
        if (version) return { name, path: onPath, version, source: 'path' as const }
      }
      for (const dir of await windowsSavedPath()) {
        const candidate = join(dir, `${name}.exe`)
        if (existsSync(candidate)) {
          const version = await versionOf(candidate)
          if (version) return { name, path: candidate, version, source: 'saved-path' as const }
        }
      }
      return { error: `${name} was not found. Install FFmpeg (it includes ffprobe), open a new terminal, and run "bun run doctor". You can also set ${ENV[name]} to the full path of ${name}.` }
    })()
    cache.set(name, hit)
  }
  return hit
}

export async function probeTool(name: ToolName): Promise<ToolReport> {
  const r = await resolveTool(name)
  if ('error' in r) return { name, available: false, neededBy: NEEDED_BY[name] }
  return {
    name,
    available: true,
    version: r.version,
    neededBy: NEEDED_BY[name],
    ...(r.source === 'saved-path' ? { note: 'found on the saved PATH; open a new terminal so other tools see it too' } : {}),
  }
}

export async function probeOptionalTools(): Promise<ToolReport[]> {
  return Promise.all([probeTool('ffmpeg'), probeTool('ffprobe')])
}

/** Absolute paths for local trusted processes (build CLI, service jobs). Throws a readable error. */
export async function requireTool(name: ToolName): Promise<ResolvedTool> {
  const r = await resolveTool(name)
  if ('error' in r) throw new ToolMissingError(r.error)
  return r
}

export class ToolMissingError extends Error {}
