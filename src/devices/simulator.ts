// Local simulated receiver: accepts mapped frames like a controller would and
// keeps the newest one for the operator's simulator view. Supports controlled
// failure injection (delay, failure) for recovery tests. Never sends packets.
import type { FrameMeta, LightSink } from './sender.ts'

export type Injection = { delayMs: number; fail: boolean }

export class SimulatedReceiver implements LightSink {
  readonly name = 'simulator'
  injection: Injection = { delayMs: 0, fail: false }
  received = 0
  last: { bytes: Uint8Array; meta: FrameMeta; at: number } | null = null
  private listeners = new Set<(bytes: Uint8Array, meta: FrameMeta) => void>()

  async send(bytes: Uint8Array, meta: FrameMeta): Promise<void> {
    const { delayMs, fail } = this.injection
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs))
    if (fail) throw new Error('simulated transport failure')
    this.received++
    this.last = { bytes: new Uint8Array(bytes), meta, at: Date.now() }
    for (const l of this.listeners) l(this.last.bytes, meta)
  }

  onFrame(listener: (bytes: Uint8Array, meta: FrameMeta) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
