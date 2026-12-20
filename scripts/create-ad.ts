// bun run create-ad <brief.json> [--canvas 1920x1080] [--title "…"] [--workspace <dir>]
// Validates a brief, instantiates its template and saves the result as a new
// project (revision 1) in the local workspace. The brief and the reference
// examples are only read. Open the result in the Studio with ?project=<id>.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { instantiateBrief } from '../src/core/template.ts'
import { DEFAULT_PORT, LOOPBACK_HOST } from '../src/server/config.ts'
import { Workspace, WorkspaceError } from '../src/server/workspace.ts'
import { ROOT } from './lib.ts'

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const briefPath = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1]!.startsWith('--')))
if (!briefPath) {
  console.error('Usage: bun run create-ad <brief.json> [--canvas 1920x1080] [--title "…"] [--workspace <dir>]')
  process.exit(2)
}

let brief: Record<string, unknown>
try {
  brief = JSON.parse(readFileSync(resolve(process.cwd(), briefPath), 'utf8'))
} catch (error) {
  console.error(`✗ ${briefPath} could not be read as JSON: ${(error as Error).message}`)
  process.exit(1)
}
const canvas = flag('--canvas')
if (canvas) {
  const m = canvas.match(/^(\d+)x(\d+)$/)
  if (!m) {
    console.error('✗ --canvas must look like 1920x1080')
    process.exit(2)
  }
  brief = { ...brief, canvas: { width: Number(m[1]), height: Number(m[2]) } }
}
const result = instantiateBrief(brief)
if (!result.ok) {
  console.error(`\ncreate-ad · ${briefPath}\n`)
  for (const e of result.errors) console.error(`  ✗ ${e}`)
  console.error('\nNothing was created.\n')
  process.exit(1)
}
const workspace = new Workspace(resolve(ROOT, flag('--workspace') ?? process.env.IMMERSIVE_WORKSPACE ?? 'workspace'))
await workspace.init()
try {
  const title = flag('--title')
  const record = await workspace.create(result.documents, { preferredId: result.brief.id + (canvas ? `-${canvas}` : ''), ...(title ? { title } : {}) })
  const c = record.documents.campaign as { title: string; canvas: { width: number; height: number } }
  console.log(`\ncreate-ad · ${briefPath}\n`)
  console.log(`  ✓ ${c.title} → project ${record.id}, revision ${record.revision} (${c.canvas.width} × ${c.canvas.height})`)
  console.log(`  ✓ saved in ${workspace.root}`)
  console.log(`\nOpen it: bun run demo, then http://${LOOPBACK_HOST}:${DEFAULT_PORT}/?project=${record.id}\n`)
} catch (error) {
  console.error(`✗ ${error instanceof WorkspaceError ? `${error.message}${error.details.issues ? `: ${error.details.issues.join('; ')}` : ''}` : (error as Error).message}`)
  process.exit(1)
}
