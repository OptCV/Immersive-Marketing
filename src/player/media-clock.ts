// Package playback clock (docs/LIGHTING.md, "Three clocks"). The video stays on
// its own timeline; the light follows the *presented* media timestamp. Missed
// frames are skipped, never queued. Any discontinuity (seek, loop, source
// switch, offset change, restart, resync after a stall) starts a new epoch so
// late messages from the previous one are ignored downstream. Pure.
import { frameAtSeconds, type Timing } from '../core/time.ts'

export type PlaybackState = 'playing' | 'paused' | 'stalled' | 'stopped'

export type Presented = { epoch: number; frame: number; changed: boolean; wrapped: boolean }

export class MediaLightClock {
  epoch = 0
  private lastMedia = -1
  private lastFrame = -1

  constructor(
    private timing: Timing,
    private offsetMs = 0,
  ) {}

  get offset(): number {
    return this.offsetMs
  }

  /** New source or restart. */
  reset(timing: Timing, offsetMs = this.offsetMs): void {
    this.timing = timing
    this.offsetMs = offsetMs
    this.invalidate()
  }

  setOffset(ms: number): void {
    this.offsetMs = ms
    this.invalidate()
  }

  /** Seek, stall resync or any other discontinuity. */
  invalidate(): void {
    this.epoch++
    this.lastMedia = -1
    this.lastFrame = -1
  }

  /** Called with each presented frame's media time (requestVideoFrameCallback `mediaTime`, or `currentTime`). */
  present(mediaTime: number): Presented {
    let wrapped = false
    if (this.lastMedia >= 0 && mediaTime + 0.001 < this.lastMedia) {
      // Time went backwards without a seek: the video looped.
      this.epoch++
      wrapped = true
    }
    this.lastMedia = mediaTime
    const frame = frameAtSeconds(Math.max(0, mediaTime), this.timing, this.offsetMs)
    const changed = frame !== this.lastFrame || wrapped
    this.lastFrame = frame
    return { epoch: this.epoch, frame, changed, wrapped }
  }
}

/** Detects a stall: playing, but no new frame presented for `thresholdMs`. */
export class StallMonitor {
  private lastPresentAt = 0
  stalled = false

  constructor(private thresholdMs = 1500) {}

  presented(now: number): boolean {
    this.lastPresentAt = now
    const resumed = this.stalled
    this.stalled = false
    return resumed
  }

  /** Returns true when a stall starts. */
  check(now: number, playing: boolean): boolean {
    if (!playing || this.lastPresentAt === 0) return false
    if (!this.stalled && now - this.lastPresentAt > this.thresholdMs) {
      this.stalled = true
      return true
    }
    return false
  }
}

/** Monotonic per-epoch message filter used by the device hub: drops stale epochs and old sequence numbers. */
export class EpochGate {
  private epoch = -1
  private seq = -1

  accept(epoch: number, seq: number): boolean {
    if (epoch < this.epoch) return false
    if (epoch > this.epoch) {
      this.epoch = epoch
      this.seq = seq
      return true
    }
    if (seq <= this.seq) return false
    this.seq = seq
    return true
  }

  reset(): void {
    this.epoch = -1
    this.seq = -1
  }
}
