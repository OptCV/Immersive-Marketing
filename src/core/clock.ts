// Editable-preview clock: one monotonic origin plus an explicit seek frame.
// The caller supplies `nowMs` (e.g. performance.now()) so the clock stays pure
// and testable. Elapsed time is always measured from the origin, never
// accumulated per tick, so long sessions do not drift.
import { normalizeFrame, type Timing } from './time.ts'

export type ClockState = { playing: boolean; originMs: number; originFrame: number }

export class PlaybackClock {
  private state: ClockState = { playing: false, originMs: 0, originFrame: 0 }

  constructor(private timing: Timing) {}

  setTiming(timing: Timing, nowMs: number): void {
    const frame = this.frameAt(nowMs)
    this.timing = timing
    this.state = { ...this.state, originMs: nowMs, originFrame: normalizeFrame(frame, timing) }
  }

  get playing(): boolean {
    return this.state.playing
  }

  frameAt(nowMs: number): number {
    const { playing, originMs, originFrame } = this.state
    if (!playing) return originFrame
    const elapsedFrames = Math.floor(((nowMs - originMs) * this.timing.fps) / 1000 + 0.0001)
    const raw = originFrame + elapsedFrames
    if (!this.timing.loop && raw >= this.timing.frameCount - 1) {
      // A non-looping source stops on its last frame.
      this.state = { playing: false, originMs: nowMs, originFrame: this.timing.frameCount - 1 }
      return this.state.originFrame
    }
    return normalizeFrame(raw, this.timing)
  }

  play(nowMs: number): void {
    if (this.state.playing) return
    let originFrame = this.state.originFrame
    if (!this.timing.loop && originFrame >= this.timing.frameCount - 1) originFrame = 0
    this.state = { playing: true, originMs: nowMs, originFrame }
  }

  pause(nowMs: number): number {
    const frame = this.frameAt(nowMs)
    this.state = { playing: false, originMs: nowMs, originFrame: frame }
    return frame
  }

  seek(frame: number, nowMs: number): number {
    const f = normalizeFrame(frame, this.timing)
    this.state = { ...this.state, originMs: nowMs, originFrame: f }
    return f
  }

  step(delta: number, nowMs: number): number {
    const current = this.pause(nowMs)
    return this.seek(current + delta, nowMs)
  }
}
