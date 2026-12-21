// bun run build-ad <source-directory> [--lighting hybrid|cinematic|ambient] [--quality final|draft]
//                  [--edition standard|live] [--poster <frame>] [--workspace <dir>]
// --edition live also publishes a live edition (workspace/live/<id>) around the film (T16).
// Renders the saved source with the shared renderer, encodes a silent CFR H.264
// video, compiles the lighting track, and publishes an immutable package plus a
// separate approval proof in the workspace. Ctrl+C cancels and cleans up.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { LightingMode } from '../src/lighting/cues.ts'
import { closeCaptureBrowser } from '../src/build/capture.ts'
import { CancelledError, MediaError, type Quality } from '../src/build/ffmpeg.ts'
import { buildPackage } from '../src/build/pipeline.ts'
import { buildLiveEdition } from '../src/build/live.ts'
import { readSourceDirectory } from '../src/server/examples.ts'
import { ToolMissingError } from '../src/server/tools.ts'
import { ROOT } from './lib.ts'

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const target = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1]!.startsWith('--')))
const mode = (flag('--lighting') ?? 'hybrid') as LightingMode
const quality = (flag('--quality') ?? 'final') as Quality
const edition = flag('--edition') ?? 'standard'
if (!target || !['hybrid', 'cinematic', 'ambient'].includes(mode) || !['final', 'draft'].includes(quality) || !['standard', 'live'].includes(edition)) {
  console.error('Usage: bun run build-ad <source-directory> [--lighting hybrid|cinematic|ambient] [--quality final|draft] [--edition standard|live] [--poster <frame>] [--workspace <dir>]')
  process.exit(2)
}
const dir = resolve(process.cwd(), target)
const workspaceRoot = resolve(ROOT, flag('--workspace') ?? process.env.IMMERSIVE_WORKSPACE ?? 'workspace')

let documents, revision: number, assetRoot: string
if (existsSync(join(dir, 'current.json'))) {
  revision = (JSON.parse(readFileSync(join(dir, 'current.json'), 'utf8')) as { revision: number }).revision
  documents = await readSourceDirectory(join(dir, 'revisions', String(revision)))
  assetRoot = dir
} else {
  documents = await readSourceDirectory(dir)
  revision = Number((documents.campaign as { revision?: number }).revision ?? 1)
  assetRoot = dir
}
const sourceId = String((documents.campaign as { id?: string }).id ?? 'campaign')

const controller = new AbortController()
process.on('SIGINT', () => {
  console.log('\n[build-ad] Cancelling…')
  controller.abort()
})

console.log(`\nbuild-ad · ${target} · ${sourceId} r${revision} · ${mode} lighting · ${quality} · ${edition === 'live' ? 'film + live edition' : 'standard film'}\n`)
let lastLine = ''
try {
  const result = await (edition === 'live' ? buildLiveEdition : buildPackage)(
    { documents, assetRoot, sourceId, revision },
    {
      appRoot: ROOT,
      workspaceRoot,
      mode,
      quality,
      ...(flag('--poster') ? { posterFrame: Number(flag('--poster')) } : {}),
      signal: controller.signal,
      onProgress: (p) => {
        const line = `  ${String(Math.round(p.fraction * 100)).padStart(3)}% · ${p.phase.padEnd(12)} ${p.message}`
        if (process.stdout.isTTY) process.stdout.write(`\r${line.padEnd(lastLine.length)}`)
        else if (p.phase !== 'capture' || p.message.endsWith('0 of 360') || p.fraction === 1) console.log(line)
        lastLine = line
      },
    },
  )
  if (process.stdout.isTTY) process.stdout.write('\n')
  console.log(`\n  ✓ package   ${result.packageDir}`)
  console.log(`  ✓ proof     ${join(result.proofDir, 'approval-sheet.png')}`)
  console.log(`  ✓ video     ${result.videoReused ? 'reused from cache (no visual input changed)' : 'captured and encoded'} · key ${result.videoKey}`)
  for (const f of result.manifest.files) console.log(`  · ${f.path.padEnd(12)} ${String(f.bytes).padStart(10)} bytes  sha256 ${f.sha256.slice(0, 16)}…`)
  if (result.live) {
    console.log(`  ✓ live      ${result.live.dir}`)
    console.log(`  · ${result.live.files} files · ${(result.live.bytes / 1e6).toFixed(2)} MB · variants ${result.live.variants.join(', ')} · fallback ${result.packageId}`)
    for (const [k, v] of Object.entries(result.live.trackSources)) console.log(`  · light ${k.padEnd(10)} ${v}`)
  }
  for (const w of result.warnings) console.log(`  ! ${w}`)
  console.log(`\nDone in ${result.seconds.toFixed(1)} s. Inspect it: bun run inspect-ad "${result.live?.dir ?? result.packageDir}"\n`)
} catch (error) {
  if (process.stdout.isTTY) process.stdout.write('\n')
  if (error instanceof CancelledError) console.error('\n  ✗ Cancelled. Nothing was published; earlier packages are untouched.\n')
  else if (error instanceof ToolMissingError) console.error(`\n  ✗ ${error.message}\n`)
  else if (error instanceof MediaError) console.error(`\n  ✗ ${error.message}${error.detail ? `\n${error.detail.split('\n').slice(-8).map((l) => `    ${l}`).join('\n')}` : ''}\n`)
  else console.error(`\n  ✗ ${(error as Error).stack ?? error}\n`)
  process.exitCode = 1
} finally {
  await closeCaptureBrowser()
}
