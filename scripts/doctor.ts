// bun run doctor — report the local toolchain and what each missing piece affects.
// Exits 1 only when a requirement for M1 is missing.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { formatIssue, loadProject } from '../src/core/validate.ts'
import { DEFAULT_PORT, DEV_UI_PORT, LOOPBACK_HOST } from '../src/server/config.ts'
import { probeOptionalTools } from '../src/server/tools.ts'
import { ROOT, findBrowser } from './lib.ts'
import { Workspace } from '../src/server/workspace.ts'

type Line = { level: 'ok' | 'warn' | 'fail' | 'info'; label: string; detail: string }
const lines: Line[] = []
const add = (level: Line['level'], label: string, detail: string) => lines.push({ level, label, detail })

// Runtime
const [major, minor] = Bun.version.split('.').map(Number) as [number, number]
add(major > 1 || (major === 1 && minor >= 1) ? 'ok' : 'fail', 'Bun', `${Bun.version} (needs ≥ 1.1)`)
add('info', 'Platform', `${process.platform} ${process.arch}`)

// Dependencies
const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> }
const missing = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((name) => !existsSync(resolve(ROOT, 'node_modules', name, 'package.json')))
add(missing.length === 0 ? 'ok' : 'fail', 'Dependencies', missing.length ? `missing ${missing.join(', ')} — run: bun install` : 'installed')
add(existsSync(resolve(ROOT, 'bun.lock')) ? 'ok' : 'warn', 'Lockfile', existsSync(resolve(ROOT, 'bun.lock')) ? 'bun.lock' : 'missing — run: bun install')

// Reference campaign
try {
  const read = (f: string) => JSON.parse(readFileSync(resolve(ROOT, 'examples/aurel', f), 'utf8'))
  const result = loadProject({ campaign: read('campaign.json'), scene: read('scene.json'), cues: read('cues.json') })
  add(result.ok ? 'ok' : 'fail', 'Reference AUREL', result.ok ? `valid · ${result.warnings.length} warnings` : result.errors.map(formatIssue).join('; '))
} catch (error) {
  add('fail', 'Reference AUREL', (error as Error).message)
}

// Workspace (local campaigns; outside examples/ and git)
const workspaceDir = resolve(ROOT, process.env.IMMERSIVE_WORKSPACE ?? 'workspace')
try {
  const ws = new Workspace(workspaceDir)
  await ws.init()
  const projects = await ws.list()
  add('ok', 'Workspace', `${workspaceDir} · ${projects.length} project(s)`)
} catch (error) {
  add('fail', 'Workspace', `${workspaceDir} is not writable: ${(error as Error).message}`)
}

// Ports
for (const [port, use] of [
  [DEFAULT_PORT, 'local service / demo'],
  [DEV_UI_PORT, 'Vite dev UI'],
] as const) {
  try {
    const res = await fetch(`http://${LOOPBACK_HOST}:${port}/api/health`, { signal: AbortSignal.timeout(800) })
    const body = (await res.json().catch(() => ({}))) as { service?: string }
    add(body.service === 'immersive-studio' ? 'info' : 'warn', `Port ${port}`, body.service === 'immersive-studio' ? `in use by a running Immersive Studio (${use})` : `in use by another program; ${use} cannot start`)
  } catch {
    add('ok', `Port ${port}`, `free (${use})`)
  }
}

// Optional tools
const browser = findBrowser()
add(browser ? 'ok' : 'warn', 'Browser for tests', browser ? `${browser.channel} found` : 'no Edge/Chrome — bun run test:e2e will be skipped')
for (const tool of await probeOptionalTools()) {
  add(tool.available ? (tool.note ? 'warn' : 'ok') : 'warn', tool.name, tool.available ? `${tool.version ?? 'found'}${tool.note ? ` — ${tool.note}` : ''}` : `not found — needed for ${tool.neededBy}; preview works without it`)
}
add('info', 'Light output', 'simulation only; no device profile or network destination is configured')

const icon = { ok: '✓', warn: '!', fail: '✗', info: '·' }
console.log('\nImmersive Studio · doctor\n')
for (const l of lines) console.log(`  ${icon[l.level]} ${l.label.padEnd(18)} ${l.detail}`)
const failed = lines.some((l) => l.level === 'fail')
console.log(failed ? '\nSome M1 requirements are missing. Fix the ✗ lines above.\n' : '\nReady: bun run demo  (or bun run dev)\n')
process.exit(failed ? 1 : 0)
