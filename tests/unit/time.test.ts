import { describe, expect, test } from 'bun:test'
import { PlaybackClock } from '../../src/core/clock.ts'
import { formatTimecode, frameAtSeconds } from '../../src/core/time.ts'

const loop = { fps: 30, frameCount: 360, loop: true }
const clamp = { ...loop, loop: false }

describe('exact numerical checks', () => {
  test.each([
    [0, 0],
    [4, 120],
    [6, 180],
    [11.99, 359],
    [12, 0],
  ])('%p s → frame %p', (seconds, frame) => expect(frameAtSeconds(seconds, loop)).toBe(frame))

  test('offsets select later or earlier samples', () => {
    expect(frameAtSeconds(6, loop, 100)).toBe(183)
    expect(frameAtSeconds(6, loop, -100)).toBe(177)
  })

  test('negative time wraps or clamps', () => {
    expect(frameAtSeconds(0, loop, -100)).toBe(357)
    expect(frameAtSeconds(0, clamp, -100)).toBe(0)
    expect(frameAtSeconds(13, clamp)).toBe(359)
  })

  test('100 loops plus 4 seconds is frame 120 without drift', () => {
    expect(frameAtSeconds(100 * 12 + 4, loop)).toBe(120)
    const clock = new PlaybackClock(loop)
    clock.play(1000)
    expect(clock.frameAt(1000 + (100 * 12 + 4) * 1000)).toBe(120)
  })

  test('timecode', () => {
    expect(formatTimecode(180, 30)).toBe('0:06.00')
    expect(formatTimecode(359, 30)).toBe('0:11.29')
  })
})

describe('preview clock', () => {
  test('stepping, seeking backward and direct seek agree', () => {
    const clock = new PlaybackClock(loop)
    for (let i = 0; i < 120; i++) clock.step(1, 0)
    expect(clock.frameAt(0)).toBe(120)
    clock.seek(300, 0)
    clock.seek(120, 0)
    expect(clock.frameAt(50_000)).toBe(120) // paused: time does not move it
  })

  test('play, pause and loop seam', () => {
    const clock = new PlaybackClock(loop)
    clock.seek(359, 0)
    clock.play(0)
    expect(clock.frameAt(1000 / 30 + 0.01)).toBe(0)
    expect(clock.pause(2000)).toBe(59)
    expect(clock.frameAt(9000)).toBe(59)
    expect(clock.step(-60, 9000)).toBe(359)
  })

  test('non-looping playback stops on the last frame', () => {
    const clock = new PlaybackClock(clamp)
    clock.play(0)
    expect(clock.frameAt(20_000)).toBe(359)
    expect(clock.playing).toBe(false)
  })
})
