// Runs ONE browser walkthrough in its own process, with its own service and
// workspace, and prints the results as one line prefixed with RESULTS.
// Isolation per walkthrough avoids state that builds up in one long-lived
// process launching many browsers and child processes (see D31).
//   bun tests/e2e/run.ts <m1|m2|m3|m4|m5|m6|m7> '<json options>'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { runWalkthrough, type CheckResult } from './walkthrough.ts'
import { runM2 } from './m2.ts'
import { runM3 } from './m3.ts'
import { runM4 } from './m4.ts'
import { runM5 } from './m5.ts'
import { runM6 } from './m6.ts'
import { runM7 } from './m7.ts'

type Opts = { channel: 'msedge' | 'chrome'; port: number; proofDir: string; tmpDir: string; headed?: boolean }
const ROOT = resolve(import.meta.dir, '../..')
const [name, json] = process.argv.slice(2) as [string, string]
const opts = JSON.parse(json) as Opts
const base = `http://127.0.0.1:${opts.port}/`
const workspaceDir = join(opts.tmpDir, `${name} workspace`)
mkdirSync(workspaceDir, { recursive: true })
mkdirSync(opts.proofDir, { recursive: true })

const startService = () =>
  Bun.spawn([process.execPath, 'src/server/main.ts', '--static', 'dist', '--port', String(opts.port), '--parent-pid', String(process.pid), '--workspace', workspaceDir], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
  })
async function healthy() {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}api/health`)).ok) return
    } catch {
      // starting
    }
    await Bun.sleep(100)
  }
  throw new Error(`service on ${opts.port} did not start`)
}

let service: ReturnType<typeof startService> | null = null
let results: CheckResult[] = []
try {
  if (name === 'm4') {
    results = await runM4({ channel: opts.channel, proofDir: opts.proofDir, tmpDir: workspaceDir, port: opts.port, ...(opts.headed ? { headed: true } : {}) })
  } else {
    service = startService()
    await healthy()
    const common = { baseUrl: base, channel: opts.channel, proofDir: opts.proofDir, ...(opts.headed ? { headed: true } : {}) }
    if (name === 'm1') results = await runWalkthrough(common)
    else if (name === 'm2')
      results = await runM2({
        ...common,
        workspaceDir,
        restartService: async () => {
          service!.kill()
          await service!.exited
          service = startService()
          await healthy()
        },
      })
    else if (name === 'm3') results = await runM3({ ...common, workspaceDir, tmpDir: workspaceDir })
    else if (name === 'm5') results = await runM5(common)
    else if (name === 'm6') results = await runM6({ ...common, workspaceDir, tmpDir: opts.tmpDir, playerPort: opts.port + 40 })
    else if (name === 'm7') results = await runM7({ ...common, workspaceDir, tmpDir: opts.tmpDir, playerPort: opts.port + 41 })
    else throw new Error(`unknown walkthrough ${name}`)
  }
} catch (error) {
  results.push({ name: `${name} walkthrough ran`, ok: false, detail: (error as Error).message })
} finally {
  if (service && service.exitCode === null) {
    service.kill()
    await service.exited
  }
}
console.log(`RESULTS ${JSON.stringify(results)}`)
process.exit(0)
