// bun run test:e2e — build, start the production service on a test port,
// run the M1 browser walkthrough in the installed Edge/Chrome, then stop and
// restart the service once to prove a clean restart. Proofs: proofs/m1/.
//   bun run test:e2e [-- --no-build] [-- --headed]
import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { runWalkthrough } from '../tests/e2e/walkthrough.ts'
import { BUN, ROOT, VITE, findBrowser, run, waitForHealth } from './lib.ts'

const args = process.argv.slice(2)
const port = Number(process.env.IMMERSIVE_E2E_PORT ?? 4399)
const base = `http://127.0.0.1:${port}/`
const proofDir = resolve(ROOT, 'proofs/m1')

const browser = findBrowser()
if (!browser) {
  console.error('[e2e] SKIPPED: no installed Microsoft Edge or Google Chrome was found. Browser checks remain unverified.')
  process.exit(2)
}
if (!args.includes('--no-build') || !existsSync(resolve(ROOT, 'dist/index.html'))) {
  const code = await run([BUN, VITE, 'build', '--logLevel', 'warn'])
  if (code !== 0) process.exit(code)
}
mkdirSync(proofDir, { recursive: true })

const start = () =>
  Bun.spawn([BUN, 'src/server/main.ts', '--static', 'dist', '--port', String(port), '--parent-pid', String(process.pid)], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
  })

let service = start()
let failed = 0
try {
  await waitForHealth(`${base}api/health`)
  console.log(`[e2e] ${browser.channel} · ${base}`)
  const results = await runWalkthrough({ baseUrl: base, channel: browser.channel, proofDir, headed: args.includes('--headed') })
  failed = results.filter((r) => !r.ok).length

  // Stop and restart cleanly on the same port.
  service.kill()
  await service.exited
  let down = false
  try {
    await fetch(`${base}api/health`)
  } catch {
    down = true
  }
  service = start()
  await waitForHealth(`${base}api/health`)
  const restartOk = down
  console.log(`${restartOk ? '  ✓' : '  ✗'} service stops (port released) and restarts cleanly on ${port}`)
  if (!restartOk) failed++
  console.log(`\n[e2e] ${results.length + 1 - failed} passed, ${failed} failed. Screenshots: proofs/m1/`)
} finally {
  if (service.exitCode === null) service.kill()
  await service.exited
}
process.exit(failed ? 1 : 0)
