import { describe, expect, test } from 'bun:test'
import { loadProfile, type InstallationProfile } from '../../src/core/profile.ts'
import { compileCinematicTrack } from '../../src/lighting/cues.ts'
import { channelCap, mapFrame, mapToLeds, resampleEdges, slotForLed, testPattern } from '../../src/lighting/mapping.ts'
import { DeviceHub } from '../../src/devices/hub.ts'
import { LatestFrameSender, type LightSink } from '../../src/devices/sender.ts'
import { SimulatedReceiver } from '../../src/devices/simulator.ts'
import { EpochGate, MediaLightClock, StallMonitor } from '../../src/player/media-clock.ts'
import { aurel, readExample } from '../fixtures.ts'

const profile = (rel: string): InstallationProfile => {
  const r = loadProfile(readExample(rel))
  if (!r.ok) throw new Error(r.errors.join('\n'))
  return r.profile
}
const v100 = profile('examples/profiles/virtual-100.json')
const r200 = profile('examples/profiles/reversed-200.json')
const layout = [18, 32, 18, 32] as const
const rgb = (b: Uint8Array, i: number) => [b[i * 3]!, b[i * 3 + 1]!, b[i * 3 + 2]!]

describe('installation profiles', () => {
  test('both reference profiles validate; bad ones are refused with the field', () => {
    expect(v100.id).toBe('virtual-100')
    expect(r200.direction).toBe(-1)
    const bad = loadProfile({ ...(readExample('examples/profiles/virtual-100.json') as object), physicalZeroSlot: 100, transport: 'artnet' })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.errors.join()).toContain('transport')
    const zero = loadProfile({ ...(readExample('examples/profiles/virtual-100.json') as object), physicalZeroSlot: 100 })
    expect(zero.ok ? [] : zero.errors).toContain('profile · physicalZeroSlot must be less than the total LED count')
    expect(loadProfile({ ...(readExample('examples/profiles/virtual-100.json') as object), address: '192.168.0.10' }).ok).toBe(false)
  })
})

describe('physical mapping', () => {
  const track = compileCinematicTrack(aurel().lighting, { markers: aurel().markers, frameCount: 360, loop: true })
  const frame180 = track.subarray(180 * 300, 181 * 300)

  test('100 and 200 simulated LEDs give 300 and 600 bytes per frame from one track', () => {
    expect(mapFrame(frame180, layout, v100, 1).length).toBe(300)
    expect(mapFrame(frame180, layout, r200, 1).length).toBe(600)
  })

  test('in the reversed profile LED 0 reads canonical slot 199 and the last LED reads slot 0', () => {
    expect(slotForLed(r200, 0)).toBe(199)
    expect(slotForLed(r200, 1)).toBe(198)
    expect(slotForLed(r200, 199)).toBe(0)
    expect(slotForLed(v100, 0)).toBe(0)
  })

  test('full white at unit gain and brightness with a 0.25 ceiling never exceeds 63', () => {
    expect(channelCap(0.25)).toBe(63)
    const white = new Uint8Array(300).fill(255)
    const out = mapFrame(white, layout, v100, 1)
    expect(Math.max(...out)).toBe(63)
    const hot = mapToLeds(new Uint8Array(300).fill(255), { ...v100, gains: [4, 4, 4] }, 1)
    expect(Math.max(...hot)).toBe(63) // gains cannot bypass the cap
  })

  test('four solid edges keep their corners in both profiles', () => {
    const edges = testPattern('edges', layout, 0)
    const phys = resampleEdges(edges, layout, r200.edgeCounts)
    // Canonical physical slots: top 0–35 red, right 36–99 green, bottom 100–135 blue, left 136–199 white.
    expect(rgb(phys, 35)).toEqual([255, 0, 0])
    expect(rgb(phys, 36)).toEqual([0, 255, 0])
    expect(rgb(phys, 135)).toEqual([0, 0, 255])
    expect(rgb(phys, 136)).toEqual([255, 255, 255])
    const leds = mapFrame(edges, layout, r200, 1)
    expect(rgb(leds, 0)).toEqual([63, 63, 63]) // LED 0 = slot 199 = left edge (white)
    expect(rgb(leds, 64)).toEqual([0, 0, 63]) // slot 135 = bottom (blue)
    expect(rgb(leds, 199)).toEqual([63, 0, 0]) // slot 0 = top (red)
    const forward = mapFrame(edges, layout, v100, 1)
    expect(rgb(forward, 0)).toEqual([63, 0, 0])
    expect(rgb(forward, 99)).toEqual([63, 63, 63])
  })

  test('a travelling point moves forward in one profile and backward in the reversed one', () => {
    const lit = (p: InstallationProfile, step: number) => {
      const out = mapFrame(testPattern('travel', layout, step), layout, p, 1)
      let best = 0
      for (let i = 1; i < out.length / 3; i++) if (out[i * 3]! > out[best * 3]!) best = i
      return best
    }
    expect(lit(v100, 10)).toBeGreaterThan(lit(v100, 5))
    expect(lit(r200, 10)).toBeLessThan(lit(r200, 5))
  })

  test('edges never smear across a corner when resampling', () => {
    const edges = testPattern('edges', layout, 0)
    const up = resampleEdges(edges, layout, [36, 64, 36, 64])
    for (const slot of [0, 35]) expect(rgb(up, slot)).toEqual([255, 0, 0])
    for (const slot of [36, 99]) expect(rgb(up, slot)).toEqual([0, 255, 0])
  })
})

describe('media clock', () => {
  const timing = { fps: 30, frameCount: 360, loop: true }

  test('light follows the presented media time, skips missed frames and applies the offset', () => {
    const c = new MediaLightClock(timing)
    expect(c.present(6).frame).toBe(180)
    expect(c.present(6.5).frame).toBe(195) // a dropped callback skips frames, no backlog
    c.setOffset(100)
    expect(c.present(6).frame).toBe(183)
    c.setOffset(-100)
    expect(c.present(6).frame).toBe(177)
  })

  test('loop, seek and offset changes start a new epoch', () => {
    const c = new MediaLightClock(timing)
    const a = c.present(11.9)
    const b = c.present(0.05) // looped
    expect(b.wrapped).toBe(true)
    expect(b.epoch).toBe(a.epoch + 1)
    c.invalidate() // seek
    expect(c.present(4).epoch).toBe(b.epoch + 1)
    expect(c.present(4).changed).toBe(false)
  })

  test('100 loops plus 4 seconds is frame 120', () => {
    expect(new MediaLightClock(timing).present(1204).frame).toBe(120)
  })

  test('stall detection and recovery', () => {
    const m = new StallMonitor(1500)
    m.presented(1000)
    expect(m.check(2000, true)).toBe(false)
    expect(m.check(2600, true)).toBe(true)
    expect(m.check(5000, false)).toBe(false)
    expect(m.presented(5100)).toBe(true) // resumed
  })

  test('the epoch gate drops stale epochs and old sequence numbers', () => {
    const g = new EpochGate()
    expect(g.accept(1, 5)).toBe(true)
    expect(g.accept(1, 5)).toBe(false)
    expect(g.accept(1, 4)).toBe(false)
    expect(g.accept(2, 0)).toBe(true)
    expect(g.accept(1, 99)).toBe(false)
  })
})

describe('transport', () => {
  test('a slow sink never builds a queue and the newest frame always wins', async () => {
    let calls = 0
    const slow: LightSink = { name: 'slow', send: () => new Promise((r) => setTimeout(() => (calls++, r()), 30)) }
    const sender = new LatestFrameSender(slow)
    const t0 = performance.now()
    for (let i = 0; i < 100; i++) sender.submit(new Uint8Array([i]), { epoch: 0, seq: i, frame: i })
    expect(performance.now() - t0).toBeLessThan(50) // submit never blocks the player
    await new Promise((r) => setTimeout(r, 150))
    expect(sender.stats.maxWaiting).toBe(1)
    expect(sender.stats.sent).toBe(2) // the first and the newest, nothing in between
    expect(sender.stats.lastSent!.seq).toBe(99)
    expect(sender.stats.replaced).toBe(98)
    expect(calls).toBe(2)
  })

  test('a failing sink stops after a few attempts and never blocks', async () => {
    const sim = new SimulatedReceiver()
    sim.injection = { delayMs: 0, fail: true }
    const sender = new LatestFrameSender(sim, { failLimit: 3 })
    for (let i = 0; i < 10; i++) {
      sender.submit(new Uint8Array(3), { epoch: 0, seq: i, frame: i })
      await new Promise((r) => setTimeout(r, 2))
    }
    expect(sender.stats.state).toBe('failed')
    expect(sender.stats.failed).toBe(3)
    sim.injection.fail = false
    sender.reset()
    sender.submit(new Uint8Array(3), { epoch: 0, seq: 20, frame: 1 })
    await new Promise((r) => setTimeout(r, 5))
    expect(sim.received).toBe(1)
  })
})

describe('device hub', () => {
  const track = compileCinematicTrack(aurel().lighting, { markers: aurel().markers, frameCount: 360, loop: true })
  const setup = (p = v100) => {
    const sim = new SimulatedReceiver()
    const hub = new DeviceHub(sim, p)
    hub.setTrack({ packageId: 'pkg', bytes: track, layout, frames: 360 })
    return { sim, hub }
  }
  const tick = () => new Promise((r) => setTimeout(r, 5))

  test('one owner; a second window needs an explicit takeover', async () => {
    const { hub } = setup()
    expect(await hub.handle('a', { type: 'claim' })).toEqual({ type: 'owner' })
    expect(await hub.handle('b', { type: 'claim' })).toEqual({ type: 'busy' })
    await hub.handle('b', { type: 'frame', epoch: 1, seq: 1, frame: 10, state: 'playing' })
    expect(hub.status().dropped.notOwner).toBe(1)
    expect(await hub.handle('b', { type: 'claim', takeover: true })).toEqual({ type: 'owner' })
  })

  test('frames map through the profile; stale and invalid messages are dropped', async () => {
    const { hub, sim } = setup(r200)
    await hub.handle('a', { type: 'claim' })
    await hub.handle('a', { type: 'frame', epoch: 3, seq: 1, frame: 180, state: 'playing' })
    await tick()
    expect(sim.last!.bytes.length).toBe(600)
    expect(sim.last!.meta.frame).toBe(180)
    await hub.handle('a', { type: 'frame', epoch: 2, seq: 9, frame: 10, state: 'playing' }) // stale epoch
    await hub.handle('a', { type: 'frame', epoch: 3, seq: 1, frame: 11, state: 'playing' }) // old seq
    await hub.handle('a', { type: 'frame', epoch: 3, seq: 2, frame: 999, state: 'playing' }) // out of range
    await hub.handle('a', { type: 'frame', epoch: 3, seq: 3, frame: -1, state: 'playing' }) // invalid
    await hub.handle('a', { type: 'frame', epoch: 3, seq: 4, frame: 12, state: 'playing', extra: 1 }) // unknown field
    await tick()
    expect(sim.last!.meta.frame).toBe(180)
    expect(hub.status().dropped).toEqual({ stale: 2, invalid: 3, notOwner: 0 })
  })

  test('stall dims, stop blacks out, resume continues; the cap always holds', async () => {
    const { hub, sim } = setup()
    await hub.handle('a', { type: 'claim' })
    await hub.handle('a', { type: 'pattern', epoch: 1, seq: 1, pattern: 'edges', step: 0 })
    await tick()
    expect(Math.max(...sim.last!.bytes)).toBe(63)
    await hub.handle('a', { type: 'frame', epoch: 2, seq: 1, frame: 180, state: 'playing' })
    await tick()
    const bright = sim.last!.bytes.reduce((a, b) => a + b, 0)
    await hub.handle('a', { type: 'frame', epoch: 2, seq: 2, frame: 180, state: 'stalled' })
    await tick()
    expect(sim.last!.bytes.reduce((a, b) => a + b, 0)).toBeLessThan(bright * 0.5)
    expect(await hub.handle('a', { type: 'stop' })).toEqual({ type: 'stopped' })
    expect([...sim.last!.bytes].every((b) => b === 0)).toBe(true)
    await hub.handle('a', { type: 'frame', epoch: 2, seq: 3, frame: 180, state: 'playing' })
    await tick()
    expect([...sim.last!.bytes].every((b) => b === 0)).toBe(true) // stays stopped
    await hub.handle('a', { type: 'resume' })
    await hub.handle('a', { type: 'frame', epoch: 4, seq: 1, frame: 180, state: 'playing' })
    await tick()
    expect(sim.last!.bytes.reduce((a, b) => a + b, 0)).toBe(bright)
    expect(hub.status().output).toBe('running')
  })

  test('releasing the owner blacks out the output', async () => {
    const { hub, sim } = setup()
    await hub.handle('a', { type: 'claim' })
    await hub.handle('a', { type: 'frame', epoch: 1, seq: 1, frame: 200, state: 'playing' })
    await tick()
    await hub.release('a')
    expect([...sim.last!.bytes].every((b) => b === 0)).toBe(true)
    expect(hub.status().owner).toBeNull()
    // A reloaded window claims again and the light comes back.
    await hub.handle('b', { type: 'claim' })
    await hub.handle('b', { type: 'frame', epoch: 1, seq: 1, frame: 200, state: 'playing' })
    await tick()
    expect(sim.last!.bytes.some((b) => b > 0)).toBe(true)
    expect(hub.status().output).toBe('running')
  })
})
