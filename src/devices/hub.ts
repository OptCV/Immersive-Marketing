// Device hub: owns the light output session for one player. It validates player
// messages, drops stale epochs and old sequence numbers, selects the logical
// frame from the validated track (or a calibration pattern), maps it through
// the installation profile and hands it to the newest-frame-only sender.
// It never advances its own animation clock.
import { z } from 'zod'
import type { InstallationProfile } from '../core/profile.ts'
import { blackFrame, mapFrame, testPattern } from '../lighting/mapping.ts'
import type { EdgeLayout } from '../lighting/layout.ts'
import { EpochGate } from '../player/media-clock.ts'
import { LatestFrameSender, type LightSink, type SenderStats } from './sender.ts'

export const clientMessage = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('claim'), takeover: z.boolean().optional() }),
  z.strictObject({
    type: z.literal('frame'),
    epoch: z.number().int().min(0),
    seq: z.number().int().min(0),
    frame: z.number().int().min(0),
    state: z.enum(['playing', 'paused', 'stalled']),
  }),
  z.strictObject({ type: z.literal('pattern'), epoch: z.number().int().min(0), seq: z.number().int().min(0), pattern: z.enum(['edges', 'travel']), step: z.number().int() }),
  z.strictObject({ type: z.literal('settings'), brightness: z.number().min(0).max(1) }),
  z.strictObject({ type: z.literal('stop') }),
  z.strictObject({ type: z.literal('resume') }),
])
export type ClientMessage = z.infer<typeof clientMessage>

export type Track = { packageId: string; bytes: Uint8Array; layout: EdgeLayout; frames: number }

/** Dim level for stalls (conservative, never a flash). */
export const STALL_DIM = 0.3

/** An armed physical sink (DDP). Opt-in, one at a time, disarmed on any doubt. */
export type PhysicalSink = LightSink & { destination: { host: string; port: number }; close(): void; packetsSent: number }

export type PhysicalStatus =
  | { armed: false; lastDisarm: string | null }
  | { armed: true; destination: string; loopback: boolean; since: number; lastFrameAt: number; state: string; sent: number; failed: number; packets: number; lastError?: string }

export type HubStatus = {
  owner: string | null
  profileId: string
  leds: number
  bytesPerFrame: number
  brightness: number
  cap: number
  packageId: string | null
  output: 'running' | 'stopped' | 'failed'
  mode: 'track' | 'pattern' | 'idle'
  dropped: { stale: number; invalid: number; notOwner: number }
  sender: SenderStats
  physical: PhysicalStatus
}

export class DeviceHub {
  private owner: string | null = null
  private gate = new EpochGate()
  private sender: LatestFrameSender
  private track: Track | null = null
  private brightness = 1
  private stopped = false
  private mode: HubStatus['mode'] = 'idle'
  private dropped = { stale: 0, invalid: 0, notOwner: 0 }
  private physical: { sink: PhysicalSink; sender: LatestFrameSender; since: number; lastFrameAt: number } | null = null
  private lastDisarm: string | null = null

  constructor(
    private sink: LightSink,
    private profile: InstallationProfile,
  ) {
    this.sender = new LatestFrameSender(sink)
  }

  setTrack(track: Track | null): void {
    if (track && track.bytes.length !== track.frames * track.layout.reduce((a, b) => a + b, 0) * 3) throw new Error('lighting track length does not match its declaration')
    this.track = track
    this.gate.reset()
  }

  setProfile(profile: InstallationProfile): void {
    this.profile = profile
    this.gate.reset()
  }

  get leds(): number {
    return this.profile.edgeCounts.reduce((a, b) => a + b, 0)
  }

  /** One controlling window at a time; a second one needs an explicit takeover. */
  claim(clientId: string, takeover = false): 'owner' | 'busy' {
    if (this.owner && this.owner !== clientId && !takeover) return 'busy'
    const newSession = this.owner !== clientId
    // A takeover never inherits armed physical output: the new window must arm again.
    if (newSession && this.owner && this.physical) void this.disarm('another window took over')
    this.owner = clientId
    this.gate.reset()
    if (newSession) {
      // A new owning window (e.g. a reloaded kiosk) starts a fresh, running session.
      this.stopped = false
      this.sender.reset()
    }
    return 'owner'
  }

  async release(clientId: string): Promise<void> {
    if (this.owner !== clientId) return
    this.owner = null
    await this.blackout()
    await this.disarm('the controlling window closed')
  }

  /** Returns a reply for the client, if any. Never throws for bad input. */
  async handle(clientId: string, raw: unknown): Promise<{ type: string; [k: string]: unknown } | null> {
    const parsed = clientMessage.safeParse(raw)
    if (!parsed.success) {
      this.dropped.invalid++
      return { type: 'error', message: 'invalid message' }
    }
    const msg = parsed.data
    if (msg.type === 'claim') {
      const result = this.claim(clientId, msg.takeover)
      return { type: result === 'owner' ? 'owner' : 'busy' }
    }
    if (this.owner !== clientId) {
      this.dropped.notOwner++
      return null
    }
    switch (msg.type) {
      case 'settings':
        this.brightness = msg.brightness
        return null
      case 'stop':
        await this.blackout()
        return { type: 'stopped' }
      case 'resume':
        // Operator action after a stop or a transport failure: frames flow again.
        this.stopped = false
        this.sender.reset()
        this.physical?.sender.reset()
        this.gate.reset()
        return { type: 'resumed' }
      case 'frame': {
        if (!this.gate.accept(msg.epoch, msg.seq)) {
          this.dropped.stale++
          return null
        }
        if (this.stopped || !this.track) return null
        if (msg.frame >= this.track.frames) {
          this.dropped.invalid++
          return null
        }
        const stride = this.track.layout.reduce((a, b) => a + b, 0) * 3
        const logical = this.track.bytes.subarray(msg.frame * stride, (msg.frame + 1) * stride)
        const level = msg.state === 'stalled' ? STALL_DIM : 1
        this.mode = 'track'
        this.submit(mapFrame(logical, this.track.layout, this.profile, this.brightness * level), msg)
        return null
      }
      case 'pattern': {
        if (!this.gate.accept(msg.epoch, msg.seq)) {
          this.dropped.stale++
          return null
        }
        if (this.stopped) return null
        const layout = this.track?.layout ?? this.profile.edgeCounts
        this.mode = 'pattern'
        this.submit(mapFrame(testPattern(msg.pattern, layout, msg.step), layout, this.profile, this.brightness), { epoch: msg.epoch, seq: msg.seq, frame: msg.step })
        return null
      }
    }
  }

  /** The same capped bytes go to the simulator and, when armed, to the physical sink. */
  private submit(bytes: Uint8Array, meta: { epoch: number; seq: number; frame: number }): void {
    this.sender.submit(bytes, meta)
    if (this.physical) {
      this.physical.sender.submit(bytes, meta)
      this.physical.lastFrameAt = Date.now()
    }
  }

  /** Arm physical output (explicit operator action). Requires an owning window. */
  arm(sink: PhysicalSink): void {
    if (!this.owner) throw new Error('No player window controls the light; open the review page first')
    if (this.physical) throw new Error('Physical output is already armed')
    this.physical = { sink, sender: new LatestFrameSender(sink), since: Date.now(), lastFrameAt: Date.now() }
    this.lastDisarm = null
  }

  get armed(): boolean {
    return this.physical !== null
  }

  /** Last time a frame was handed to the physical sink (for session expiry). */
  get physicalLastFrameAt(): number | null {
    return this.physical?.lastFrameAt ?? null
  }

  /** Disarm with a best-effort blackout, then close the socket. Safe to call twice. */
  async disarm(reason: string): Promise<void> {
    const p = this.physical
    if (!p) return
    this.physical = null
    this.lastDisarm = reason
    await p.sender.stop(blackFrame(this.leds), { epoch: 0, seq: 0, frame: -1 })
    p.sink.close()
  }

  /** Best-effort blackout and stop. The video is never affected. */
  async blackout(): Promise<void> {
    this.stopped = true
    this.mode = 'idle'
    await this.sender.stop(blackFrame(this.leds), { epoch: 0, seq: 0, frame: -1 })
    if (this.physical) await this.physical.sender.stop(blackFrame(this.leds), { epoch: 0, seq: 0, frame: -1 })
  }

  status(): HubStatus {
    const s = this.sender.stats
    return {
      owner: this.owner,
      profileId: this.profile.id,
      leds: this.leds,
      bytesPerFrame: this.leds * 3,
      brightness: this.brightness,
      cap: Math.floor(255 * this.profile.brightnessCap),
      packageId: this.track?.packageId ?? null,
      output: this.stopped ? 'stopped' : s.state === 'failed' ? 'failed' : 'running',
      mode: this.mode,
      dropped: { ...this.dropped },
      sender: { ...s },
      physical: this.physical
        ? {
            armed: true,
            destination: `${this.physical.sink.destination.host}:${this.physical.sink.destination.port}`,
            loopback: this.physical.sink.destination.host.startsWith('127.'),
            since: this.physical.since,
            lastFrameAt: this.physical.lastFrameAt,
            state: this.physical.sender.stats.state,
            sent: this.physical.sender.stats.sent,
            failed: this.physical.sender.stats.failed,
            packets: this.physical.sink.packetsSent,
            ...(this.physical.sender.stats.lastError ? { lastError: this.physical.sender.stats.lastError } : {}),
          }
        : { armed: false, lastDisarm: this.lastDisarm },
    }
  }
}
