// bun run inspect-ad <package-directory | live-edition-directory>
// Verifies a playback package: exact file set, manifest contract, sizes and
// SHA-256 digests, lighting length, and the decoded video and poster (ffprobe).
// A live edition (live-manifest.json) is checked with the live reader, which
// also verifies its fallback as an ordinary v1 package.
// Exit 0 = valid. Integrity checks detect damage; they do not prove authorship.
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { verifyPackage } from '../src/build/verify.ts'
import { verifyLivePackage } from '../src/build/verify-live.ts'
import { resolveTool } from '../src/server/tools.ts'

const target = process.argv[2]
if (!target) {
  console.error('Usage: bun run inspect-ad <package-directory | live-edition-directory>')
  process.exit(2)
}
const dir = resolve(process.cwd(), target)
const ffprobe = await resolveTool('ffprobe')
const probe = 'error' in ffprobe ? {} : { ffprobe: ffprobe.path }
console.log(`\ninspect-ad · ${target}\n`)
let ok: boolean
if (existsSync(join(dir, 'live-manifest.json'))) {
  const report = await verifyLivePackage(dir, probe)
  const m = report.manifest
  if (m) {
    console.log(`  LIVE EDITION · ${m.title} · ${m.sourceId} r${m.sourceRevision}`)
    console.log(`  ${m.canvas.width}×${m.canvas.height} · ${m.timebase.fps} fps · ${m.timebase.frameCount} frames · variants ${m.variants.map((v) => v.key).join(', ')} (default ${m.defaultVariant}) · light ${m.lighting.mode}`)
    console.log(`  needs ${m.requiredFeatures.join(', ')} · budget p95 ${m.budgets.renderMsP95} ms · fallback ${m.fallback.packageId}`)
    console.log(`  built ${m.builtAt} · ${m.builderVersion}\n`)
  }
  for (const c of report.checks) console.log(`  ✓ ${c}`)
  for (const e of report.errors) console.log(`  ✗ ${e}`)
  ok = report.ok
  console.log(ok ? '\nValid live edition. Old players need the fallback folder (or the separate standard package), never this outer folder.\n' : '\nInvalid live edition: do not install it.\n')
} else {
  const report = await verifyPackage(dir, probe)
  const m = report.manifest
  if (m) {
    console.log(`  ${m.title} · ${m.sourceId} r${m.sourceRevision} (${m.sourceKind})`)
    console.log(`  ${m.video.width}×${m.video.height} · ${m.video.fps} fps · ${m.video.frameCount} frames · ${m.video.loop ? 'loop' : 'once'} · lighting ${m.lighting.mode} ${m.lighting.edges.join('/')} · poster frame ${m.poster.frame}`)
    console.log(`  built ${m.builtAt} · ${m.builderVersion}\n`)
  }
  for (const c of report.checks) console.log(`  ✓ ${c}`)
  for (const e of report.errors) console.log(`  ✗ ${e}`)
  ok = report.ok
  console.log(ok ? '\nValid package.\n' : '\nInvalid package: do not install it.\n')
}
if ('error' in ffprobe) console.log(`  ! video and poster not decoded: ${ffprobe.error}`)
process.exit(ok ? 0 : 1)
