// T17/T18 service side: the player store installs, verifies and serves a live
// edition; the device hub mixes the per-variant base with the bounded accent
// exactly as the shared pure functions do; stale, foreign and oversize input is
// refused; the start-health guard bounds restart loops.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { findBrowser } from '../../src/build/browser.ts'
import { closeCaptureBrowser } from '../../src/build/capture.ts'
import { buildLiveEdition } from '../../src/build/live.ts'
import type { BuildResult } from '../../src/build/pipeline.ts'
import { LIVE_EXPIRY_MS, STALL_DIM } from '../../src/devices/hub.ts'
import type { InstallationProfile } from '../../src/core/profile.ts'
import { applyAccent } from '../../src/lighting/accent.ts'
import { mapFrame } from '../../src/lighting/mapping.ts'
import { PlayerStore } from '../../src/server/player-store.ts'
import { startPlayerServer, type PlayerServer } from '../../src/server/player-server.ts'
import { resolveTool } from '../../src/server/tools.ts'
import { liveSource } from '../live-fixture.ts'

const ROOT = resolve(import.meta.dir, '../..')
const ready = !('error' in (await resolveTool('ffmpeg'))) && !('error' in (await resolveTool('ffprobe'))) && !!findBrowser()
if (!ready) console.warn('live player tests SKIPPED: FFmpeg/ffprobe or Edge/Chrome not available')
const H = { 'content-type': 'application/json', 'x-immersive-client': 'studio' }
const T = 180_000

let dir = ''
let built: BuildResult
let transfer = ''
let playerRoot = ''
const profile = (id: string) => JSON.parse(readFileSync(join(ROOT, 'examples/profiles', `${id}.json`), 'utf8')) as InstallationProfile

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'immersive live player '))
  if (!ready) return
  built = await buildLiveEdition(await liveSource(), { appRoot: ROOT, workspaceRoot: join(dir, 'ws'), mode: 'cinematic', quality: 'draft' })
  transfer = join(dir, 'usb stick', 'edition')
  cpSync(built.live!.dir, transfer, { recursive: true })
  rmSync(join(dir, 'ws'), { recursive: true, force: true })
  playerRoot = join(dir, 'display player')
  const store = new PlayerStore(playerRoot)
  await store.init()
  for (const f of ['virtual-100', 'reversed-200']) await store.installProfile(profile(f))
  await store.selectProfile('virtual-100')
}, T)
afterAll(async () => {
  await closeCaptureBrowser()
  rmSync(dir, { recursive: true, force: true })
})

function socket(s: PlayerServer): Promise<{ ws: WebSocket; send: (m: unknown) => void; owner: Promise<void> }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/api/player/ws`, { headers: { origin: `http://127.0.0.1:${s.port}` } } as unknown as string[])
    let isOwner!: () => void
    const owner = new Promise<void>((r) => (isOwner = r))
    ws.addEventListener('message', (e) => {
      if (JSON.parse(String(e.data)).type === 'owner') isOwner()
    })
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'claim' }))
      resolve({ ws, send: (m) => ws.send(JSON.stringify(m)), owner })
    })
  })
}

describe.skipIf(!ready)('T17 · the player store and service with a live edition', () => {
  test('installs from a transferred copy, lists it as live and serves its fallback film and listed runtime members only', async () => {
    const store = new PlayerStore(playerRoot)
    await store.init()
    const id = await store.install(transfer)
    expect(id).toBe(built.live!.packageId)
    await store.activate(id)
    const listed = (await store.list()).find((p) => p.packageId === id)!
    expect(listed.edition).toBe('live')
    expect((await store.manifest(id))?.packageId).toBe(built.packageId) // the fallback film's v1 manifest
    expect(store.filePath(id, 'video.mp4')).toContain(join(id, 'fallback', 'video.mp4'))
    expect(await store.runtimePath(id, 'runtime/scene.json')).toBeTruthy()
    expect(await store.runtimePath(id, 'runtime/../live-manifest.json')).toBeNull()
    expect(await store.runtimePath(id, 'runtime/assets/other.glb')).toBeNull()
    expect(await store.runtimePath(id, 'fallback/video.mp4')).toBeNull()
  })

  test('a damaged copy is refused at activation and the current edition stays active', async () => {
    const store = new PlayerStore(playerRoot)
    await store.init()
    const id = store.active!
    const damaged = join(playerRoot, 'packages', id, 'runtime', 'lighting', 'blue.rgb')
    const original = readFileSync(damaged)
    writeFileSync(damaged, original.subarray(1))
    await expect(store.activate(id)).rejects.toThrow('failed verification')
    expect(store.active).toBe(id)
    writeFileSync(damaged, original)
    await expect(store.activate(id)).resolves.toBeTruthy()
  })

  test('runtime route, state and the start-health guard (attempts accumulate, a healthy run or an operator retry clears them)', async () => {
    const s = await startPlayerServer({ playerRoot, port: 0, mode: 'test' })
    try {
      const base = s.url.slice(0, -1)
      const id = s.store.active!
      expect((await fetch(`${base}/api/player/packages/${id}/runtime/scene.json`)).status).toBe(200)
      expect((await fetch(`${base}/api/player/packages/${id}/runtime/..%2Flive-manifest.json`)).status).toBe(404)
      expect((await fetch(`${base}/api/player/packages/${id}/files/manifest.json`)).status).toBe(200)
      const state = (await (await fetch(`${base}/api/player/state`)).json()) as { edition: string; live: { packageId: string }; liveHealth: { attempts: number; blocked: boolean } }
      expect(state.edition).toBe('live')
      expect(state.liveHealth).toMatchObject({ attempts: 0, blocked: false })
      const report = (event: string, packageId = id) => fetch(`${base}/api/player/live/report`, { method: 'POST', headers: H, body: JSON.stringify({ packageId, event, reason: 'test' }) })
      for (let i = 0; i < 3; i++) expect((await report('attempt')).status).toBe(200)
      expect(((await (await report('fallback')).json()) as { health: { blocked: boolean } }).health.blocked).toBe(true)
      expect((await report('attempt', 'someone-else')).status).toBe(409)
      expect((await fetch(`${base}/api/player/live/report`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(403)
      await fetch(`${base}/api/player/live/retry`, { method: 'POST', headers: H, body: '{}' })
      expect(((await (await fetch(`${base}/api/player/state`)).json()) as { liveHealth: { attempts: number } }).liveHealth.attempts).toBe(0)
      await report('attempt')
      await report('healthy')
      expect(((await (await fetch(`${base}/api/player/state`)).json()) as { liveHealth: { attempts: number } }).liveHealth.attempts).toBe(0)
    } finally {
      await s.stop()
    }
  })
})

describe.skipIf(!ready)('T18 · live light through the existing safe device path', () => {
  test('base + accent from the shared function, mapped once; refusals; expiry dims; a newer film epoch wins', async () => {
    const s = await startPlayerServer({ playerRoot, port: 0, mode: 'test' })
    const lm = (await s.store.liveManifest(s.store.active!))!
    const accent = JSON.parse(readFileSync(join(transfer, 'runtime/lighting/accent.json'), 'utf8')) as { maxMix: number; falloff: number; colors: Record<string, string> }
    const stride = lm.lighting.zonesPerFrame * 3
    const track = (k: string) => new Uint8Array(readFileSync(join(transfer, lm.lighting.tracks[k]!)))
    const want = (k: string, f: number, x: number, mix: number, p: InstallationProfile, level = 1) =>
      mapFrame(applyAccent(track(k).slice(f * stride, (f + 1) * stride), lm.lighting.edges, x, Math.min(mix, accent.maxMix), accent.colors[k]!, accent.falloff), lm.lighting.edges, p, level)
    const live = (o: Record<string, unknown>) => ({ type: 'live', v: 1, packageId: lm.packageId, epoch: 3, seq: 1, frame: 12, variant: 'gold', accent: { x: 0.2, mix: 0.2 }, level: 1, state: 'playing', ...o })
    const last = () => Buffer.from(s.receiver.last!.bytes)
    try {
      const c = await socket(s)
      await c.owner
      c.send(live({}))
      await Bun.sleep(80)
      expect(last().equals(Buffer.from(want('gold', 12, 0.2, 0.2, profile('virtual-100'))))).toBe(true)
      expect(s.hub.status()).toMatchObject({ mode: 'live', live: { variant: 'gold', frame: 12, x: 0.2, mix: 0.2 } })
      // Blue: its own base track and approved colour; the browser never sends a colour.
      c.send(live({ seq: 2, variant: 'blue', accent: { x: 0.9, mix: 0.3 } }))
      await Bun.sleep(80)
      expect(last().equals(Buffer.from(want('blue', 12, 0.9, 0.3, profile('virtual-100'))))).toBe(true)
      // Refusals: an unknown variant, another package, a frame past the end, an extra field (a colour), an older sequence.
      const before = s.receiver.received
      c.send(live({ seq: 3, variant: 'red' }))
      c.send(live({ seq: 4, packageId: 'other-package' }))
      c.send(live({ seq: 5, frame: 9999 }))
      c.send({ ...live({ seq: 6 }), color: '#FF0000' })
      c.send(live({ seq: 1 }))
      await Bun.sleep(80)
      expect(s.receiver.received).toBe(before)
      expect(s.hub.status().live!.rejectedVariants).toBe(1)
      expect(s.hub.status().dropped.invalid).toBeGreaterThanOrEqual(4)
      expect(s.hub.status().dropped.stale).toBeGreaterThanOrEqual(1)
      // A mix above the approved maximum is clamped, never passed through.
      const clamped = s.hub.status().live!.clamped
      c.send(live({ seq: 7, accent: { x: 0.5, mix: 1 } }))
      await Bun.sleep(80)
      expect(s.hub.status().live!.mix).toBe(accent.maxMix)
      expect(s.hub.status().live!.clamped).toBe(clamped + 1)
      expect(last().equals(Buffer.from(want('gold', 12, 0.5, accent.maxMix, profile('virtual-100'))))).toBe(true)
      // The other installation profile: same state, its own mapping and one ceiling.
      await fetch(`${s.url}api/player/profile`, { method: 'POST', headers: H, body: JSON.stringify({ id: 'reversed-200' }) })
      c.send(live({ epoch: 4, seq: 1, accent: { x: 0.1, mix: 0.35 } }))
      await Bun.sleep(80)
      const rev = want('gold', 12, 0.1, 0.35, profile('reversed-200'))
      expect(last().equals(Buffer.from(rev))).toBe(true)
      expect(Math.max(...last())).toBeLessThanOrEqual(63)
      // Abandoned: no command for longer than the expiry → base light dimmed, no accent (no flash).
      await Bun.sleep(LIVE_EXPIRY_MS + 700)
      expect(s.hub.status().live!.expired).toBe(true)
      expect(last().equals(Buffer.from(want('gold', 12, 0.5, 0, profile('reversed-200'), STALL_DIM)))).toBe(true)
      // Fallback: the film's frame command in a newer epoch uses the approved film track; older live commands are dropped.
      c.send({ type: 'frame', epoch: 9, seq: 1, frame: 20, state: 'playing' })
      await Bun.sleep(80)
      const film = new Uint8Array(readFileSync(join(transfer, 'fallback/lighting.rgb')))
      expect(last().equals(Buffer.from(mapFrame(film.slice(20 * stride, 21 * stride), lm.lighting.edges, profile('reversed-200'), 1)))).toBe(true)
      c.send(live({ epoch: 8, seq: 50, variant: 'blue' }))
      await Bun.sleep(80)
      expect(s.hub.status().mode).toBe('track')
      expect(s.receiver.last!.meta.epoch).toBe(9)
      c.ws.close()
      await Bun.sleep(150)
      expect([...s.receiver.last!.bytes].every((b) => b === 0)).toBe(true)
    } finally {
      await fetch(`${s.url}api/player/profile`, { method: 'POST', headers: H, body: JSON.stringify({ id: 'virtual-100' }) })
      await s.stop()
    }
  }, 20_000)
})
