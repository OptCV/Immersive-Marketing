// M4 browser walkthrough: the real `play-ad` process on a package moved to a
// folder with no campaign sources (T08), plus device simulation (T09).
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium, type Page } from 'playwright-core'
import { closeCaptureBrowser } from '../../src/build/capture.ts'
import { buildInWorker as buildPackage } from '../../src/build/run-worker.ts'
import { readSourceDirectory } from '../../src/server/examples.ts'
import type { CheckResult } from './walkthrough.ts'
import { loopbackReceiver } from '../ddp-receiver.ts'
import { writeFileSync } from 'node:fs'

export type M4Options = { channel: 'msedge' | 'chrome'; proofDir: string; tmpDir: string; port: number; headed?: boolean }

const ROOT = resolve(import.meta.dir, '../..')

export async function runM4(opts: M4Options): Promise<CheckResult[]> {
  const results: CheckResult[] = []
  const check = (name: string, ok: boolean, detail?: string) => {
    results.push({ name, ok, ...(detail ? { detail } : {}) })
    console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`)
  }
  // A package built elsewhere, then moved to a folder that holds nothing else.
  const studio = join(opts.tmpDir, 'm4 studio')
  const documents = await readSourceDirectory(join(ROOT, 'tests/fixtures/mini'))
  let built: Awaited<ReturnType<typeof buildPackage>>
  let lastPhase = ''
  try {
    built = await buildPackage({ documents, assetRoot: join(ROOT, 'tests/fixtures/mini'), sourceId: 'mini-aurel', revision: 1 }, { appRoot: ROOT, workspaceRoot: studio, mode: 'hybrid', quality: 'draft', signal: AbortSignal.timeout(120_000), onProgress: (p) => { if (p.phase !== lastPhase) console.log(`    build · ${p.phase} · ${p.message}`); lastPhase = p.phase } })
  } catch (error) {
    check('M4 test package built', false, `${(error as Error).message} (last phase: ${lastPhase}) ${(error as { detail?: string }).detail ?? ''}`)
    return results
  } finally {
    await closeCaptureBrowser()
  }
  const transfer = join(opts.tmpDir, 'm4 usb')
  mkdirSync(transfer, { recursive: true })
  cpSync(built.packageDir, join(transfer, built.packageId), { recursive: true })
  rmSync(studio, { recursive: true, force: true })
  const playerRoot = join(opts.tmpDir, 'm4 display player')
  const base = `http://127.0.0.1:${opts.port}/`

  const startPlayer = async (pkg?: string, extra: string[] = []) => {
    const proc = Bun.spawn([process.execPath, 'scripts/play-ad.ts', ...(pkg ? [pkg] : []), ...extra, '--simulate', '--no-build', '--port', String(opts.port), '--player-root', playerRoot, '--parent-pid', String(process.pid)], { cwd: ROOT, stdout: 'ignore', stderr: 'pipe' })
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(`${base}api/health`)).ok) return proc
      } catch {
        // starting
      }
      await Bun.sleep(100)
    }
    throw new Error(`play-ad did not start: ${await new Response(proc.stderr).text()}`)
  }
  let player = await startPlayer(join(transfer, built.packageId))
  const stopPlayer = async () => {
    player.kill()
    await player.exited
  }

  const browser = await chromium.launch({ channel: opts.channel, headless: !opts.headed })
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  const foreign: string[] = []
  context.on('request', (r) => {
    if (!r.url().startsWith(`http://127.0.0.1:${opts.port}`) && !r.url().startsWith('ws://127.0.0.1') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) foreign.push(r.url())
  })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const shot = (p: Page, name: string) => p.screenshot({ path: `${opts.proofDir}/${name}.png` })
  const frame = (p: Page = page) => p.evaluate(() => Number((document.querySelector('#video') as HTMLVideoElement).dataset.frame ?? -1))
  const sim = (p: Page = page) =>
    p.evaluate(async () => {
      const s = (await (await fetch('/api/player/simulator', { cache: 'no-store' })).json()) as { status: any; last: { leds: string; meta: { frame: number; seq: number } } | null }
      const bytes = s.last ? Uint8Array.from(atob(s.last.leds), (c) => c.charCodeAt(0)) : new Uint8Array()
      return { status: s.status, frame: s.last?.meta.frame ?? -1, length: bytes.length, led0: [...bytes.subarray(0, 3)], max: bytes.length ? Math.max(...bytes) : 0, sum: bytes.reduce((a, b) => a + b, 0), brightest: bytes.length ? [...Array(bytes.length / 3).keys()].reduce((best, i) => (bytes[i * 3]! > bytes[best * 3]! ? i : best), 0) : -1 }
    })
  const chips = (p: Page = page) => p.locator('.chip').allTextContents()
  const seekTo = async (f: number) => {
    await page.locator('#seek').fill(String(f))
    await page.waitForFunction((f) => Number((document.querySelector('#video') as HTMLVideoElement).dataset.frame) === f, f, { timeout: 5000 })
  }

  try {
    console.log('T08 · offline playback from an installed package')
    await page.goto(`${base}player.html`)
    await page.waitForFunction(() => Number((document.querySelector('#video') as HTMLVideoElement).dataset.frame ?? -1) >= 0, null, { timeout: 15000 })
    const f1 = await frame()
    await page.waitForTimeout(500)
    check('the installed package plays from the player (no sources, Vite or internet)', (await frame()) !== f1 && (await chips()).join().includes('Light ready'), (await chips()).join(' | '))
    await page.getByRole('button', { name: 'Pause' }).click()
    await seekTo(15)
    await page.waitForTimeout(400)
    const held = await sim()
    check('seek and pause hold a stable frame and the light follows the media frame', (await frame()) === 15 && held.frame === 15 && held.length === 300, `video ${await frame()} · light ${held.frame}`)
    await page.locator('#offset').fill('100')
    await page.locator('#offset').press('Enter')
    await page.locator('#offset').blur()
    await page.waitForTimeout(400)
    check('a +100 ms offset selects a later light sample (15 → 18)', (await frame()) === 18 && (await sim()).frame === 18, `frame ${await frame()}`)
    await page.locator('#offset').fill('0')
    await page.locator('#offset').blur()
    await seekTo(27)
    await page.getByRole('button', { name: 'Play' }).click()
    await page.waitForTimeout(700)
    const after = await frame()
    check('playback loops past the last frame', after < 27 && after >= 0, `frame ${after}`)
    await shot(page, '01-review')

    console.log('T09 · profiles, patterns and transport')
    await page.getByLabel('Installation profile').selectOption('reversed-200')
    await page.locator('#bytes').filter({ hasText: '600 bytes' }).waitFor()
    await page.waitForTimeout(300)
    const rev = await sim()
    check('the same track drives 200 reversed LEDs: 600 bytes per frame, capped at 63', rev.length === 600 && rev.max <= 63, `${rev.length} bytes, max ${rev.max}`)
    await page.getByRole('button', { name: 'Corners' }).click()
    await page.waitForTimeout(400)
    const corners = await sim()
    check('corners: LED 0 of the reversed strip shows the left edge (white at the 63 cap)', corners.led0.join() === '63,63,63', `LED 0 = ${corners.led0}`)
    await shot(page, '02-corners-reversed-200')
    await page.getByRole('button', { name: 'Travel' }).click()
    await page.waitForTimeout(400)
    const t1 = (await sim()).brightest
    await page.waitForTimeout(500)
    const t2 = (await sim()).brightest
    check('travel: the point runs backwards along the reversed strip', t2 < t1 || t1 - t2 < -150, `LED ${t1} → ${t2}`)
    await page.getByRole('button', { name: 'Ad light' }).click()
    await page.getByLabel('Installation profile').selectOption('virtual-100')
    await page.locator('#bytes').filter({ hasText: '300 bytes' }).waitFor()

    await page.getByLabel('Transport delay').selectOption('1000')
    const v1 = await frame()
    const t0 = Date.now()
    await page.getByRole('button', { name: 'Step forward one frame' }).click() // stays responsive
    const clickMs = Date.now() - t0
    await page.getByRole('button', { name: 'Play' }).click()
    await page.waitForTimeout(1500)
    const slow = await sim()
    check('a 1 s transport delay never queues and never slows playback', (await frame()) !== v1 && slow.status.sender.maxWaiting <= 1 && clickMs < 500, `click ${clickMs} ms · replaced ${slow.status.sender.replaced}`)
    await page.getByLabel('Transport delay').selectOption('0')
    await page.getByLabel('Fail transport').check()
    await page.locator('#chip-output').filter({ hasText: 'Light output failed' }).waitFor({ timeout: 5000 })
    const vf = await frame()
    await page.waitForTimeout(600)
    check('a failed transport warns the operator and the video keeps playing', (await frame()) !== vf && ((await page.locator('#warning').textContent()) ?? '').includes('The video continues'))
    await shot(page, '03-transport-failed')
    await page.getByLabel('Fail transport').uncheck()
    await page.getByRole('button', { name: 'Resume output' }).click()
    await page.locator('#chip-output').filter({ hasText: 'Output running' }).waitFor({ timeout: 5000 })
    check('Resume output restores the light', true)
    await page.getByRole('button', { name: 'Stop output' }).click()
    await page.waitForTimeout(400)
    const stopped = await sim()
    check('Stop output blacks out the strip', stopped.sum === 0 && (await chips()).join().includes('Output stopped'))
    await page.getByRole('button', { name: 'Resume output' }).click()

    const second = await context.newPage()
    await second.goto(`${base}player.html`)
    await second.getByRole('button', { name: 'Take over the lights' }).waitFor({ timeout: 5000 })
    check('a second window cannot take the lights without an explicit takeover', (await sim()).status.owner !== null)
    await second.close()

    // Kiosk: the clean ad only; operator exit.
    await page.getByRole('button', { name: 'Kiosk' }).click()
    await page.waitForURL(/kiosk=1/)
    await page.waitForTimeout(600)
    const kiosk = await page.evaluate(() => ({
      bar: getComputedStyle(document.querySelector('.bar')!).display,
      panel: getComputedStyle(document.querySelector('#panel')!).display,
      wall: getComputedStyle(document.querySelector('#wall')!).display,
      video: (document.querySelector('#video') as HTMLVideoElement).getBoundingClientRect().width,
    }))
    check('kiosk shows only the advertisement', kiosk.bar === 'none' && kiosk.panel === 'none' && kiosk.wall === 'none' && kiosk.video >= 1366, JSON.stringify(kiosk))
    await shot(page, '04-kiosk')
    await page.keyboard.press('Control+Shift+X')
    await page.waitForURL((u) => !u.search.includes('kiosk'))
    check('Ctrl+Shift+X exits the kiosk to the review page', await page.locator('#panel').isVisible())

    console.log('T08 · restart, missing package and recovery')
    await stopPlayer()
    player = await startPlayer()
    await page.reload()
    await page.waitForFunction(() => Number((document.querySelector('#video') as HTMLVideoElement).dataset.frame ?? -1) >= 0, null, { timeout: 15000 })
    check('after a player restart the last active package plays again', ((await page.locator('#title').textContent()) ?? '').includes(built.packageId))
    await stopPlayer()
    rmSync(join(playerRoot, 'packages', built.packageId), { recursive: true, force: true })
    player = await startPlayer()
    await page.reload()
    await page.locator('#empty').waitFor({ state: 'visible', timeout: 10000 })
    check('a missing active package leaves no broken selection: the player waits for a valid one', (await chips()).join().includes('No package'))
    await page.goto(`${base}player.html?kiosk=1`)
    await page.waitForTimeout(500)
    const kioskEmpty = await page.evaluate(() => ({ text: document.body.innerText.trim(), empty: getComputedStyle(document.querySelector('#empty')!).display }))
    check('the kiosk never shows diagnostics to customers', kioskEmpty.empty === 'none' && kioskEmpty.text === '', JSON.stringify(kioskEmpty))
    await stopPlayer()
    player = await startPlayer(join(transfer, built.packageId))
    await page.goto(`${base}player.html`)
    await page.waitForFunction(() => Number((document.querySelector('#video') as HTMLVideoElement).dataset.frame ?? -1) >= 0, null, { timeout: 15000 })
    check('reinstalling the package restores playback', true)

    // ---- T10: physical DDP output, rehearsed against a UDP receiver on loopback only.
    console.log('T10 · DDP output on loopback (no controller)')
    const rx = await loopbackReceiver()
    try {
      const profileFile = join(opts.tmpDir, 'loopback-ddp.json')
      writeFileSync(profileFile, JSON.stringify({ version: 1, id: 'loopback-ddp', transport: 'ddp', edgeCounts: [18, 32, 18, 32], physicalZeroSlot: 0, direction: 1, brightnessCap: 0.25, gains: [1, 1, 1], offsetMs: 0 }))
      await stopPlayer()
      player = await startPlayer(undefined, ['--profile', profileFile, '--ddp-host', '127.0.0.1', '--ddp-port', String(rx.port)])
      await page.goto(`${base}player.html`)
      await page.waitForFunction(() => Number((document.querySelector('#video') as HTMLVideoElement).dataset.frame ?? -1) >= 0, null, { timeout: 15000 })
      await page.waitForTimeout(500)
      check('physical output starts unarmed: nothing is sent', rx.packets.length === 0 && ((await page.locator('#ddp-status').textContent()) ?? '').startsWith('Unarmed'))
      await page.getByRole('button', { name: 'Arm output' }).click()
      await page.locator('#ddp-status').filter({ hasText: 'Not done' }).waitFor({ timeout: 3000 })
      check('arming without the safety confirmation is refused', rx.packets.length === 0)
      await page.getByLabel('Power, wiring and brightness ceiling checked').check()
      await page.getByRole('button', { name: 'Arm output' }).click()
      await page.locator('#ddp-status').filter({ hasText: /^ARMED →/ }).waitFor({ timeout: 5000 })
      const armedText = (await page.locator('#ddp-status').textContent()) ?? ''
      await page.waitForTimeout(600)
      const frames = rx.frames()
      check('armed output reaches the loopback receiver as capped DDP frames', armedText.includes('loopback rehearsal') && frames.length > 5 && frames.every((f) => f.length === 300 && Math.max(...f) <= 63), `${frames.length} frames · ${armedText}`)
      await shot(page, '05-ddp-armed-loopback')
      await page.getByRole('button', { name: 'Disarm' }).click()
      await page.locator('#ddp-status').filter({ hasText: 'disarmed by the operator' }).waitFor({ timeout: 5000 })
      const last = rx.frames().at(-1)!
      const n = rx.packets.length
      await page.waitForTimeout(400)
      check('Disarm sends a blackout and nothing more', last.every((b) => b === 0) && rx.packets.length === n)
    } finally {
      rx.close()
    }
    check('every request stayed on the local player', foreign.length === 0, foreign.slice(0, 2).join(', '))
    check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  } catch (error) {
    const where = ((error as Error).stack ?? '').split('\n').find((l) => l.includes('m4.ts')) ?? ''
    check('M4 walkthrough completed without an exception', false, `${(error as Error).message.split('\n')[0]} ${where.trim()}`)
    await page.screenshot({ path: `${opts.proofDir}/99-failure.png` }).catch(() => undefined)
  } finally {
    await browser.close()
    await stopPlayer().catch(() => undefined)
  }
  return results
}
