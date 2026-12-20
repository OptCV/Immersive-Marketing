// bun run inspect-ad <package-directory>
// Verifies a playback package: exact file set, manifest contract, sizes and
// SHA-256 digests, lighting length, and the decoded video and poster (ffprobe).
// Exit 0 = valid. Integrity checks detect damage; they do not prove authorship.
import { resolve } from 'node:path'
import { verifyPackage } from '../src/build/verify.ts'
import { resolveTool } from '../src/server/tools.ts'

const target = process.argv[2]
if (!target) {
  console.error('Usage: bun run inspect-ad <package-directory>')
  process.exit(2)
}
const ffprobe = await resolveTool('ffprobe')
const report = await verifyPackage(resolve(process.cwd(), target), 'error' in ffprobe ? {} : { ffprobe: ffprobe.path })
console.log(`\ninspect-ad · ${target}\n`)
const m = report.manifest
if (m) {
  console.log(`  ${m.title} · ${m.sourceId} r${m.sourceRevision} (${m.sourceKind})`)
  console.log(`  ${m.video.width}×${m.video.height} · ${m.video.fps} fps · ${m.video.frameCount} frames · ${m.video.loop ? 'loop' : 'once'} · lighting ${m.lighting.mode} ${m.lighting.edges.join('/')} · poster frame ${m.poster.frame}`)
  console.log(`  built ${m.builtAt} · ${m.builderVersion}\n`)
}
for (const c of report.checks) console.log(`  ✓ ${c}`)
if ('error' in ffprobe) console.log(`  ! video and poster not decoded: ${ffprobe.error}`)
for (const e of report.errors) console.log(`  ✗ ${e}`)
console.log(report.ok ? '\nValid package.\n' : '\nInvalid package: do not install it.\n')
process.exit(report.ok ? 0 : 1)
