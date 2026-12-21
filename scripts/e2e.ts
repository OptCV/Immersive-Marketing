// bun run test:e2e — browser walkthroughs for M1–M7 in the installed Edge/Chrome.
// Each walkthrough runs in its own process with its own service and throwaway
// workspace (tests/e2e/run.ts), then the service is stopped and restarted once to
// prove a clean restart. Screenshots: proofs/m1/ … proofs/m7/.
//   bun run test:e2e [-- --no-build] [-- --headed] [-- --skip-media]
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { CheckResult } from '../tests/e2e/walkthrough.ts'
import { BUN, ROOT, VITE, findBrowser, run, waitForHealth } from './lib.ts'

const args = process.argv.slice(2)
const port = Number(process.env.IMMERSIVE_E2E_PORT ?? 4399)
const browser = findBrowser()
if (!browser) {
  console.error('[e2e] SKIPPED: no installed Microsoft Edge or Google Chrome was found. Browser checks remain unverified.')
  process.exit(2)
}
if (!args.includes('--no-build') || !existsSync(resolve(ROOT, 'dist/index.html'))) {
  const code = await run([BUN, VITE, 'build', '--logLevel', 'warn'])
  if (code !== 0) process.exit(code)
}
// Throwaway folder (path with spaces) so tests never touch the user's projects.
const tmp = mkdtempSync(join(tmpdir(), 'immersive e2e '))

const plan: [string, string][] = [
  ['m1', 'M1 walkthrough'],
  ['m2', 'M2 walkthrough'],
  ['m5', 'M5 walkthrough (simulated viewer)'],
  ...(args.includes('--skip-media') ? [] : ([['m3', 'M3 walkthrough'], ['m4', 'M4 walkthrough (play-ad, DDP loopback)'], ['m6', 'M6 walkthrough (viewer simulation, 3D products, export)'], ['m7', 'M7 walkthrough (live edition, live player, device accents)']] as [string, string][])),
]
if (args.includes('--skip-media')) console.log('[e2e] M3, M4, M6 and M7 SKIPPED (--skip-media)')
console.log(`[e2e] ${browser.channel} · one process per walkthrough`)

const results: CheckResult[] = []
let failed = 0
try {
  for (const [i, [name, title]] of plan.entries()) {
    console.log(`\n── ${title}`)
    const opts = { channel: browser.channel, port: port + 1 + i, proofDir: resolve(ROOT, 'proofs', name), tmpDir: tmp, ...(args.includes('--headed') ? { headed: true } : {}) }
    const child = Bun.spawn([BUN, 'tests/e2e/run.ts', name, JSON.stringify(opts)], { cwd: ROOT, stdout: 'pipe', stderr: 'inherit' })
    let out = ''
    const dec = new TextDecoder()
    for await (const chunk of child.stdout as ReadableStream<Uint8Array>) {
      const text = dec.decode(chunk, { stream: true })
      out += text
      process.stdout.write(text.split('\n').filter((l) => !l.startsWith('RESULTS ')).join('\n'))
    }
    await child.exited
    const line = out.split('\n').find((l) => l.startsWith('RESULTS '))
    results.push(...(line ? (JSON.parse(line.slice(8)) as CheckResult[]) : [{ name: `${title} reported results`, ok: false, detail: `exit ${child.exitCode}` }]))
  }
  failed = results.filter((r) => !r.ok).length

  // Stop and restart cleanly on the same port.
  const base = `http://127.0.0.1:${port}/`
  const start = () => Bun.spawn([BUN, 'src/server/main.ts', '--static', 'dist', '--port', String(port), '--parent-pid', String(process.pid), '--workspace', join(tmp, 'restart')], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] })
  let service = start()
  await waitForHealth(`${base}api/health`)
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
  service.kill()
  await service.exited
  console.log(`\n${down ? '  ✓' : '  ✗'} service stops (port released) and restarts cleanly on ${port}`)
  if (!down) failed++
  console.log(`\n[e2e] ${results.length + 1 - failed} passed, ${failed} failed. Screenshots: proofs/m1/ … proofs/m7/`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
