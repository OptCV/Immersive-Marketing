// The capture page bundle and the renderer version. The bundle is rebuilt only
// when renderer-affecting sources change; their hash is the renderer version,
// which is part of the video cache key and the package provenance.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { MediaError } from './ffmpeg.ts'

const RENDER_INPUTS = ['src/core', 'src/lighting', 'src/render', 'src/capture', 'src/studio/capture.html', 'vite.config.ts', 'package.json', 'bun.lock']

function files(path: string): string[] {
  if (!existsSync(path)) return []
  if (statSync(path).isFile()) return [path]
  return readdirSync(path)
    .sort()
    .flatMap((name) => files(join(path, name)))
}

export function rendererVersion(root: string): string {
  const hash = createHash('sha256')
  for (const input of RENDER_INPUTS) {
    for (const file of files(resolve(root, input))) {
      hash.update(relative(root, file).replaceAll('\\', '/'))
      hash.update('\0')
      hash.update(readFileSync(file).toString('utf8').replaceAll('\r\n', '\n'))
      hash.update('\0')
    }
  }
  return hash.digest('hex').slice(0, 16)
}

/** Ensure .cache/capture-bundle holds a build of the current renderer. Returns its directory. */
export async function ensureCaptureBundle(root: string): Promise<{ dir: string; rendererVersion: string; rebuilt: boolean }> {
  const dir = resolve(root, '.cache', 'capture-bundle')
  const version = rendererVersion(root)
  const stamp = join(dir, 'renderer-version.txt')
  if (existsSync(join(dir, 'capture.html')) && existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === version) {
    return { dir, rendererVersion: version, rebuilt: false }
  }
  const vite = resolve(root, 'node_modules/vite/bin/vite.js')
  const proc = Bun.spawn([process.execPath, vite, 'build', '--outDir', dir, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, stdout: 'pipe', stderr: 'pipe' })
  const err = await new Response(proc.stderr).text()
  if ((await proc.exited) !== 0) throw new MediaError('Building the capture page failed', err.slice(-2000))
  await Bun.write(stamp, `${version}\n`)
  return { dir, rendererVersion: version, rebuilt: true }
}
