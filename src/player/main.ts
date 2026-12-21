// Player page: package review and controller-free kiosk. The video plays on its
// own timeline; light follows the presented media timestamp (MediaLightClock).
// Frame selections go to the local service over a same-origin WebSocket; the
// service maps and sends them. If light fails, the video keeps playing.
//
// A live edition (T17) plays its runtime scene on a canvas through LivePlayer
// after a capability preflight, and falls back to its approved film (this
// page's ordinary v1 path) on failure. One clock and one light owner at a time:
// every switch starts a new light epoch, so late messages of the other mode
// are dropped by the service.
import './player.css'
import { checkManifest, type Manifest } from '../core/package.ts'
import type { InstallationProfile } from '../core/profile.ts'
import type { Rect } from '../core/evaluate.ts'
import { zonesFor, type EdgeLayout } from '../lighting/layout.ts'
import { channelCap, slotForLed, testPattern, type TestPattern } from '../lighting/mapping.ts'
import { drawWall } from '../render/wall.ts'
import { MediaLightClock, StallMonitor, type PlaybackState } from './media-clock.ts'
import type { LiveManifest } from '../core/live.ts'
import { LivePlayer, type LiveCommand, type PreflightCheck } from './live.ts'
import { INITIAL_LIVE, liveTransition, type LiveEvent, type LiveMachine } from './live-state.ts'

type LiveHealth = { attempts: number; lastReason: string | null; limit: number; blocked: boolean }
type State = {
  active: string | null
  edition: 'standard' | 'live'
  live: LiveManifest | null
  liveHealth: LiveHealth | null
  manifest: Manifest | null
  packages: { packageId: string; title: string; sourceRevision: number; mode: string; builtAt: string; active: boolean }[]
  profiles: InstallationProfile[]
  profile: InstallationProfile
  device: DeviceStatus
  injection: { delayMs: number; fail: boolean }
  warning: string | null
}
type DeviceStatus = {
  owner: string | null
  leds: number
  bytesPerFrame: number
  cap: number
  output: string
  mode: string
  dropped: { stale: number; invalid: number; notOwner: number }
  live?: { variant: string | null; frame: number; x: number; mix: number; expired: boolean } | null
  sender: { state: string; sent: number; replaced: number; failed: number; lastError?: string }
  physical?: { armed: true; destination: string; loopback: boolean; state: string; sent: number; failed: number; packets: number; lastError?: string } | { armed: false; lastDisarm: string | null }
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const kiosk = new URLSearchParams(location.search).get('kiosk') === '1'
if (kiosk) document.body.classList.add('kiosk')

const video = $<HTMLVideoElement>('video')
const wall = $<HTMLCanvasElement>('wall')
const simCanvas = $<HTMLCanvasElement>('sim')
const WRITE = { 'content-type': 'application/json', 'x-immersive-client': 'studio' }

let state: State | null = null
let manifest: Manifest | null = null
let track: Uint8Array | null = null
let layout: EdgeLayout = [18, 32, 18, 32]
let clock: MediaLightClock | null = null
const stall = new StallMonitor(1500)
let frame = 0
let playState: PlaybackState = 'paused'
let pattern: 'off' | TestPattern = 'off'
let patternStep = 0
let seq = 0
let ws: WebSocket | null = null
let owner = false
let myId = ''
let lightError: string | null = null
const liveCanvas = $<HTMLCanvasElement>('live')
const params = new URLSearchParams(location.search)
/** Which surface owns the picture and the light: the approved film or the live scene. */
let mode: 'film' | 'live' = 'film'
let live: LivePlayer | null = null
let machine: LiveMachine = INITIAL_LIVE
/** Monotonic light epoch across both modes (the service drops anything older). */
let lightEpoch = 0
let healthyReported = false
let lastChecks: PreflightCheck[] = []

function chip(id: string, text: string, kind: 'ok' | 'warn' | 'error' | '') {
  const el = $(id)
  el.textContent = text
  el.className = `chip ${kind}`
}

function warn(text: string | null) {
  $('warning').textContent = text ?? ''
}

// ---------------------------------------------------------------- service

async function loadState(): Promise<void> {
  const res = await fetch('/api/player/state', { cache: 'no-store' })
  state = (await res.json()) as State
  const select = $<HTMLSelectElement>('packages')
  select.replaceChildren(
    ...state.packages.map((p) => {
      const o = document.createElement('option')
      o.value = p.packageId
      o.textContent = `${p.active ? '● ' : ''}${p.title} · r${p.sourceRevision} · ${p.mode}`
      o.selected = p.active
      return o
    }),
  )
  const prof = $<HTMLSelectElement>('profile')
  prof.replaceChildren(
    ...state.profiles.map((p) => {
      const o = document.createElement('option')
      o.value = p.id
      o.textContent = `${p.id} · ${p.edgeCounts.reduce((a, b) => a + b, 0)} LEDs`
      o.selected = p.id === state!.profile.id
      return o
    }),
  )
  $<HTMLInputElement>('offset').value = String(state.profile.offsetMs)
  $<HTMLInputElement>('delay').value = String(state.injection.delayMs)
  $<HTMLInputElement>('fail').checked = state.injection.fail
  if (state.warning) warn(state.warning)
  renderStatus(state.device)
}

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(path, { method: 'POST', headers: WRITE, body: JSON.stringify(body) })
}

// ---------------------------------------------------------------- package

async function loadPackage(): Promise<void> {
  if (!state?.active || !state.manifest) {
    $('empty').hidden = kiosk
    chip('chip-video', 'No package', 'warn')
    return
  }
  const check = checkManifest(state.manifest)
  if (!check.ok) {
    chip('chip-video', 'Invalid package', 'error')
    return warn(check.errors.join('; '))
  }
  manifest = check.manifest
  layout = manifest.lighting.edges
  $('title').textContent = state.edition === 'live' && state.live ? `${state.live.title} · r${state.live.sourceRevision} · live edition · ${state.live.packageId}` : `${manifest.title} · r${manifest.sourceRevision} · ${manifest.lighting.mode} · ${manifest.packageId}`
  const seek = $<HTMLInputElement>('seek')
  seek.max = String(manifest.video.frameCount - 1)
  clock = new MediaLightClock({ fps: manifest.video.fps, frameCount: manifest.video.frameCount, loop: manifest.video.loop }, Number($<HTMLInputElement>('offset').value) || 0)
  // Light track: verified by the service; re-check the length here and play the video regardless.
  try {
    const res = await fetch(`/api/player/packages/${state.active}/files/lighting.rgb`)
    const bytes = new Uint8Array(await res.arrayBuffer())
    const expected = manifest.lighting.frames * manifest.lighting.zonesPerFrame * 3
    if (!res.ok || bytes.length !== expected) throw new Error(`lighting.rgb has ${bytes.length} bytes, expected ${expected}`)
    track = bytes
    chip('chip-light', 'Light ready', 'ok')
  } catch (error) {
    track = null
    lightError = (error as Error).message
    chip('chip-light', 'Light off', 'error')
    warn(`Lighting disabled: ${lightError}. The video continues.`)
  }
  video.loop = manifest.video.loop
  video.src = `/api/player/packages/${state.active}/files/video.mp4`
  layoutStage()
  if (state.edition === 'live' && state.live) {
    video.poster = `/api/player/packages/${state.active}/files/poster.webp`
    await beginLive(state.live)
    return
  }
  void video.play().catch(() => undefined)
}

// ---------------------------------------------------------------- live edition (T17)

function dispatch(e: LiveEvent) {
  machine = liveTransition(machine, e)
  const st = $('live-status')
  st.dataset.phase = machine.phase
  st.dataset.cause = machine.cause ?? ''
  st.textContent =
    machine.phase === 'live' ? 'Live scene playing' : machine.phase === 'preflight' ? 'Preflight…' : machine.phase === 'fading' ? 'Fading to the approved film…' : machine.phase === 'fallback' ? `Approved film (fallback): ${machine.reason}` : 'Not started'
  chip('chip-live', machine.phase === 'live' ? 'Live' : machine.phase === 'fallback' ? 'Film (fallback)' : machine.phase === 'preflight' ? 'Preflight' : 'Live', machine.phase === 'live' ? 'ok' : machine.phase === 'fallback' ? 'warn' : '')
  $<HTMLButtonElement>('live-retry').disabled = machine.phase !== 'fallback'
  renderLiveReadout()
}

/** The film transport is inert while the live scene owns the picture (its clock is monotonic). */
function setFilmControls(enabled: boolean) {
  for (const id of ['play', 'back', 'fwd', 'seek']) ($(id) as HTMLButtonElement | HTMLInputElement).disabled = !enabled
}

/** Readouts after the live loop has drawn the change (two animation frames). */
const refreshSoon = () => requestAnimationFrame(() => requestAnimationFrame(renderLiveReadout))

async function report(event: 'attempt' | 'healthy' | 'fallback', reason?: string): Promise<LiveHealth | null> {
  if (!state?.active) return null
  const res = await post('/api/player/live/report', { packageId: state.active, event, ...(reason ? { reason } : {}) }).catch(() => null)
  return res?.ok ? ((await res.json()) as { health: LiveHealth }).health : null
}

function fallbackProblem(): string | null {
  if (!manifest || !track) return 'the fallback film or its light track is not loaded'
  if (!video.canPlayType('video/mp4; codecs="avc1.640028"') && !video.canPlayType('video/mp4')) return 'this browser cannot decode the fallback H.264 video'
  return null
}

function newLivePlayer(lm: LiveManifest): LivePlayer {
  const warm = Number(params.get('warmupMs'))
  return new LivePlayer({
    packageId: state!.active!,
    manifest: lm,
    canvas: liveCanvas,
    fetchRuntime: (rel) => fetch(`/api/player/packages/${state!.active}/${rel.split('/').map(encodeURIComponent).join('/')}`),
    sendLight: (cmd: LiveCommand) => pattern === 'off' && send(cmd),
    onFailure: (cause, reason) => void liveFailed(cause, reason),
    onUpdate: () => {
      renderLiveReadout()
      drawStage()
      if (!healthyReported && live?.healthy) {
        healthyReported = true
        void report('healthy')
      }
    },
    fallbackProblem,
    ...(params.get('webgl') === 'off' ? { webglDisabled: 'WebGL is turned off for this test (?webgl=off)' } : {}),
    ...(Number.isFinite(warm) && warm > 0 ? { warmupMs: warm } : {}),
  })
}

async function beginLive(lm: LiveManifest) {
  $('live-panel').hidden = kiosk
  $('chip-live').hidden = kiosk
  const health = state?.liveHealth
  dispatch({ type: 'start', ...(health?.blocked ? { blocked: `live start did not complete ${health.attempts} times (last: ${health.lastReason ?? 'no report'}); Retry live to try again` } : {}) })
  if (machine.phase === 'fallback') return enterFilm(0)
  await tryLive(lm)
}

/** Preflight a fresh live player while the film (or poster) keeps the screen; switch only on success. */
async function tryLive(lm: LiveManifest) {
  await report('attempt')
  live?.dispose()
  live = newLivePlayer(lm)
  live.slowMs = $<HTMLInputElement>('live-slow').checked ? 45 : 0
  // Size the canvas for preflight at the display size without showing it yet.
  liveCanvas.hidden = false
  liveCanvas.style.visibility = 'hidden'
  layoutStage()
  const result = await live.preflight()
  lastChecks = result.checks
  liveCanvas.style.visibility = ''
  if (!result.ok) {
    liveCanvas.hidden = true
    dispatch({ type: 'preflight-failed', reason: result.reason })
    await report('fallback', result.reason)
    live.dispose()
    live = null
    if (mode !== 'film' || video.paused) enterFilm(clock ? frame : 0)
    return
  }
  dispatch({ type: 'preflight-ok' })
  // The live scene takes the picture and the light together, continuing the film's frame.
  const from = mode === 'film' && !video.paused ? frame : 0
  mode = 'live'
  setFilmControls(false)
  video.pause()
  video.hidden = true
  lightEpoch = Math.max(lightEpoch, clock?.epoch ?? 0) + 1
  healthyReported = false
  live.start(lightEpoch, from)
  warn(null)
}

async function liveFailed(cause: string, reason: string) {
  if (!live || mode !== 'live') return
  const fade = live.currentVariant() !== live.defaultVariant
  dispatch({ type: 'failure', cause: cause as 'gpu', reason, fade })
  // A different variant fades to a dim neutral first: no Blue accent may reach the Gold film.
  if (fade) {
    await live.fadeOut(400)
    dispatch({ type: 'fade-done' })
  }
  const at = live.stop()
  void report('fallback', reason)
  enterFilm(at)
  warn(`Live playback stopped (${reason}). The approved film continues; use Retry live after fixing the cause.`)
}

/** The approved film takes the picture and the light at authored frame `at`. */
function enterFilm(at: number) {
  mode = 'film'
  setFilmControls(true)
  liveCanvas.hidden = true
  video.hidden = false
  if (clock) {
    clock.invalidate()
    clock.epoch = Math.max(clock.epoch, lightEpoch + 1)
    lightEpoch = clock.epoch
  }
  if (manifest) video.currentTime = (Math.max(0, at) + 0.5) / manifest.video.fps
  void video.play().catch(() => undefined)
  live?.dispose()
  live = null
  renderLiveReadout()
}

function renderLiveReadout() {
  const out = $('live-readout')
  const checks = $('live-checks')
  checks.replaceChildren(
    ...lastChecks.map((c) => {
      const li = document.createElement('li')
      li.textContent = `${c.ok ? '✓' : '✗'} ${c.name} · ${c.detail}`
      li.className = c.ok ? '' : 'fail'
      return li
    }),
  )
  const cur = live?.current
  const st = live?.stats
  out.dataset.phase = machine.phase
  out.dataset.mode = cur?.view.mode ?? 'idle'
  out.dataset.variant = cur?.variant ?? (state?.live?.defaultVariant ?? '')
  out.dataset.yaw = cur ? String(Math.round(cur.view.yawDeg * 10) / 10) : '0'
  out.dataset.frame = String(mode === 'live' ? (cur?.frame ?? 0) : frame)
  out.dataset.swaps = String(live?.input.swaps ?? 0)
  out.dataset.p95 = String(st?.p95 ?? 0)
  out.dataset.scale = String(st?.scale ?? 1)
  out.textContent = cur && st
    ? `frame ${cur.frame} · ${cur.view.mode} · ${cur.variant} · yaw ${cur.view.yawDeg.toFixed(1)}° · accent x ${cur.x.toFixed(2)} mix ${cur.mix.toFixed(3)}\nrender p50 ${st.p50} p95 ${st.p95} max ${st.maxMs.toFixed(1)} ms · scale ${st.scale} · missed ${st.missed} · ${st.backend}`
    : mode === 'film' ? `film · frame ${frame}` : ''
  const rows = live?.replay?.rows ?? []
  const body = $('live-rows').querySelector('tbody')!
  body.replaceChildren(
    ...rows.map((r) => {
      const tr = document.createElement('tr')
      tr.dataset.row = JSON.stringify(r)
      for (const v of [r.seq, r.tMs, r.state, r.variant, r.yawDeg.toFixed(1), r.changed ? '✓' : '', r.flare ? '✓' : '']) {
        const td = document.createElement('td')
        td.textContent = String(v)
        tr.append(td)
      }
      return tr
    }),
  )
  $('live-events').replaceChildren(
    ...(live?.events ?? []).map((t) => {
      const li = document.createElement('li')
      li.textContent = t
      return li
    }),
  )
  const r = live?.replay
  $<HTMLButtonElement>('live-step').disabled = !r || r.next >= r.trace.rows.length
  $<HTMLButtonElement>('live-all').disabled = !r || r.next >= r.trace.rows.length
  $<HTMLButtonElement>('live-endreplay').disabled = !r
  $<HTMLButtonElement>('live-play').disabled = !traceRaw || mode !== 'live'
}

let traceRaw: unknown = null

let retryTimer: ReturnType<typeof setTimeout> | undefined
video.addEventListener('error', () => {
  chip('chip-video', 'Video failed', 'error')
  warn('The video could not be played. Retrying in 3 s; the last valid selection is kept.')
  clearTimeout(retryTimer)
  retryTimer = setTimeout(() => {
    if (!manifest) return
    video.src = `/api/player/packages/${state?.active}/files/video.mp4?retry=${Date.now()}`
    void video.play().catch(() => undefined)
  }, 3000)
})
video.addEventListener('playing', () => {
  chip('chip-video', 'Playing', 'ok')
  playState = 'playing'
  $('play').textContent = 'Pause'
  sendFrame(true)
})
video.addEventListener('pause', () => {
  playState = 'paused'
  chip('chip-video', 'Paused', 'warn')
  $('play').textContent = 'Play'
  presentCurrent()
  sendFrame(true)
})
video.addEventListener('seeking', () => clock?.invalidate())
video.addEventListener('seeked', () => {
  clock?.invalidate()
  presentCurrent()
  sendFrame(true)
})

// ---------------------------------------------------------------- clock

function onPresented(mediaTime: number) {
  if (!clock) return
  if (stall.presented(performance.now())) {
    clock.invalidate() // resync after a stall
    if (!video.paused) playState = 'playing'
  }
  const p = clock.present(mediaTime)
  if (!p.changed) return
  frame = p.frame
  ;($<HTMLInputElement>('seek')).value = String(frame)
  $('clock').textContent = `frame ${frame} · ${(frame / (manifest?.video.fps ?? 30)).toFixed(2)} s · epoch ${p.epoch}`
  video.dataset.frame = String(frame)
  sendFrame(false)
  drawStage()
}

function presentCurrent() {
  if (!clock) return
  const p = clock.present(video.currentTime)
  frame = p.frame
  video.dataset.frame = String(frame)
  $('clock').textContent = `frame ${frame} · ${(frame / (manifest?.video.fps ?? 30)).toFixed(2)} s · epoch ${p.epoch}`
  drawStage()
}

if (typeof (video as { requestVideoFrameCallback?: unknown }).requestVideoFrameCallback === 'function') {
  const cb = (_now: number, meta: VideoFrameCallbackMetadata) => {
    onPresented(meta.mediaTime)
    video.requestVideoFrameCallback(cb)
  }
  video.requestVideoFrameCallback(cb)
} else {
  const loop = () => {
    if (!video.paused) onPresented(video.currentTime)
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}

setInterval(() => {
  if (stall.check(performance.now(), !video.paused && !video.ended)) {
    playState = 'stalled'
    chip('chip-video', 'Stalled', 'warn')
    sendFrame(true)
  }
  // Heartbeat while paused: repeat the stable state, never step the timeline.
  if (playState === 'paused') sendFrame(true)
}, 1000)

// ---------------------------------------------------------------- light output

function connect() {
  const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/player/ws`)
  ws = socket
  socket.addEventListener('open', () => socket.send(JSON.stringify({ type: 'claim' })))
  socket.addEventListener('message', (e) => {
    const msg = JSON.parse(String(e.data)) as { type: string; id?: string; status?: DeviceStatus; leds?: string; profile?: InstallationProfile; owner?: string }
    if (msg.type === 'hello') myId = msg.id ?? ''
    if (msg.type === 'owner') {
      owner = true
      $('takeover').hidden = true
      sendSettings()
      sendFrame(true)
    }
    if (msg.type === 'busy') {
      owner = false
      $('takeover').hidden = kiosk
      warn('Another window controls the lights. This window plays video only.')
    }
    if (msg.type === 'owner-changed' && msg.owner !== myId && owner) {
      owner = false
      $('takeover').hidden = kiosk
      warn('Another window took over the lights.')
    }
    if (msg.type === 'profile' && state && msg.profile) state.profile = msg.profile
    if (msg.status) renderStatus(msg.status)
    if (msg.type === 'sim' && msg.leds) drawSim(Uint8Array.from(atob(msg.leds), (c) => c.charCodeAt(0)))
  })
  socket.addEventListener('close', () => {
    owner = false
    chip('chip-output', 'Light service offline', 'error')
    setTimeout(connect, 1500) // the video is unaffected
  })
}

function send(msg: unknown) {
  if (ws?.readyState === WebSocket.OPEN && owner) ws.send(JSON.stringify(msg))
}

function sendSettings() {
  send({ type: 'settings', brightness: Number($<HTMLInputElement>('brightness').value) })
}

function sendFrame(force: boolean) {
  if (mode === 'live' || !clock || !track || pattern !== 'off') return
  if (!force && playState !== 'playing') return
  send({ type: 'frame', epoch: clock.epoch, seq: ++seq, frame, state: playState === 'stopped' ? 'paused' : playState })
}

function logicalFrame(): Uint8Array | null {
  if (pattern !== 'off') return testPattern(pattern, layout, patternStep)
  if (mode === 'live') return live?.logicalLight() ?? null
  if (!track || !manifest) return null
  const stride = manifest.lighting.zonesPerFrame * 3
  return track.subarray(frame * stride, (frame + 1) * stride)
}

setInterval(() => {
  if (pattern === 'off') return
  patternStep++
  send({ type: 'pattern', epoch: clock?.epoch ?? 0, seq: ++seq, pattern, step: patternStep })
  drawStage()
}, 120)

// ---------------------------------------------------------------- drawing

let screen: Rect = { x: 0, y: 0, w: 0, h: 0 }

function layoutStage() {
  if (kiosk) {
    live?.resize()
    return
  }
  const stage = $('stage')
  const dpr = window.devicePixelRatio || 1
  wall.width = Math.round(stage.clientWidth * dpr)
  wall.height = Math.round(stage.clientHeight * dpr)
  const aspect = manifest ? manifest.video.width / manifest.video.height : 9 / 16
  let h = stage.clientHeight * 0.78
  let w = h * aspect
  if (w > stage.clientWidth * 0.7) {
    w = stage.clientWidth * 0.7
    h = w / aspect
  }
  screen = { x: (stage.clientWidth - w) / 2, y: (stage.clientHeight - h) / 2, w, h }
  Object.assign(video.style, { left: `${screen.x}px`, top: `${screen.y}px`, width: `${w}px`, height: `${h}px` })
  Object.assign(liveCanvas.style, { left: `${screen.x}px`, top: `${screen.y}px`, width: `${w}px`, height: `${h}px` })
  live?.resize()
  drawStage()
}

function drawStage() {
  if (kiosk) return
  const ctx = wall.getContext('2d')
  if (!ctx) return
  const dpr = window.devicePixelRatio || 1
  const rgb = logicalFrame()
  drawWall(ctx, {
    width: wall.width,
    height: wall.height,
    screen: { x: screen.x * dpr, y: screen.y * dpr, w: screen.w * dpr, h: screen.h * dpr },
    bezel: Math.max(5, screen.w * 0.024) * dpr,
    layout,
    rgb: rgb ?? new Uint8Array(layout.reduce((a, b) => a + b, 0) * 3),
    // The simulated wall shows what the strip would show: nothing when output is stopped or failed.
    lightOn: !!rgb && state?.device.output !== 'stopped' && state?.device.output !== 'failed',
    showZones: false,
  })
}

/** Physical LEDs in LED order, placed at the canonical slot each one shows. */
function drawSim(leds: Uint8Array) {
  if (kiosk || !state) return
  const p = state.profile
  const n = leds.length / 3
  const ctx = simCanvas.getContext('2d')!
  const W = simCanvas.width
  const H = simCanvas.height
  ctx.fillStyle = '#0d0d0f'
  ctx.fillRect(0, 0, W, H)
  const portrait = (manifest?.video.height ?? 16) >= (manifest?.video.width ?? 9)
  const sh = H - 50
  const sw = portrait ? sh * 0.5625 : Math.min(W - 60, sh * 1.78)
  const rect = { x: (W - sw) / 2, y: 25, w: sw, h: sh }
  ctx.fillStyle = '#000'
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h)
  const zones = zonesFor(p.edgeCounts)
  const boost = 255 / Math.max(1, channelCap(p.brightnessCap))
  const pos = (i: number) => {
    const z = zones[slotForLed(p, i)]!
    const x = rect.x + z.x * rect.w + (z.x === 0 ? -9 : z.x === 1 ? 9 : 0)
    const y = rect.y + z.y * rect.h + (z.y === 0 ? -9 : z.y === 1 ? 9 : 0)
    return [x, y] as const
  }
  for (let i = 0; i < n; i++) {
    const [x, y] = pos(i)
    ctx.fillStyle = `rgb(${Math.min(255, leds[i * 3]! * boost)},${Math.min(255, leds[i * 3 + 1]! * boost)},${Math.min(255, leds[i * 3 + 2]! * boost)})`
    ctx.fillRect(x - 2, y - 2, 4, 4)
  }
  const [x0, y0] = pos(0)
  const [x1, y1] = pos(Math.min(n - 1, 6))
  ctx.strokeStyle = '#7ea8ff'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(x0, y0, 6, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x1, y1)
  ctx.stroke()
  ctx.fillStyle = '#9b9da6'
  ctx.font = '11px Segoe UI, sans-serif'
  ctx.fillText(`LED 0 · ${p.direction === 1 ? 'clockwise' : 'counter-clockwise'} · zero slot ${p.physicalZeroSlot}`, 8, H - 8)
  simCanvas.dataset.led0 = `${leds[0]},${leds[1]},${leds[2]}`
  simCanvas.dataset.bytes = String(leds.length)
}

function renderStatus(s: DeviceStatus) {
  if (state) state.device = s
  $('bytes').textContent = `${s.leds} LEDs · ${s.bytesPerFrame} bytes/frame · cap ${s.cap}`
  const out = s.output === 'failed' ? ['Light output failed', 'error'] : s.output === 'stopped' ? ['Output stopped', 'warn'] : [`Output ${s.mode === 'pattern' ? 'pattern' : 'running'}`, 'ok']
  chip('chip-output', out[0]!, out[1] as 'ok' | 'warn' | 'error')
  if (s.output === 'failed') warn(`Light output failed (${s.sender.lastError ?? 'transport error'}). The video continues. Fix the transport, then Resume output.`)
  const ddp = $('ddp-status')
  const p = s.physical
  if (p?.armed) {
    ddp.textContent = `ARMED → ${p.destination}${p.loopback ? ' (loopback rehearsal)' : ''} · frames ${p.sent} · packets ${p.packets} · failed ${p.failed}${p.lastError ? ` · ${p.lastError}` : ''}`
    ddp.className = 'small armed'
  } else {
    ddp.textContent = `Unarmed${p?.lastDisarm ? ` · last disarm: ${p.lastDisarm}` : ''}`
    ddp.className = 'small'
  }
  const stats = $('stats')
  stats.replaceChildren(
    ...[
      ['sent', s.sender.sent],
      ['replaced (newest wins)', s.sender.replaced],
      ['failed', s.sender.failed],
      ['dropped stale', s.dropped.stale],
      ['state', s.sender.state],
    ].flatMap(([k, v]) => {
      const dt = document.createElement('dt')
      dt.textContent = String(k)
      const dd = document.createElement('dd')
      dd.textContent = String(v)
      dd.dataset.stat = String(k)
      return [dt, dd]
    }),
  )
}

// ---------------------------------------------------------------- controls

// Transport controls drive the film only; the live scene keeps its own monotonic clock.
$('play').addEventListener('click', () => mode === 'film' && (video.paused ? void video.play() : video.pause()))
const stepBy = (d: number) => {
  if (!manifest || mode !== 'film') return
  video.pause()
  const n = manifest.video.frameCount
  const next = manifest.video.loop ? (((frame + d) % n) + n) % n : Math.max(0, Math.min(n - 1, frame + d))
  video.currentTime = (next + 0.5) / manifest.video.fps
}
$('back').addEventListener('click', () => stepBy(-1))
$('fwd').addEventListener('click', () => stepBy(1))
$<HTMLInputElement>('seek').addEventListener('input', (e) => {
  if (!manifest || mode !== 'film') return
  video.currentTime = (Number((e.target as HTMLInputElement).value) + 0.5) / manifest.video.fps
})
$('activate').addEventListener('click', async () => {
  const id = $<HTMLSelectElement>('packages').value
  const res = await post('/api/player/activate', { packageId: id })
  const body = (await res.json()) as { error?: string; issues?: string[] }
  if (!res.ok) {
    $('pkg-status').textContent = `${body.error}${body.issues?.length ? `: ${body.issues.join('; ')}` : ''}`
    return
  }
  location.reload()
})
$<HTMLSelectElement>('profile').addEventListener('change', async (e) => {
  await post('/api/player/profile', { id: (e.target as HTMLSelectElement).value })
  await loadState()
  if (clock && state) clock.setOffset(state.profile.offsetMs)
  sendFrame(true)
})
$<HTMLInputElement>('brightness').addEventListener('input', () => {
  sendSettings()
  sendFrame(true)
})
$<HTMLInputElement>('offset').addEventListener('change', (e) => {
  const ms = Math.max(-2000, Math.min(2000, Math.round(Number((e.target as HTMLInputElement).value) || 0)))
  clock?.setOffset(ms)
  presentCurrent()
  sendFrame(true)
})
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-pattern]')) {
  b.addEventListener('click', () => {
    pattern = b.dataset.pattern as typeof pattern
    patternStep = 0
    for (const o of document.querySelectorAll('[data-pattern]')) o.setAttribute('aria-pressed', String(o === b))
    clock?.invalidate()
    if (pattern === 'off') sendFrame(true)
    else send({ type: 'pattern', epoch: clock?.epoch ?? 0, seq: ++seq, pattern, step: 0 })
    drawStage()
  })
}
const inject = () => void post('/api/player/inject', { delayMs: Number($<HTMLSelectElement>('delay').value), fail: $<HTMLInputElement>('fail').checked })
$('delay').addEventListener('change', inject)
$('fail').addEventListener('change', inject)
$('stop').addEventListener('click', () => send({ type: 'stop' }))
$('resume').addEventListener('click', () => {
  send({ type: 'resume' })
  clock?.invalidate()
  setTimeout(() => sendFrame(true), 50)
})
$('takeover').addEventListener('click', () => ws?.send(JSON.stringify({ type: 'claim', takeover: true })))
async function ddpPost(path: string, body: unknown) {
  const res = await post(path, body)
  const json = (await res.json().catch(() => ({}))) as { error?: string }
  $('ddp-status').textContent = res.ok ? $('ddp-status').textContent : `Not done: ${json.error ?? res.status}`
  return res.ok
}
$('ddp-save').addEventListener('click', () => void ddpPost('/api/player/output', { host: $<HTMLInputElement>('ddp-host').value, port: Number($<HTMLInputElement>('ddp-port').value) }).then((ok) => ok && ($('ddp-status').textContent = 'Destination saved · unarmed')))
$('ddp-arm').addEventListener('click', () => void ddpPost('/api/player/output/arm', { confirm: $<HTMLInputElement>('ddp-confirm').checked }))
$('ddp-disarm').addEventListener('click', () => void ddpPost('/api/player/output/disarm', {}))
void fetch('/api/player/output')
  .then((r) => r.json())
  .then((o: { destination: { host: string; port: number } | null }) => {
    if (o.destination) {
      $<HTMLInputElement>('ddp-host').value = o.destination.host
      $<HTMLInputElement>('ddp-port').value = String(o.destination.port)
    }
  })
  .catch(() => undefined)

$('kiosk').addEventListener('click', () => {
  location.search = '?kiosk=1'
})

window.addEventListener('keydown', (e) => {
  // Operator exit from kiosk (documented in the operator guide).
  if (kiosk && e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'x') {
    e.preventDefault()
    location.search = ''
    return
  }
  if (kiosk) return
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
  if (e.key === ' ' && mode === 'film') {
    e.preventDefault()
    if (video.paused) void video.play()
    else video.pause()
  }
})
window.addEventListener('resize', layoutStage)

// ---------------------------------------------------------------- live operator controls
const liveLoadTrace = async (file: File) => {
  try {
    traceRaw = JSON.parse(await file.text())
  } catch {
    warn('The trace is not JSON.')
    return
  }
  const error = live?.loadTrace(traceRaw, file.name) ?? 'Live playback is not running'
  if (error) warn(error)
  renderLiveReadout()
}
$<HTMLInputElement>('live-trace').addEventListener('change', (e) => {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (f) void liveLoadTrace(f)
})
$('live-step').addEventListener('click', () => {
  live?.replayStep()
  refreshSoon()
})
$('live-all').addEventListener('click', () => {
  live?.replayAll()
  refreshSoon()
})
$('live-endreplay').addEventListener('click', () => {
  live?.endReplay()
  refreshSoon()
})
$('live-play').addEventListener('click', () => {
  const error = traceRaw ? live?.playTrace(traceRaw) : 'Load a trace first'
  if (error) warn(error)
  renderLiveReadout()
})
$('live-reset').addEventListener('click', () => {
  live?.resetInput()
  refreshSoon()
})
$('live-retry').addEventListener('click', async () => {
  if (machine.phase !== 'fallback' || !state?.live) return
  await post('/api/player/live/retry', {})
  dispatch({ type: 'retry' })
  await tryLive(state.live)
})
$('live-lose-gpu').addEventListener('click', () => {
  if (!live?.loseContext()) warn('No WebGL context to lose (no 3D in this scene, or not live).')
})
$<HTMLInputElement>('live-slow').addEventListener('change', (e) => {
  if (live) live.slowMs = (e.target as HTMLInputElement).checked ? 45 : 0
})
const injectAssets = () => void post('/api/player/inject-assets', { delayMs: Number($<HTMLSelectElement>('live-asset-delay').value), fail: $<HTMLInputElement>('live-asset-fail').checked })
$('live-asset-delay').addEventListener('change', injectAssets)
$('live-asset-fail').addEventListener('change', injectAssets)

// Read-only probes for automated checks and the performance sample (no control over output).
;(window as unknown as { __livePlayer: unknown }).__livePlayer = {
  phase: () => machine.phase,
  reason: () => machine.reason,
  mode: () => mode,
  stats: () => (live ? { ...live.stats } : null),
  current: () => (live?.current ? { frame: live.current.frame, variant: live.current.variant, mode: live.current.view.mode, yaw: live.current.view.yawDeg, x: live.current.x, mix: live.current.mix } : null),
  perf: () => live?.perfSummary() ?? null,
  probe: (w: number, h: number) => live?.probe(w, h) ?? '',
  probePixels: (w: number, h: number) => Array.from(live?.probePixels(w, h) ?? []),
  epoch: () => lightEpoch,
}

void (async () => {
  try {
    await loadState()
    await loadPackage()
  } catch (error) {
    chip('chip-video', 'Service unreachable', 'error')
    warn(`The local player service is not reachable: ${(error as Error).message}`)
  }
  connect()
})()
