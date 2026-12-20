// T10 · DDP transport against a UDP receiver on LOOPBACK ONLY. No physical
// controller is ever addressed. Run with `bun run test:transport`.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { InstallationProfile } from '../../src/core/profile.ts'
import { checkDestination, ddpPackets, DDP_TYPE_RGB8, nextSeq, parseDdp, type DdpPacket } from '../../src/devices/ddp.ts'
import { mapFrame, testPattern } from '../../src/lighting/mapping.ts'
import { startPlayerServer, type PlayerServer } from '../../src/server/player-server.ts'
import { PlayerStore } from '../../src/server/player-store.ts'

const LONG: InstallationProfile = {
  version: 1,
  id: 'loopback-1000',
  transport: 'ddp',
  edgeCounts: [180, 320, 180, 320],
  physicalZeroSlot: 999,
  direction: -1,
  brightnessCap: 0.25,
  gains: [1, 1, 1],
  offsetMs: 0,
}
const SIM: InstallationProfile = { ...LONG, id: 'sim-100', transport: 'simulator', edgeCounts: [18, 32, 18, 32], physicalZeroSlot: 0, direction: 1 }

import { loopbackReceiver, type Receiver } from '../ddp-receiver.ts'

const until = async (cond: () => boolean, ms = 2000) => {
  const end = Date.now() + ms
  while (!cond() && Date.now() < end) await Bun.sleep(10)
  return cond()
}

// ---------------------------------------------------------------- packet format

describe('DDP packets (loopback)', () => {
  test('one 100-LED frame is one packet with the documented header', () => {
    const frame = Uint8Array.from({ length: 300 }, (_, i) => i % 256)
    const { packets, lastSeq } = ddpPackets(frame, 7)
    expect(packets).toHaveLength(1)
    const p = packets[0]!
    expect([...p.subarray(0, 10)]).toEqual([0x41, 7, 0x0b, 1, 0, 0, 0, 0, 0x01, 0x2c])
    expect(parseDdp(p)).toMatchObject({ version: 1, push: true, seq: 7, type: DDP_TYPE_RGB8, id: 1, offset: 0, length: 300 })
    expect([...p.subarray(10, 16)]).toEqual([0, 1, 2, 3, 4, 5]) // channel order unchanged: R, G, B per LED
    expect(lastSeq).toBe(7)
  })

  test('a long strip forces several packets: byte offsets, order, per-packet sequence, PUSH only on the last', () => {
    const frame = new Uint8Array(3000).map((_, i) => (i * 7) % 256)
    const { packets, lastSeq } = ddpPackets(frame, 14)
    const parsed = packets.map(parseDdp)
    expect(parsed.map((p) => [p.offset, p.length, p.push, p.seq])).toEqual([
      [0, 1440, false, 14],
      [1440, 1440, false, 15],
      [2880, 120, true, 1], // sequence wraps 15 → 1, never 0
    ])
    expect(lastSeq).toBe(1)
    const rebuilt = new Uint8Array(3000)
    for (const p of parsed) rebuilt.set(p.data, p.offset)
    expect(rebuilt).toEqual(frame)
    expect(nextSeq(15)).toBe(1)
  })

  test('destinations are validated strictly', () => {
    expect(checkDestination({ host: '192.168.1.50' })).toEqual({ ok: true, destination: { host: '192.168.1.50', port: 4048 } })
    for (const bad of [{ host: 'wled.local' }, { host: '255.255.255.255' }, { host: '239.1.1.1' }, { host: '192.168.1.255' }, { host: '0.0.0.0' }, { host: '10.0.0.300' }, { host: '10.0.0.5', port: 70000 }, {}]) {
      expect(checkDestination(bad).ok).toBe(false)
    }
  })
})

// ---------------------------------------------------------------- through the player service

describe('armed DDP output through the player service (loopback)', () => {
  let dir = ''
  let rx: Receiver
  let s: PlayerServer
  const H = { 'x-immersive-client': 'studio', 'content-type': 'application/json' }
  const post = (path: string, body: unknown, headers: Record<string, string> = H) => fetch(`${s.url}${path.slice(1)}`, { method: 'POST', headers, body: JSON.stringify(body) })
  const socket = (): Promise<{ ws: WebSocket; next: (t: string) => Promise<any> }> =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${s.port}/api/player/ws`, { headers: { origin: `http://127.0.0.1:${s.port}` } } as unknown as string[])
      const msgs: any[] = []
      const waiters: { t: string; r: (m: any) => void }[] = []
      ws.addEventListener('message', (e) => {
        const m = JSON.parse(String(e.data))
        const w = waiters.find((x) => x.t === m.type)
        if (w) {
          waiters.splice(waiters.indexOf(w), 1)
          w.r(m)
        } else msgs.push(m)
      })
      ws.addEventListener('open', () =>
        resolve({
          ws,
          next: (t) => {
            const i = msgs.findIndex((m) => m.type === t)
            if (i >= 0) return Promise.resolve(msgs.splice(i, 1)[0])
            return new Promise((r) => waiters.push({ t, r }))
          },
        }),
      )
      ws.addEventListener('error', () => reject(new Error('socket refused')))
    })
  const pattern = (ws: WebSocket, seq: number, kind = 'edges') => ws.send(JSON.stringify({ type: 'pattern', epoch: 1, seq, pattern: kind, step: seq }))

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'immersive transport test '))
    const store = new PlayerStore(join(dir, 'player'))
    await store.init()
    await store.installProfile(SIM)
    await store.installProfile(LONG)
    await store.selectProfile('sim-100')
    rx = await loopbackReceiver()
    s = await startPlayerServer({ playerRoot: join(dir, 'player'), port: 0, mode: 'test', armExpiryMs: 700 })
  })
  afterAll(async () => {
    await s.stop()
    rx.close()
    rmSync(dir, { recursive: true, force: true })
  })

  test('output starts unarmed: frames never leave the machine', async () => {
    const c = await socket()
    c.ws.send(JSON.stringify({ type: 'claim' }))
    await c.next('owner')
    for (let i = 1; i <= 5; i++) pattern(c.ws, i)
    await Bun.sleep(150)
    expect(rx.packets).toHaveLength(0)
    expect(((await (await fetch(`${s.url}api/player/output`)).json()) as any).physical.armed).toBe(false)
    c.ws.close()
    await Bun.sleep(100)
  })

  test('arming is refused without confirmation, a DDP profile, a valid destination and a controlling window', async () => {
    expect((await post('/api/player/output', { host: 'wled.local' })).status).toBe(422)
    expect((await post('/api/player/output', { host: '255.255.255.255' })).status).toBe(422)
    expect((await post('/api/player/output/arm', { confirm: true })).status).toBe(409) // simulation profile
    expect((await post('/api/player/profile', { id: 'loopback-1000' })).status).toBe(200)
    expect((await post('/api/player/output/arm', { confirm: true })).status).toBe(409) // no destination yet
    expect((await post('/api/player/output', { host: '127.0.0.1', port: rx.port })).status).toBe(200)
    expect((await post('/api/player/output/arm', { confirm: true })).status).toBe(409) // no controlling window
    const c = await socket()
    c.ws.send(JSON.stringify({ type: 'claim' }))
    await c.next('owner')
    expect((await post('/api/player/output/arm', {})).status).toBe(400) // no confirmation
    expect((await post('/api/player/output/arm', { confirm: true }, { 'content-type': 'application/json' })).status).toBe(403) // missing write header
    c.ws.close()
    await Bun.sleep(100)
  })

  test('armed: the loopback receiver gets exactly the mapped, capped bytes in ordered multipart frames', async () => {
    const c = await socket()
    c.ws.send(JSON.stringify({ type: 'claim' }))
    await c.next('owner')
    const armed = await post('/api/player/output/arm', { confirm: true })
    expect(armed.status).toBe(200)
    expect(((await armed.json()) as any).physical).toMatchObject({ armed: true, loopback: true, destination: `127.0.0.1:${rx.port}` })
    for (let i = 1; i <= 4; i++) {
      pattern(c.ws, i, i % 2 ? 'edges' : 'travel')
      await Bun.sleep(40)
    }
    expect(await until(() => rx.frames().length >= 4)).toBe(true)
    const frames = rx.frames()
    expect(frames[0]!.length).toBe(3000)
    // Byte-exact against an independent mapping of the same pattern.
    expect(frames[0]).toEqual(mapFrame(testPattern('edges', LONG.edgeCounts, 1), LONG.edgeCounts, LONG, 1))
    expect([...frames[0]!.subarray(0, 3)]).toEqual([63, 63, 63]) // LED 0 = slot 999 = left edge, white at the cap
    expect(Math.max(...frames.flatMap((f) => [...f]))).toBeLessThanOrEqual(63)
    // Every frame: three packets in offset order, PUSH only on the last; sequence advances per packet.
    const per = rx.packets.slice(0, 12)
    expect(per.map((p) => p.offset)).toEqual([0, 1440, 2880, 0, 1440, 2880, 0, 1440, 2880, 0, 1440, 2880])
    expect(per.map((p) => p.push)).toEqual([false, false, true, false, false, true, false, false, true, false, false, true])
    for (let i = 1; i < per.length; i++) expect(per[i]!.seq).toBe(nextSeq(per[i - 1]!.seq))
    expect(per.every((p) => p.seq >= 1 && p.seq <= 15 && p.type === 0x0b && p.id === 1 && p.version === 1)).toBe(true)

    // Stop: a blackout frame reaches the receiver.
    c.ws.send(JSON.stringify({ type: 'stop' }))
    expect(await until(() => rx.frames().at(-1)!.every((b) => b === 0))).toBe(true)
    c.ws.send(JSON.stringify({ type: 'resume' }))

    // A second window cannot take over silently; an explicit takeover disarms (and blacks out).
    const other = await socket()
    other.ws.send(JSON.stringify({ type: 'claim' }))
    expect((await other.next('busy')).type).toBe('busy')
    const before = rx.packets.length
    other.ws.send(JSON.stringify({ type: 'claim', takeover: true }))
    await other.next('owner')
    expect(await until(() => rx.packets.length > before && rx.frames().at(-1)!.every((b) => b === 0))).toBe(true)
    const st = (await (await fetch(`${s.url}api/player/output`)).json()) as any
    expect(st.physical).toEqual({ armed: false, lastDisarm: 'another window took over' })
    // Frames from the new owner stay local until it arms again.
    const count = rx.packets.length
    pattern(other.ws, 50)
    await Bun.sleep(150)
    expect(rx.packets.length).toBe(count)
    c.ws.close()
    other.ws.close()
    await Bun.sleep(100)
  })

  test('the session expires when frames stop, with a blackout', async () => {
    const c = await socket()
    c.ws.send(JSON.stringify({ type: 'claim' }))
    await c.next('owner')
    expect((await post('/api/player/output/arm', { confirm: true })).status).toBe(200)
    pattern(c.ws, 1)
    expect(await until(() => rx.frames().at(-1)!.some((b) => b > 0))).toBe(true)
    // No more frames: the 700 ms test expiry disarms and blacks out.
    expect(await until(() => rx.frames().at(-1)!.every((b) => b === 0), 3000)).toBe(true)
    const st = (await (await fetch(`${s.url}api/player/output`)).json()) as any
    expect(st.physical).toEqual({ armed: false, lastDisarm: 'the session expired (no frames)' })
    // Closing the controlling window also disarms.
    expect((await post('/api/player/output/arm', { confirm: true })).status).toBe(200)
    c.ws.close()
    expect(await until(() => !s.hub.armed, 2000)).toBe(true)
  })
})
