// bun run test:e2e — build, start the production service on a test port,
// run the M1 browser walkthrough in the installed Edge/Chrome, then stop and
// restart the service once to prove a clean restart. Proofs: proofs/m1/.
//   bun run test:e2e [-- --no-build] [-- --headed]
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolve } from 'node:path'
import { runWalkthrough } from '../tests/e2e/walkthrough.ts'
import { runM2 } from '../tests/e2e/m2.ts'
import { runM3 } from '../tests/e2e/m3.ts'
import { BUN, ROOT, VITE, findBrowser, run, waitForHealth } from './lib.ts'

const args = process.argv.slice(2)
const port = Number(process.env.IMMERSIVE_E2E_PORT ?? 4399)
const base = `http://127.0.0.1:${port}/`
const proofDir = resolve(ROOT, 'proofs/m1')
const proofDirM2 = resolve(ROOT, 'proofs/m2')
const proofDirM3 = resolve(ROOT, 'proofs/m3')
const proofDirM4 = resolve(ROOT, 'proofs/m4')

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
mkdirSync(proofDirM2, { recursive: true })
mkdirSync(proofDirM3, { recursive: true })
mkdirSync(proofDirM4, { recursive: true })
// Throwaway workspace (path with spaces) so tests never touch the user's projects.
const workspaceDir = mkdtempSync(join(tmpdir(), 'immersive e2e workspace '))

const start = () =>
  Bun.spawn([BUN, 'src/server/main.ts', '--static', 'dist', '--port', String(port), '--parent-pid', String(process.pid), '--workspace', workspaceDir], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
  })

let service = start()
let failed = 0
try {
  await waitForHealth(`${base}api/health`)
  console.log(`[e2e] ${browser.channel} · ${base}`)
  console.log('\n── M1 walkthrough')
  const results = await runWalkthrough({ baseUrl: base, channel: browser.channel, proofDir, headed: args.includes('--headed') })
  console.log('\n── M2 walkthrough')
  const restartService = async () => {
    service.kill()
    await service.exited
    service = start()
    await waitForHealth(`${base}api/health`)
  }
  results.push(...(await runM2({ baseUrl: base, channel: browser.channel, proofDir: proofDirM2, workspaceDir, restartService, headed: args.includes('--headed') })))
  if (args.includes('--skip-media')) console.log('\n── M3 walkthrough SKIPPED (--skip-media)')
  else {
    console.log('\n── M3 walkthrough')
    results.push(...(await runM3({ baseUrl: base, channel: browser.channel, proofDir: proofDirM3, workspaceDir, tmpDir: workspaceDir, headed: args.includes('--headed') })))
    console.log('\n── M4 walkthrough (play-ad)')
    // Separate process: fresh browser and child-process state for the player walkthrough.
    const m4 = Bun.spawn([BUN, 'tests/e2e/run-m4.ts', JSON.stringify({ channel: browser.channel, proofDir: proofDirM4, tmpDir: workspaceDir, port: port + 1, headed: args.includes('--headed') })], { cwd: ROOT, stdout: 'pipe', stderr: 'inherit' })
    let m4out = ''
    const dec = new TextDecoder()
    for await (const chunk of m4.stdout as ReadableStream<Uint8Array>) {
      const text = dec.decode(chunk, { stream: true })
      m4out += text
      process.stdout.write(text.split('\n').filter((l) => !l.startsWith('RESULTS ')).join('\n'))
    }
    await m4.exited
    const line = m4out.split('\n').find((l) => l.startsWith('RESULTS '))
    results.push(...(line ? (JSON.parse(line.slice(8)) as typeof results) : [{ name: 'M4 walkthrough reported results', ok: false, detail: `exit ${m4.exitCode}` }]))
  }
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
  console.log(`\n[e2e] ${results.length + 1 - failed} passed, ${failed} failed. Screenshots: proofs/m1/ … proofs/m4/`)
} finally {
  if (service.exitCode === null) service.kill()
  await service.exited
  rmSync(workspaceDir, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
