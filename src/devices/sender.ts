// Newest-frame-only sender. The player submits mapped frames; at most one frame
// is in flight and at most one waits (each newer frame replaces the waiting one).
// A slow or failing sink therefore can never build a queue or block playback.
export type FrameMeta = { epoch: number; seq: number; frame: number }

export interface LightSink {
  readonly name: string
  send(bytes: Uint8Array, meta: FrameMeta): Promise<void>
}

export type SenderState = 'idle' | 'sending' | 'failed' | 'stopped'

export type SenderStats = {
  state: SenderState
  submitted: number
  sent: number
  replaced: number
  failed: number
  consecutiveFailures: number
  maxWaiting: number
  lastError?: string
  lastSent?: FrameMeta
}

export class LatestFrameSender {
  private waiting: { bytes: Uint8Array; meta: FrameMeta } | null = null
  private inFlight = false
  private idle: Promise<void> = Promise.resolve()
  readonly stats: SenderStats = { state: 'idle', submitted: 0, sent: 0, replaced: 0, failed: 0, consecutiveFailures: 0, maxWaiting: 0 }

  constructor(
    private sink: LightSink,
    private opts: { failLimit?: number; onChange?: (s: SenderStats) => void } = {},
  ) {}

  /** Never blocks: returns immediately. */
  submit(bytes: Uint8Array, meta: FrameMeta): void {
    if (this.stats.state === 'stopped' || this.stats.state === 'failed') return
    this.stats.submitted++
    if (this.waiting) this.stats.replaced++
    this.waiting = { bytes, meta }
    this.stats.maxWaiting = Math.max(this.stats.maxWaiting, 1)
    if (!this.inFlight) this.idle = this.pump()
  }

  private async pump(): Promise<void> {
    this.inFlight = true
    this.stats.state = 'sending'
    try {
      while (this.waiting && this.stats.state === 'sending') {
        const next = this.waiting
        this.waiting = null
        try {
          await this.sink.send(next.bytes, next.meta)
          this.stats.sent++
          this.stats.consecutiveFailures = 0
          this.stats.lastSent = next.meta
        } catch (error) {
          this.stats.failed++
          this.stats.consecutiveFailures++
          this.stats.lastError = (error as Error).message
          if (this.stats.consecutiveFailures >= (this.opts.failLimit ?? 5)) {
            // Stop trying: the player keeps the video going and shows an operator warning.
            this.stats.state = 'failed'
            this.waiting = null
          }
        }
        this.opts.onChange?.(this.stats)
      }
    } finally {
      this.inFlight = false
      if (this.stats.state === 'sending') this.stats.state = 'idle'
      this.opts.onChange?.(this.stats)
    }
  }

  /** Clear a failure (operator action) so frames flow again. */
  reset(): void {
    if (this.stats.state === 'failed' || this.stats.state === 'stopped') this.stats.state = 'idle'
    this.stats.consecutiveFailures = 0
    delete this.stats.lastError
  }

  /** Stop: drop anything waiting, let the in-flight send settle (bounded), then send a best-effort blackout. */
  async stop(blackout: Uint8Array, meta: FrameMeta, waitMs = 1000): Promise<void> {
    this.stats.state = 'stopped'
    this.waiting = null
    await Promise.race([this.idle, new Promise((r) => setTimeout(r, waitMs))])
    try {
      await Promise.race([this.sink.send(blackout, meta), new Promise((_, reject) => setTimeout(() => reject(new Error('blackout timed out')), waitMs))])
    } catch {
      // Best effort: the controller's own fallback applies.
    }
    this.opts.onChange?.(this.stats)
  }
}
