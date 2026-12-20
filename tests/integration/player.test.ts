// T08/T09 against a real player service: packages are moved to a separate
// folder with no campaign sources, installed, activated, served with ranges,
// and drive the simulated receiver over the same-origin WebSocket.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { findBrowser } from '../../src/build/browser.ts'
import { closeCaptureBrowser } from '../../src/build/capture.ts'
import { buildPackage, type BuildResult } from '../../src/build/pipeline.ts'
import { readSourceDirectory } from '../../src/server/examples.ts'
import { startPlayerServer, type PlayerServer } from '../../src/server/player-server.ts'
import { PlayerStore } from '../../src/server/player-store.ts'
import { resolveTool } from '../../src/server/tools.ts'

const ROOT = resolve(import.meta.dir, '../..')
const ready = !('error' in (await resolveTool('ffmpeg'))) && !('error' in (await resolveTool('ffprobe'))) && !!findBrowser()
if (!ready) console.warn('player tests SKIPPED: FFmpeg/ffprobe or Edge/Chrome not available to build the test packages')

let dir = ''
let transfer = ''
let playerRoot = ''
const built: BuildResult[] = []
const H = { host: '127.0.0.1', 'x-immersive-client': 'studio', 'content-type': 'application/json' }
const T = 120_000

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'immersive player test '))
  if (!ready) return
  const ws = join(dir, 'studio workspace')
  const documents = await readSourceDirectory(join(ROOT, 'tests/fixtures/mini'))
  for (const mode of ['hybrid', 'cinematic'] as const) {
    built.push(await buildPackage({ documents, assetRoot: join(ROOT, 'tests/fixtures/mini'), sourceId: 'mini-aurel', revision: 1 }, { appRoot: ROOT, workspaceRoot: ws, mode, quality: 'draft' }))
  }
  await closeCaptureBrowser()
  // "Move" the packages to a separate folder with no sources, then remove the studio workspace.
  transfer = join(dir, 'usb transfer')
  mkdirSync(transfer)
  for (const b of built) cpSync(b.packageDir, join(transfer, b.packageId), { recursive: true })
  rmSync(ws, { recursive: true, force: true })
  playerRoot = join(dir, 'display player')
}, T)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

async function freshStore() {
  const store = new PlayerStore(playerRoot)
  await store.init()
  if ((await store.profiles()).length === 0) {
    for (const f of ['virtual-100', 'reversed-200']) await store.installProfile(JSON.parse(readFileSync(join(ROOT, 'examples/profiles', `${f}.json`), 'utf8')))
    await store.selectProfile('virtual-100')
  }
  return store
}

const start = () => startPlayerServer({ playerRoot, port: 0, mode: 'test' })
const get = (s: PlayerServer, path: string, headers: Record<string, string> = {}) => fetch(`${s.url.slice(0, -1)}${path}`, { headers })
const postJson = (s: PlayerServer, path: string, body: unknown, headers: Record<string, string> = H) => fetch(`${s.url.slice(0, -1)}${path}`, { method: 'POST', headers, body: JSON.stringify(body) })

function socket(s: PlayerServer, origin = `http://127.0.0.1:${s.port}`): Promise<{ ws: WebSocket; messages: any[]; next: (type: string) => Promise<any> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/api/player/ws`, { headers: { origin } } as unknown as string[])
    const messages: any[] = []
    const waiters: { type: string; resolve: (m: any) => void }[] = []
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data))
      messages.push(m)
      for (const w of waiters.filter((x) => x.type === m.type)) {
        waiters.splice(waiters.indexOf(w), 1)
        w.resolve(m)
      }
    })
    ws.addEventListener('open', () =>
      resolve({
        ws,
        messages,
        next: (type) => {
          const hit = messages.find((m) => m.type === type && !m.__seen)
          if (hit) {
            hit.__seen = true
            return Promise.resolve(hit)
          }
          return new Promise((r) => waiters.push({ type, resolve: r }))
        },
      }),
    )
    ws.addEventListener('error', () => reject(new Error('socket refused')))
  })
}

describe.skipIf(!ready)('player store and service', () => {
  let s: PlayerServer
  const [A, B] = [0, 1]

  test(
    'install from a folder with only the package, then activate; no sources are needed',
    async () => {
      expect(readdirSync(transfer).length).toBe(2)
      const store = await freshStore()
      const a = await store.install(join(transfer, built[A]!.packageId))
      const b = await store.install(join(transfer, built[B]!.packageId))
      await store.activate(a)
      expect(store.active).toBe(a)
      expect(b).toBe(built[B]!.packageId)
      s = await start()
      const state = (await (await get(s, '/api/player/state')).json()) as any
      expect(state.active).toBe(a)
      expect(state.manifest.video.frameCount).toBe(30)
      expect(state.profile.id).toBe('virtual-100')
      expect(state.packages).toHaveLength(2)
    },
    T,
  )

  test('media is served with byte ranges; only named members are reachable', async () => {
    const id = built[A]!.packageId
    const r = await get(s, `/api/player/packages/${id}/files/video.mp4`, { range: 'bytes=10-19' })
    expect(r.status).toBe(206)
    expect((await r.arrayBuffer()).byteLength).toBe(10)
    expect((await get(s, `/api/player/packages/${id}/files/..%2F..%2Factive.json`)).status).toBe(404)
    expect((await get(s, `/api/player/packages/${id}/files/notes.txt`)).status).toBe(404)
    expect((await postJson(s, '/api/player/activate', { packageId: id }, { host: '127.0.0.1', 'content-type': 'application/json' })).status).toBe(403)
  })

  test('a corrupt video or truncated lighting is refused and the last valid selection stays active', async () => {
    const idB = built[B]!.packageId
    const pkg = join(playerRoot, 'packages', idB)
    const video = readFileSync(join(pkg, 'video.mp4'))
    const corrupt = Buffer.from(video)
    corrupt[corrupt.length >> 1] = corrupt[corrupt.length >> 1]! ^ 0xff
    writeFileSync(join(pkg, 'video.mp4'), corrupt)
    let res = await postJson(s, '/api/player/activate', { packageId: idB })
    expect(res.status).toBe(422)
    expect(((await res.json()) as any).issues.join()).toContain('video.mp4 does not match its SHA-256')
    writeFileSync(join(pkg, 'video.mp4'), video)
    const light = readFileSync(join(pkg, 'lighting.rgb'))
    writeFileSync(join(pkg, 'lighting.rgb'), light.subarray(0, light.length - 3))
    res = await postJson(s, '/api/player/activate', { packageId: idB })
    expect(res.status).toBe(422)
    expect(((await (await get(s, '/api/player/state')).json()) as any).active).toBe(built[A]!.packageId)
    writeFileSync(join(pkg, 'lighting.rgb'), light)
    res = await postJson(s, '/api/player/activate', { packageId: idB })
    expect(res.status).toBe(200)
  })

  test(
    'restart keeps the active package; a missing active package recovers to the last valid one',
    async () => {
      await s.stop()
      s = await start()
      expect(s.store.active).toBe(built[B]!.packageId)
      await s.stop()
      rmSync(join(playerRoot, 'packages', built[B]!.packageId), { recursive: true, force: true })
      s = await start()
      expect(s.store.active).toBe(built[A]!.packageId)
      expect(s.recovery.notes.join()).toContain('Recovered to the last valid package')
      // A damaged pointer starts without guessing, and the service still runs.
      await s.stop()
      writeFileSync(join(playerRoot, 'active.json'), '{ broken')
      s = await start()
      expect(s.store.active).toBeNull()
      expect(s.recovery.notes[0]).toContain('active.json was damaged')
      expect((await postJson(s, '/api/player/activate', { packageId: built[A]!.packageId })).status).toBe(200)
      expect(s.store.profileId).toBe('virtual-100') // the device profile survives a damaged package pointer
    },
    T,
  )

  test('one window owns the lights; frames map to the profile; stale epochs are dropped', async () => {
    expect(s.store.profileId).toBe('virtual-100')
    await s.stop()
    s = await start() // reload the track for the active package
    const one = await socket(s)
    const two = await socket(s)
    one.ws.send(JSON.stringify({ type: 'claim' }))
    expect((await one.next('owner')).type).toBe('owner')
    two.ws.send(JSON.stringify({ type: 'claim' }))
    expect((await two.next('busy')).type).toBe('busy')
    one.ws.send(JSON.stringify({ type: 'frame', epoch: 5, seq: 1, frame: 15, state: 'playing' }))
    await Bun.sleep(80)
    expect(s.receiver.last!.bytes.length).toBe(300)
    expect(s.receiver.last!.meta.frame).toBe(15)
    one.ws.send(JSON.stringify({ type: 'frame', epoch: 4, seq: 9, frame: 3, state: 'playing' }))
    two.ws.send(JSON.stringify({ type: 'frame', epoch: 9, seq: 1, frame: 4, state: 'playing' }))
    await Bun.sleep(80)
    expect(s.receiver.last!.meta.frame).toBe(15)
    expect(s.hub.status().dropped).toMatchObject({ stale: 1, notOwner: 1 })
    // Switching profile changes the byte count from the same track.
    expect((await postJson(s, '/api/player/profile', { id: 'reversed-200' })).status).toBe(200)
    one.ws.send(JSON.stringify({ type: 'frame', epoch: 6, seq: 1, frame: 15, state: 'playing' }))
    await Bun.sleep(80)
    expect(s.receiver.last!.bytes.length).toBe(600)
    expect(Math.max(...s.receiver.last!.bytes)).toBeLessThanOrEqual(63)
    // Closing the owner blacks out.
    one.ws.close()
    await Bun.sleep(150)
    expect([...s.receiver.last!.bytes].every((b) => b === 0)).toBe(true)
    expect(s.hub.status().owner).toBeNull()
    two.ws.close()
  })

  test('foreign or missing origins cannot open the light socket', async () => {
    await expect(socket(s, 'https://evil.example')).rejects.toThrow('socket refused')
    const res = await fetch(`${s.url}api/player/ws`, { headers: { upgrade: 'websocket', connection: 'Upgrade', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13' } })
    expect(res.status).toBe(403)
  })

  test('a slow or failing transport never queues and never slows the service', async () => {
    const c = await socket(s)
    c.ws.send(JSON.stringify({ type: 'claim' }))
    await c.next('owner')
    await postJson(s, '/api/player/inject', { delayMs: 250, fail: false })
    for (let i = 1; i <= 60; i++) c.ws.send(JSON.stringify({ type: 'frame', epoch: 20, seq: i, frame: i % 30, state: 'playing' }))
    const t0 = performance.now()
    expect((await get(s, '/api/health')).ok).toBe(true)
    expect(performance.now() - t0).toBeLessThan(150)
    await Bun.sleep(700)
    const st = s.hub.status().sender
    expect(st.maxWaiting).toBe(1)
    expect(st.replaced).toBeGreaterThan(40)
    expect(s.receiver.last!.meta.seq).toBe(60) // the newest frame wins
    await postJson(s, '/api/player/inject', { delayMs: 0, fail: true })
    for (let i = 61; i <= 75; i++) {
      c.ws.send(JSON.stringify({ type: 'frame', epoch: 20, seq: i, frame: i % 30, state: 'playing' }))
      await Bun.sleep(10)
    }
    await Bun.sleep(100)
    expect(s.hub.status().output).toBe('failed')
    await postJson(s, '/api/player/inject', { delayMs: 0, fail: false })
    c.ws.send(JSON.stringify({ type: 'resume' }))
    c.ws.send(JSON.stringify({ type: 'frame', epoch: 21, seq: 1, frame: 7, state: 'playing' }))
    await Bun.sleep(100)
    expect(s.hub.status().output).toBe('running')
    expect(s.receiver.last!.meta.frame).toBe(7)
    c.ws.close()
    await s.stop()
    expect(existsSync(join(playerRoot, 'active.json'))).toBe(true)
  }, T)
})
