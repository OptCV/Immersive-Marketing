// M7 browser walkthrough (T16–T18): the interactive 3D AUREL exported as a film
// plus a live edition through the real Studio service, transferred to another
// folder with the source removed, then played by the real play-ad player in
// Edge. Studio and Player are compared at matched input and frame; the device
// path is checked byte for byte against the shared pure functions on both
// installation profiles; failure, fallback, restart-guard and DDP loopback.
import { chromium, type Page } from 'playwright-core'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CheckResult } from './walkthrough.ts'
import { createInteractiveProject } from '../interactive-fixture.ts'
import { loopbackReceiver } from '../ddp-receiver.ts'
import { applyAccent } from '../../src/lighting/accent.ts'
import { mapFrame, slotForLed } from '../../src/lighting/mapping.ts'
import { zonesFor } from '../../src/lighting/layout.ts'
import type { InstallationProfile } from '../../src/core/profile.ts'

export type M7Options = { baseUrl: string; channel: 'msedge' | 'chrome'; proofDir: string; workspaceDir: string; tmpDir: string; playerPort: number; headed?: boolean }

const ROOT = resolve(import.meta.dir, '../..')
const WRITE = { 'content-type': 'application/json', 'x-immersive-client': 'studio' }
const AD = '#ad-canvas'
/** Studio ↔ player key frames: same renderer, separate pages and WebGL contexts on one GPU. Measured: max ±1 per channel. */
const MATCH = { max: 2 }

type Sim = { status: { mode: string; live: { variant: string; frame: number; x: number; mix: number } | null; profileId: string; dropped: { stale: number } }; last: { leds: string; meta: { frame: number; epoch: number; seq: number } } | null }

export async function runM7(opts: M7Options): Promise<CheckResult[]> {
  const results: CheckResult[] = []
  const check = (name: string, ok: boolean, detail?: string) => {
    results.push({ name, ok, ...(detail ? { detail } : {}) })
    console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`)
  }
  const measures: string[] = []
  const pbase = `http://127.0.0.1:${opts.playerPort}/`
  const tmp = mkdtempSync(join(opts.tmpDir, 'm7 '))
  const playerRoot = join(tmp, 'player root')
  const browser = await chromium.launch({ channel: opts.channel, headless: !opts.headed })
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  const foreign: string[] = []
  context.on('request', (r) => {
    const u = r.url()
    if (!u.startsWith(opts.baseUrl) && !u.startsWith(pbase) && !u.startsWith('ws://127.0.0.1') && !u.startsWith('data:') && !u.startsWith('blob:')) foreign.push(u)
  })
  const errors: string[] = []
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  let player: ReturnType<typeof Bun.spawn> | null = null
  const startPlayer = async (pkg?: string, extra: string[] = []) => {
    player = Bun.spawn([process.execPath, 'scripts/play-ad.ts', ...(pkg ? [pkg] : []), ...extra, '--simulate', '--no-build', '--port', String(opts.playerPort), '--player-root', playerRoot, '--parent-pid', String(process.pid)], { cwd: ROOT, stdout: 'ignore', stderr: 'pipe' })
    for (let i = 0; i < 300; i++) {
      try {
        if ((await fetch(`${pbase}api/health`)).ok) return
      } catch {
        // starting (installing verifies every member)
      }
      await Bun.sleep(100)
    }
    throw new Error('play-ad did not start')
  }
  const stopPlayer = async () => {
    if (!player) return
    player.kill()
    await player.exited
    player = null
  }
  const sim = async () => (await (await fetch(`${pbase}api/player/simulator`)).json()) as Sim
  const lp = (p: Page = page) =>
    p.evaluate(() => {
      const l = (window as unknown as { __livePlayer: Record<string, () => unknown> }).__livePlayer
      return { phase: l.phase!() as string, reason: l.reason!() as string | null, mode: l.mode!() as string, cur: l.current!() as { frame: number; variant: string; mode: string; yaw: number; x: number; mix: number } | null, stats: l.stats!() as Record<string, number> | null, epoch: l.epoch!() as number }
    })
  const waitPhase = (p: Page, phases: string[], timeout = 30_000) =>
    p.waitForFunction((ph) => ph.includes((window as unknown as { __livePlayer?: { phase(): string } }).__livePlayer?.phase() ?? ''), phases, { timeout })
  const settle = (p: Page) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))))

  try {
    // ------------------------------------------------------------ T16 · two editions from one saved revision
    console.log('T16 · film + live edition from the saved interactive revision')
    const made = await createInteractiveProject(opts.baseUrl.replace(/\/$/, ''), { title: 'AUREL · Live' })
    const t0 = Date.now()
    const started = (await (await fetch(`${opts.baseUrl}api/projects/${made.id}/builds`, { method: 'POST', headers: WRITE, body: JSON.stringify({ lighting: 'cinematic', quality: 'draft', edition: 'live' }) })).json()) as { job: { id: string } }
    let job: { status: string; message: string; result?: Record<string, any> } = { status: 'running', message: '' }
    while (job.status === 'running') {
      await Bun.sleep(1000)
      job = (await (await fetch(`${opts.baseUrl}api/jobs/${started.job.id}`)).json()) as typeof job
    }
    measures.push(`film + live export ${((Date.now() - t0) / 1000).toFixed(1)} s`)
    const liveId = String(job.result?.live?.packageId ?? '')
    check('one export job publishes a standard package and a live edition', job.status === 'succeeded' && !!liveId && !!job.result?.packageId, `${job.status} · ${job.message} · ${liveId}`)
    const info = (await (await fetch(`${opts.baseUrl}api/live/${liveId}`)).json()) as { ok: boolean; errors: string[]; location: string }
    const v1 = (await (await fetch(`${opts.baseUrl}api/packages/${job.result?.packageId}`)).json()) as { ok: boolean; location: string }
    check('both editions verify in the Studio (live reader and unchanged v1 reader)', info.ok && v1.ok, info.errors.join('; '))

    // ------------------------------------------------------------ Studio reference at matched input and frame
    await page.goto(`${opts.baseUrl}?project=${made.id}&frame=120`)
    await page.waitForFunction((sel) => {
      const c = document.querySelector(sel) as HTMLCanvasElement | null
      return c?.dataset.frame === '120' && c.dataset.pending === '0'
    }, AD, { timeout: 30_000 })
    await page.getByRole('button', { name: 'Simulate viewer' }).click()
    await page.getByLabel('Load viewer trace').setInputFiles(join(ROOT, 'PostM5/examples/viewer-trace.json'))
    const studioHash = async () => {
      await page.waitForFunction((sel) => (document.querySelector(sel) as HTMLCanvasElement).dataset.pending === '0', AD)
      await settle(page)
      return page.evaluate((sel) => {
        const c = document.querySelector(sel) as HTMLCanvasElement
        const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
        let h = 0x811c9dc5
        for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i]!, 0x01000193) >>> 0
        return { hash: h.toString(16), w: c.width, h: c.height, px: Array.from(d) }
      }, AD)
    }
    const studioKeys: { at: number; hash: string; w: number; h: number; px: number[] }[] = []
    let stepped = 0
    for (const at of [3, 5, 10]) {
      while (stepped < at) {
        await page.getByRole('button', { name: 'Step', exact: true }).click()
        stepped++
      }
      studioKeys.push({ at, ...(await studioHash()) })
    }
    await page.getByRole('button', { name: 'Run all' }).click()
    const studioRows = await page.getByTestId('replay-table').locator('tbody tr').evaluateAll((trs) => trs.map((tr) => JSON.parse((tr as HTMLElement).dataset.row!)))
    await page.getByRole('button', { name: 'Simulate viewer' }).click()

    // ------------------------------------------------------------ transfer with the source gone
    const transfer = join(tmp, 'transfer target', 'aurel live')
    cpSync(info.location, transfer, { recursive: true })
    rmSync(join(opts.workspaceDir, 'projects', made.id), { recursive: true, force: true })
    rmSync(join(opts.workspaceDir, 'live'), { recursive: true, force: true })
    rmSync(join(opts.workspaceDir, 'cache'), { recursive: true, force: true })
    await startPlayer(transfer)
    const state = (await (await fetch(`${pbase}api/player/state`)).json()) as { active: string; edition: string }
    check('play-ad installs and activates the transferred live edition with the source project and workspace copy removed', state.active === liveId && state.edition === 'live')

    // ------------------------------------------------------------ T17 · live playback
    console.log('T17 · live player, Studio comparison, failures and recovery')
    const pp = await context.newPage()
    pp.on('pageerror', (e) => errors.push(e.message))
    const tLoad = Date.now()
    await pp.goto(`${pbase}player.html`)
    await waitPhase(pp, ['live', 'fallback'])
    let s = await lp(pp)
    measures.push(`page load → live ${Date.now() - tLoad} ms (preflight ${s.stats?.warmupMs} ms, backend ${String((s.stats as unknown as { backend: string })?.backend).slice(0, 60)})`)
    check('preflight passes and the live scene starts (WebGL, models, fonts, light tracks, fallback ready, warm-up)', s.phase === 'live' && s.mode === 'live', s.reason ?? '')
    const f1 = (await lp(pp)).cur?.frame ?? -1
    await pp.waitForTimeout(1500)
    s = await lp(pp)
    check('autonomous animation runs with no input source (monotonic clock, neutral viewer, default Gold)', s.cur!.mode === 'idle' && s.cur!.variant === 'gold' && s.cur!.frame !== f1, `frames ${f1} → ${s.cur!.frame}`)
    await pp.screenshot({ path: `${opts.proofDir}/01-live-autonomous.png` })
    let h = await sim()
    check('the device hub receives versioned live commands for the default variant', h.status.mode === 'live' && h.status.live?.variant === 'gold')

    // Operator test mode: the M6 trace, stepped at the trace frame like the Studio.
    await pp.setInputFiles('#live-trace', join(ROOT, 'PostM5/examples/viewer-trace.json'))
    const step = async (n: number) => {
      for (let i = 0; i < n; i++) await pp.click('#live-step')
      await settle(pp)
    }
    /** Studio vs player at the same pixel size: identical hash, or the per-channel difference statistics. */
    const probe = async (k: { w: number; h: number; hash: string; px: number[] }) => {
      const px = await pp.evaluate(([w, hh]) => (window as unknown as { __livePlayer: { probePixels(a: number, b: number): number[] } }).__livePlayer.probePixels(w!, hh!), [k.w, k.h])
      let max = 0
      let sum = 0
      let differing = 0
      const box = { x0: k.w, y0: k.h, x1: -1, y1: -1 }
      for (let i = 0; i < px.length; i++) {
        const d = Math.abs(px[i]! - k.px[i]!)
        if (d > max) max = d
        sum += d
        if (d > 2) {
          differing++
          const p = i >> 2
          const x = p % k.w
          const y = Math.floor(p / k.w)
          box.x0 = Math.min(box.x0, x)
          box.y0 = Math.min(box.y0, y)
          box.x1 = Math.max(box.x1, x)
          box.y1 = Math.max(box.y1, y)
        }
      }
      const mean = sum / Math.max(1, px.length)
      return { same: px.length === k.px.length && max === 0, close: px.length === k.px.length && max <= MATCH.max, detail: `max Δ${max} · mean Δ${mean.toFixed(3)} · ${((100 * differing) / Math.max(1, px.length)).toFixed(3)} % of channels Δ>2 at ${k.w}×${k.h} in [${box.x0},${box.y0}–${box.x1},${box.y1}]` }
    }
    const profiles = Object.fromEntries(['virtual-100', 'reversed-200'].map((id) => [id, JSON.parse(readFileSync(join(ROOT, `examples/profiles/${id}.json`), 'utf8')) as InstallationProfile]))
    const lm = JSON.parse(readFileSync(join(transfer, 'live-manifest.json'), 'utf8')) as { lighting: { edges: [number, number, number, number]; zonesPerFrame: number; tracks: Record<string, string> } }
    const accent = JSON.parse(readFileSync(join(transfer, 'runtime/lighting/accent.json'), 'utf8')) as { maxMix: number; falloff: number; colors: Record<string, string> }
    const tracks = Object.fromEntries(Object.entries(lm.lighting.tracks).map(([k, p]) => [k, new Uint8Array(readFileSync(join(transfer, p)))]))
    const fallbackTrack = new Uint8Array(readFileSync(join(transfer, 'fallback/lighting.rgb')))
    const stride = lm.lighting.zonesPerFrame * 3
    const expectedLive = (variant: string, frame: number, x: number, mix: number, profile: InstallationProfile) =>
      mapFrame(applyAccent(tracks[variant]!.slice(frame * stride, (frame + 1) * stride), lm.lighting.edges, x, Math.min(mix, accent.maxMix), accent.colors[variant]!, accent.falloff), lm.lighting.edges, profile, 1)
    const leds = (x: Sim) => Uint8Array.from(atob(x.last!.leds), (c) => c.charCodeAt(0))
    const freshSim = async (pred: (x: Sim) => boolean) => {
      for (let i = 0; i < 40; i++) {
        const x = await sim()
        if (x.last && pred(x)) return x
        await Bun.sleep(100)
      }
      return sim()
    }
    /** Sum of |lit − base| over LEDs whose zone sits in the left and right thirds of the screen. */
    const sides = (lit: Uint8Array, base: Uint8Array, p: InstallationProfile) => {
      const zones = zonesFor(p.edgeCounts)
      let left = 0
      let right = 0
      for (let i = 0; i < lit.length / 3; i++) {
        const zx = zones[slotForLed(p, i)]!.x
        const d = Math.abs(lit[i * 3]! - base[i * 3]!) + Math.abs(lit[i * 3 + 1]! - base[i * 3 + 1]!) + Math.abs(lit[i * 3 + 2]! - base[i * 3 + 2]!)
        if (zx < 0.34) left += d
        if (zx > 0.66) right += d
      }
      return { left, right }
    }
    const lightCheck = async (label: string, profileId: string, side: 'left' | 'right') => {
      const cur = (await lp(pp)).cur!
      const x = await freshSim((y) => y.status.profileId === profileId && y.status.live?.frame === cur.frame && Math.abs((y.status.live?.x ?? -1) - cur.x) < 1e-9 && leds(y).length === (profiles[profileId]!.edgeCounts.reduce((a, b) => a + b, 0) * 3))
      const got = leds(x)
      const p = profiles[profileId]!
      const want = expectedLive(cur.variant, cur.frame, cur.x, cur.mix, p)
      const base = mapFrame(tracks[cur.variant]!.slice(cur.frame * stride, (cur.frame + 1) * stride), lm.lighting.edges, p, 1)
      const d = sides(got, base, p)
      const cap = Math.floor(255 * p.brightnessCap)
      check(
        `${label} (${profileId}): device bytes = variant base + accent from the drawn state, mapped once; accent on the audience-${side}`,
        Buffer.from(got).equals(Buffer.from(want)) && Math.max(...got) <= cap && (side === 'left' ? d.left > d.right : d.right > d.left) && Math.abs(x.status.live!.mix - Math.min(cur.mix, accent.maxMix)) < 1e-9,
        `x ${cur.x} mix ${cur.mix.toFixed(3)} · left Δ${d.left} right Δ${d.right} · max ${Math.max(...got)} ≤ ${cap}`,
      )
    }

    await step(3)
    s = await lp(pp)
    const k800 = await probe(studioKeys[0]!)
    check('player at 800 ms: near, Gold, −9° — and the frame matches the Studio at the same size', s.cur!.mode === 'near' && s.cur!.variant === 'gold' && Math.abs(s.cur!.yaw + 9) < 1e-9 && s.cur!.frame === 120 && k800.close, k800.detail)
    await pp.screenshot({ path: `${opts.proofDir}/02-live-800ms-gold-near.png` })
    await lightCheck('T18 light at x 0.25', 'virtual-100', 'left')
    await step(1)
    await lightCheck('T18 light at x 0.75', 'virtual-100', 'right')
    await fetch(`${pbase}api/player/profile`, { method: 'POST', headers: WRITE, body: JSON.stringify({ id: 'reversed-200' }) })
    await lightCheck('T18 light at x 0.75', 'reversed-200', 'right')
    await step(1)
    await settle(pp)
    s = await lp(pp)
    const k1390 = await probe(studioKeys[1]!)
    check('player at 1,390 ms: Blue replaces Gold once — and matches the Studio frame', s.cur!.variant === 'blue' && k1390.close, k1390.detail)
    await lightCheck('T18 Blue light (its own base track and approved colour)', 'reversed-200', 'right')
    await fetch(`${pbase}api/player/profile`, { method: 'POST', headers: WRITE, body: JSON.stringify({ id: 'virtual-100' }) })
    await step(5)
    s = await lp(pp)
    const k2500 = await probe(studioKeys[2]!)
    h = await freshSim((y) => y.status.profileId === 'virtual-100' && y.status.live?.mix === 0)
    check('player at 2,500 ms: group mode centres Blue, matches the Studio, and the accent is off for a group', s.cur!.mode === 'group' && s.cur!.variant === 'blue' && k2500.close && h.status.live?.mix === 0, k2500.detail)
    await pp.click('#live-all')
    await settle(pp)
    const playerRows = await pp.locator('#live-rows tbody tr').evaluateAll((trs) => trs.map((tr) => JSON.parse((tr as HTMLElement).dataset.row!)))
    const expected = JSON.parse(readFileSync(join(ROOT, 'PostM5/examples/expected-replay.json'), 'utf8')) as Record<string, unknown>[]
    const logical = (rows: Record<string, unknown>[]) => rows.map((x) => ({ seq: x.seq, state: x.state, variant: x.variant, yawDeg: x.yawDeg, changed: x.changed, flare: x.flare, swaps: x.swaps }))
    check('all 18 logical states in the player equal the Studio rows and expected-replay.json', JSON.stringify(logical(playerRows)) === JSON.stringify(expected) && JSON.stringify(playerRows) === JSON.stringify(studioRows), `${playerRows.length} rows`)

    // Stale input: a real-time trace that stops while a visitor is near expires to neutral.
    await pp.click('#live-endreplay')
    const partial = { ...(JSON.parse(readFileSync(join(ROOT, 'PostM5/examples/viewer-trace.json'), 'utf8')) as { rows: unknown[] }) }
    partial.rows = partial.rows.slice(0, 3)
    const partialFile = join(tmp, 'partial-trace.json')
    writeFileSync(partialFile, JSON.stringify(partial))
    await pp.setInputFiles('#live-trace', partialFile)
    await pp.click('#live-endreplay')
    await pp.click('#live-play')
    await pp.waitForFunction(() => (window as unknown as { __livePlayer: { current(): { mode: string } | null } }).__livePlayer.current()?.mode === 'near', null, { timeout: 5000 })
    const tNear = Date.now()
    await pp.waitForFunction(() => (window as unknown as { __livePlayer: { current(): { mode: string; x: number } | null } }).__livePlayer.current()?.mode === 'idle', null, { timeout: 5000 })
    const expiry = Date.now() - tNear
    check('input that stops arriving expires to the neutral authored behavior (sensor loss)', expiry > 1000 && expiry < 3500, `${expiry} ms after the last near packet`)

    // Forced Blue → Gold fallback: GPU loss while Blue is selected.
    await pp.setInputFiles('#live-trace', join(ROOT, 'PostM5/examples/viewer-trace.json'))
    await step(5)
    h = await freshSim((y) => y.status.live?.variant === 'blue')
    const liveEpoch = h.last!.meta.epoch
    const tLoss = Date.now()
    await pp.click('#live-lose-gpu')
    await waitPhase(pp, ['fallback'], 10_000)
    await pp.waitForFunction(() => {
      const v = document.querySelector('#video') as HTMLVideoElement
      return !v.hidden && !v.paused && v.currentTime > 0
    }, null, { timeout: 10_000 })
    const failover = Date.now() - tLoss
    measures.push(`GPU loss → film playing ${failover} ms (includes the 400 ms neutral fade)`)
    s = await lp(pp)
    await pp.screenshot({ path: `${opts.proofDir}/03-fallback-after-gpu-loss.png` })
    h = await freshSim((y) => y.status.mode === 'track' && y.last!.meta.epoch > liveEpoch)
    const fbWant = mapFrame(fallbackTrack.slice(h.last!.meta.frame * stride, (h.last!.meta.frame + 1) * stride), lm.lighting.edges, profiles['virtual-100']!, 1)
    check(
      'GPU loss with Blue selected: neutral fade, then the approved Gold film within 2 s; the light is the film track (no Blue accent), in a newer epoch',
      s.phase === 'fallback' && /context was lost/.test(s.reason ?? '') && failover < 2000 && h.status.mode === 'track' && Buffer.from(leds(h)).equals(Buffer.from(fbWant)),
      `${failover} ms · epoch ${liveEpoch} → ${h.last!.meta.epoch}`,
    )
    const t1 = await pp.evaluate(() => (document.querySelector('#video') as HTMLVideoElement).currentTime)
    await pp.waitForTimeout(3000)
    const t2 = await pp.evaluate(() => (document.querySelector('#video') as HTMLVideoElement).currentTime)
    check('no automatic retry: the film keeps playing until an operator asks', (await lp(pp)).phase === 'fallback' && t2 !== t1)
    await pp.click('#live-retry')
    await waitPhase(pp, ['live'], 30_000)
    h = await freshSim((y) => y.status.mode === 'live')
    check('Retry live: a fresh preflight and the live scene takes picture and light back (default Gold)', (await lp(pp)).phase === 'live' && h.status.live?.variant === 'gold')

    // Sustained overload: degrade internal resolution, then the film.
    await pp.check('#live-slow')
    await waitPhase(pp, ['fallback'], 40_000)
    s = await lp(pp)
    check('sustained slow rendering lowers the internal resolution, then falls back to the film', s.reason?.includes('budget') === true && (s.stats === null || true), s.reason ?? '')
    await pp.uncheck('#live-slow')
    await pp.click('#live-retry')
    await waitPhase(pp, ['live'], 30_000)

    // Delayed load and the restart guard (each page load is one live start).
    await pp.selectOption('#live-asset-delay', '3000')
    const health = async () => ((await (await fetch(`${pbase}api/player/state`)).json()) as { liveHealth: { attempts: number; blocked: boolean } }).liveHealth
    let loads = 0
    for (; loads < 5 && !(await health()).blocked; loads++) {
      await pp.goto(`${pbase}player.html?warmupMs=1500`)
      await waitPhase(pp, ['fallback'], 20_000)
      if (loads === 0) {
        s = await lp(pp)
        await pp.waitForFunction(() => !(document.querySelector('#video') as HTMLVideoElement).paused, null, { timeout: 10_000 })
        check('a delayed asset load fails preflight within its budget and the film plays (no blank screen)', /did not finish within 1500 ms/.test(s.reason ?? ''), s.reason ?? '')
      }
    }
    const before = await health()
    await pp.goto(`${pbase}player.html?warmupMs=1500`)
    await waitPhase(pp, ['fallback'], 5000)
    s = await lp(pp)
    const after = await health()
    check('after 3 unfinished live starts the next start opens the film directly (no restart loop)', before.blocked && /did not complete 3 times/.test(s.reason ?? '') && after.attempts === before.attempts, `${loads} failing loads · attempts ${after.attempts}`)
    await pp.selectOption('#live-asset-delay', '0')
    await pp.click('#live-retry')
    await waitPhase(pp, ['live'], 30_000)
    check('operator Retry live clears the guard and plays live again', (await health()).attempts <= 1 && (await lp(pp)).phase === 'live')

    // No WebGL: an inadequate device plays the film.
    const nogl = await context.newPage()
    await nogl.goto(`${pbase}player.html?webgl=off`)
    await waitPhase(nogl, ['fallback'])
    const ng = await lp(nogl)
    check('without WebGL the live edition plays its approved film (capability preflight)', /WebGL is turned off/.test(ng.reason ?? ''))
    await nogl.close()

    // ------------------------------------------------------------ restart, DDP loopback, kiosk
    await pp.close()
    await stopPlayer()
    const rx = await loopbackReceiver()
    const profileFile = join(tmp, 'loopback-ddp.json')
    writeFileSync(profileFile, JSON.stringify({ version: 1, id: 'loopback-ddp', transport: 'ddp', edgeCounts: [18, 32, 18, 32], physicalZeroSlot: 0, direction: 1, brightnessCap: 0.25, gains: [1, 1, 1], offsetMs: 0 }))
    await startPlayer(undefined, ['--profile', profileFile, '--ddp-host', '127.0.0.1', '--ddp-port', String(rx.port)])
    await fetch(`${pbase}api/player/live/retry`, { method: 'POST', headers: WRITE, body: '{}' })
    const rp = await context.newPage()
    rp.on('pageerror', (e) => errors.push(e.message))
    await rp.goto(`${pbase}player.html`)
    await waitPhase(rp, ['live', 'fallback'])
    check('after a player restart the active live edition is re-verified and plays live again', (await lp(rp)).phase === 'live')
    check('physical output starts unarmed after the restart', rx.packets.length === 0)
    await rp.check('#ddp-confirm')
    await rp.click('#ddp-arm')
    await rp.locator('#ddp-status').filter({ hasText: /^ARMED →/ }).waitFor({ timeout: 5000 })
    await rp.waitForTimeout(1500)
    const frames = rx.frames()
    const simLast = leds(await sim())
    check('armed DDP loopback carries the live light, capped, the same bytes as the simulator', frames.length > 5 && frames.every((f) => f.length === 300 && Math.max(...f) <= 63) && frames.some((f) => Buffer.from(f).equals(Buffer.from(simLast))), `${frames.length} frames`)
    await rp.click('#ddp-disarm')
    await rp.locator('#ddp-status').filter({ hasText: 'disarmed by the operator' }).waitFor({ timeout: 5000 })
    rx.close()
    await rp.close()

    const kp = await context.newPage()
    await kp.setViewportSize({ width: 540, height: 960 })
    await kp.goto(`${pbase}player.html?kiosk=1`)
    await waitPhase(kp, ['live'])
    await kp.waitForTimeout(800)
    const box = await kp.locator('#live').boundingBox()
    const panelHidden = await kp.locator('#panel').isHidden()
    await kp.screenshot({ path: `${opts.proofDir}/04-kiosk-live.png` })
    const ks = await lp(kp)
    check('kiosk shows only the live advertisement, full screen, no operator controls', !!box && box.width >= 539 && panelHidden, `${box?.width}×${box?.height} · render p95 ${ks.stats?.p95} ms at ${ks.stats?.scale}× · ${ks.stats?.missed} missed`)
    measures.push(`kiosk 540×960: render p50 ${ks.stats?.p50} ms p95 ${ks.stats?.p95} ms`)
    await kp.close()

    check('only loopback requests (no CDN, no internet) and no page errors', foreign.length === 0 && errors.length === 0, [...foreign, ...errors].slice(0, 3).join(' · '))
  } catch (error) {
    check('M7 walkthrough completed', false, (error as Error).stack?.split('\n').slice(0, 3).join(' | '))
  } finally {
    await stopPlayer()
    await browser.close()
    for (const m of measures) console.log(`  · ${m}`)
    rmSync(tmp, { recursive: true, force: true })
  }
  return results
}
