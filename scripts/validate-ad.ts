// bun run validate-ad <source-directory>
// Validates an editable source: either a plain directory with campaign.json,
// scene.json and cues.json (e.g. ./examples/aurel) or a workspace project
// directory (current revision). Checks structure, cross-file semantics and that
// every file asset exists inside the project. Exit 0 = valid, 1 = invalid.
import { existsSync, readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { formatIssue, loadProject } from '../src/core/validate.ts'
import { ROLES } from '../src/core/schema.ts'
import { readSourceDirectory, SourceReadError } from '../src/server/examples.ts'
import { Workspace } from '../src/server/workspace.ts'

const target = process.argv[2]
if (!target) {
  console.error('Usage: bun run validate-ad <source-directory>')
  process.exit(2)
}
const dir = resolve(process.cwd(), target)
if (!existsSync(dir)) {
  console.error(`✗ ${target} does not exist`)
  process.exit(1)
}

let docs: { campaign: unknown; scene: unknown; cues: unknown }
let assetRoot = dir
let label = target
try {
  if (existsSync(join(dir, 'current.json'))) {
    const pointer = JSON.parse(readFileSync(join(dir, 'current.json'), 'utf8')) as { revision: number }
    docs = await readSourceDirectory(join(dir, 'revisions', String(pointer.revision)))
    label = `${target} (workspace project, revision ${pointer.revision})`
  } else {
    docs = await readSourceDirectory(dir)
  }
} catch (error) {
  console.error(`✗ ${error instanceof SourceReadError ? error.message : (error as Error).message}`)
  process.exit(1)
}

const result = loadProject(docs)
const missing: string[] = []
for (const a of ((docs.campaign as any)?.assets ?? []) as { id: string; path?: string }[]) {
  if (typeof a.path !== 'string') continue
  const ws = new Workspace(resolve(assetRoot, '..', '..'))
  const id = assetRoot.split(/[\\/]/).pop()!
  const found = existsSync(join(assetRoot, 'current.json')) ? await ws.assetPath(id, a.path) : existsSync(join(assetRoot, a.path)) ? a.path : undefined
  if (!found) missing.push(`campaign.json · ${a.id} · path refers to a missing file ${a.path}`)
}

console.log(`\nvalidate-ad · ${label}\n`)
if (!result.ok || missing.length) {
  for (const issue of result.ok ? [] : result.errors) console.log(`  ✗ ${formatIssue(issue)}`)
  for (const m of missing) console.log(`  ✗ ${m}`)
  for (const w of result.warnings) console.log(`  ! ${formatIssue(w)}`)
  console.log(`\nInvalid: ${(result.ok ? 0 : result.errors.length) + missing.length} error(s).\n`)
  process.exit(1)
}
const p = result.project
const roles = ROLES.map((r) => `${r} ${r === 'environmentalLighting' ? p.lighting.cues.length : p.elements.filter((e) => e.role === r).length}`)
console.log(`  ✓ ${p.campaign.title} · ${p.campaign.id} · revision ${p.campaign.revision}`)
console.log(`  ✓ ${p.campaign.canvas.width} × ${p.campaign.canvas.height} · ${p.campaign.fps} fps · ${p.campaign.frameCount} frames${p.campaign.template ? ` · template ${p.campaign.template.id} v${p.campaign.template.version}` : ''}`)
console.log(`  ✓ roles: ${roles.join(', ')}`)
console.log(`  ✓ markers: ${Object.entries(p.markers).map(([k, v]) => `${k}=${v}`).join(', ') || 'none'} · lighting ${p.lighting.mode}, ${p.lighting.layout.join('/')} zones`)
for (const w of result.warnings) console.log(`  ! ${formatIssue(w)}`)
console.log(`\nValid${result.warnings.length ? ` with ${result.warnings.length} warning(s)` : ''}.\n`)
