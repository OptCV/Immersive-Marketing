// Bridges the pure PlaybackClock to the browser frame loop. The store holds
// the integer frame; drawing subscribes to it separately.
import { PlaybackClock } from '../core/clock.ts'
import type { Timing } from '../core/time.ts'
import { store } from './store.ts'

class Playback {
  private clock: PlaybackClock | null = null
  private timing: Timing | null = null
  private raf = 0

  attach(timing: Timing) {
    this.timing = timing
    const now = performance.now()
    if (!this.clock) this.clock = new PlaybackClock({ ...timing, loop: store.get().loopPlayback })
    this.clock.setTiming({ ...timing, loop: store.get().loopPlayback }, now)
    this.clock.seek(store.get().frame, now)
    if (!this.raf) this.raf = requestAnimationFrame(this.tick)
  }

  private tick = () => {
    this.raf = requestAnimationFrame(this.tick)
    if (!this.clock) return
    const s = store.get()
    if (!s.playing) return
    const frame = this.clock.frameAt(performance.now())
    store.set({ frame, playing: this.clock.playing })
  }

  play() {
    if (!this.clock) return
    this.clock.play(performance.now())
    store.set({ playing: true, frame: this.clock.frameAt(performance.now()) })
  }

  pause() {
    if (!this.clock) return
    store.set({ playing: false, frame: this.clock.pause(performance.now()) })
  }

  toggle() {
    if (store.get().playing) this.pause()
    else this.play()
  }

  seek(frame: number) {
    if (!this.clock) return
    store.set({ frame: this.clock.seek(Math.round(frame), performance.now()) })
  }

  /** Steps pause playback first: arrows step one frame while paused. */
  step(delta: number) {
    if (!this.clock) return
    store.set({ playing: false, frame: this.clock.step(delta, performance.now()) })
  }

  /** Home: pause and return to frame 0. */
  home() {
    if (!this.clock) return
    this.clock.pause(performance.now())
    store.set({ playing: false, frame: this.clock.seek(0, performance.now()) })
  }

  setLoop(loop: boolean) {
    store.set({ loopPlayback: loop })
    if (this.clock && this.timing) this.clock.setTiming({ ...this.timing, loop }, performance.now())
  }
}

export const playback = new Playback()
