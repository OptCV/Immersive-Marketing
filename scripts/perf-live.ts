// bun run perf-live <live-edition-directory> [--minutes 10] [--width 1080] [--height 1920] [--headed]
// Controlled performance sample of the live player (T17): installs the edition
// in a throwaway player root, opens the kiosk page in Edge/Chrome at the given
// size (full internal resolution), lets the autonomous ad run, then forces a
// GPU loss and times the takeover by the approved film. Prints whole-run
// percentiles and writes a JSON report to proofs/m7/. A workstation result
// says nothing certain about a customer's display computer.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { PlayerStore } from '../src/server/player-store.ts'
import { startPlayerServer } from '../src/server/player-server.ts'
import { BUN, ROOT, VITE, findBrowser, run } from './lib.ts'

const args = process.argv.slice(2)
const flag = (n: string) => {
  const i = args.indexOf(n)
  return i >= 0 ? args[i + 1] : undefined
}
const target = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1]!.startsWith('--')))
if (!target) {
  console.error('Usage: bun run perf-live <live-edition-directory> [--minutes 10] [--width 1080] [--height 1920] [--headed]')
  process.exit(2)
}
const minutes = Number(flag('--minutes') ?? 10)
const width = Number(flag('--width') ?? 1080)
const height = Number(flag('--height') ?? 1920)
const browserChoice = findBrowser()
if (!browserChoice) {
  console.error('perf-live: no Edge or Chrome found')
  process.exit(2)
}
if ((await run([BUN, VITE, 'build', '--logLevel', 'warn'])) !== 0) process.exit(1)

const root = mkdtempSync(join(tmpdir(), 'immersive perf '))
const store = new PlayerStore(join(root, 'player'))
await store.init()
for (const f of readdirSync(join(ROOT, 'examples/profiles')).filter((n) => n.endsWith('.json'))) await store.installProfile(JSON.parse(readFileSync(join(ROOT, 'examples/profiles', f), 'utf8')))
await store.selectProfile('virtual-100')
const id = await store.install(resolve(process.cwd(), target))
await store.activate(id)
const server = await startPlayerServer({ playerRoot: join(root, 'player'), staticDir: join(ROOT, 'dist'), port: 0 })
const browser = await chromium.launch({ channel: browserChoice.channel, headless: !args.includes('--headed') })
const page = await browser.newPage({ viewport: { width, height } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
type Hook = { phase(): string; reason(): string | null; perf(): Record<string, number | string> | null }
const phase = () => page.evaluate(() => (window as unknown as { __livePlayer: Hook }).__livePlayer.phase())
const perf = () => page.evaluate(() => (window as unknown as { __livePlayer: Hook }).__livePlayer.perf())
const heap = () => page.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0)

const tOpen = Date.now()
await page.goto(`${server.url}player.html?kiosk=1`)
await page.waitForFunction(() => ['live', 'fallback'].includes((window as unknown as { __livePlayer?: Hook }).__livePlayer?.phase() ?? ''), null, { timeout: 60_000 })
const openToLive = Date.now() - tOpen
if ((await phase()) !== 'live') {
  console.error(`perf-live: the live scene did not start: ${await page.evaluate(() => (window as unknown as { __livePlayer: Hook }).__livePlayer.reason())}`)
  process.exit(1)
}
console.log(`[perf-live] ${id} · ${width}×${height} · ${browserChoice.channel} · ${minutes} min · live after ${openToLive} ms`)
let peakHeap = 0
const samples: { t: number; heapMB: number; renders: number; p95: number; missed: number }[] = []
const end = Date.now() + minutes * 60_000
while (Date.now() < end) {
  await Bun.sleep(Math.min(15_000, Math.max(0, end - Date.now())))
  const h = await heap()
  peakHeap = Math.max(peakHeap, h)
  const p = (await perf())!
  samples.push({ t: Math.round((Date.now() - tOpen) / 1000), heapMB: Math.round((h / 1048576) * 10) / 10, renders: Number(p.renders), p95: Number(p.renderP95), missed: Number(p.missedFrames) })
  if (samples.length % 4 === 0) console.log(`[perf-live] ${samples.at(-1)!.t} s · renders ${p.renders} · p95 ${p.renderP95} ms · missed ${p.missedFrames} · heap ${samples.at(-1)!.heapMB} MiB · phase ${await phase()}`)
  if ((await phase()) !== 'live') break
}
const summary = (await perf())!
const finalPhase = await phase()
// Failover: lose the GPU context and time the film taking over.
const tLoss = Date.now()
await page.evaluate(() => (document.querySelector('#live-lose-gpu') as HTMLButtonElement).click())
await page.waitForFunction(() => {
  const v = document.querySelector('#video') as HTMLVideoElement
  return !v.hidden && !v.paused && v.currentTime > 0
}, null, { timeout: 10_000 })
const failoverMs = Date.now() - tLoss
const authored = Number(summary.authoredFrames)
const report = {
  edition: id,
  measuredAt: new Date().toISOString(),
  browser: `${browserChoice.channel} ${browser.version()}`,
  headless: !args.includes('--headed'),
  viewport: `${width}×${height}`,
  minutes,
  openToLiveMs: openToLive,
  ...summary,
  missedShare: authored ? Math.round((Number(summary.missedFrames) / (authored + Number(summary.missedFrames))) * 10000) / 100 : 0,
  peakHeapMiB: Math.round((peakHeap / 1048576) * 10) / 10,
  phaseAtEnd: finalPhase,
  gpuLossToFilmMs: failoverMs,
  pageErrors: errors,
  samples,
}
mkdirSync(join(ROOT, 'proofs', 'm7'), { recursive: true })
const out = join(ROOT, 'proofs', 'm7', `perf-${width}x${height}-${minutes}min.json`)
writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`)
console.log(`\n[perf-live] render p50 ${summary.renderP50} ms · p95 ${summary.renderP95} ms · p99 ${summary.renderP99} ms · max ${summary.renderMax} ms · over budget ${summary.overBudget}/${summary.renders}`)
console.log(`[perf-live] rAF tick p50 ${summary.tickP50} ms p95 ${summary.tickP95} ms · missed authored frames ${summary.missedFrames} (${report.missedShare} %) · internal ${summary.width}×${summary.height} scale ${summary.scale}`)
console.log(`[perf-live] warm-up ${summary.warmupMs} ms · open→live ${openToLive} ms · peak JS heap ${report.peakHeapMiB} MiB · GPU loss → film ${failoverMs} ms · ${summary.backend}`)
console.log(`[perf-live] report ${out}`)
await browser.close()
await server.stop()
rmSync(root, { recursive: true, force: true })
process.exit(errors.length ? 1 : 0)
