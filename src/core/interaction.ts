// The one behavior system for simulated (and, later, camera) viewer input.
// Pure and deterministic: packets carry explicit session-relative times, and
// the reducer never reads a clock. Continuous state (where a visitor is) and
// one-shot gestures (something that happened once) are kept apart, so a
// gesture can change the product at most once however often a frame repeats.
// See PostM5/guides/INTERACTION.md and docs/DECISIONS.md (D37).
import { z } from 'zod'

export const GESTURES = ['swipeLeft', 'swipeRight', 'raise'] as const
export type Gesture = (typeof GESTURES)[number]

/** Stabilized (post-filter) viewer observation. x from the audience's left (0) to right (1); y from the top. */
export type ViewerState = {
  present: boolean
  count: number
  x: number
  y: number
  proximity: number
  confidence?: number
}

export type InteractionPacket = {
  session: string
  seq: number
  tMs: number
  state: ViewerState
  gesture?: Gesture
  /** A local simulator action: hard reset of the session (not a viewer gesture). */
  control?: 'reset'
}

export type InteractionRules = {
  enterNear: number
  exitNear: number
  swipeCooldownMs: number
  raiseCooldownMs: number
  flareDurationMs: number
  fullYawDeg: number
  parallaxWidth: number
  dustWidth: number
  peakLedMix: number
  resetVariantOnLeave: boolean
}

export const interactionRulesSchema = z.strictObject({
  enterNear: z.number().min(0).max(1),
  exitNear: z.number().min(0).max(1),
  swipeCooldownMs: z.number().int().min(0).max(60_000),
  raiseCooldownMs: z.number().int().min(0).max(60_000),
  flareDurationMs: z.number().int().min(1).max(10_000),
  fullYawDeg: z.number().min(0).max(45),
  parallaxWidth: z.number().min(0).max(0.2),
  dustWidth: z.number().min(0).max(0.3),
  peakLedMix: z.number().min(0).max(1),
  resetVariantOnLeave: z.boolean(),
})

/** Product defaults; the AUREL reference values. Campaigns may carry their own bounded values. */
export const DEFAULT_RULES: InteractionRules = Object.freeze({
  enterNear: 0.65,
  exitNear: 0.45,
  swipeCooldownMs: 800,
  raiseCooldownMs: 1500,
  flareDurationMs: 600,
  fullYawDeg: 18,
  parallaxWidth: 0.025,
  dustWidth: 0.05,
  peakLedMix: 0.25,
  resetVariantOnLeave: true,
})

/** How long a natural departure eases the visuals back to neutral. A hard reset is immediate. */
export const LEAVE_EASE_MS = 400
export const MAX_RECENT_EVENTS = 12

export type Mode = 'idle' | 'present' | 'near' | 'group'

export type EventRecord = {
  seq: number
  tMs: number
  kind: Gesture | 'reset' | 'enter' | 'leave' | 'group' | 'packet'
  outcome: 'accepted' | 'rejected'
  reason?: string
}

export type InteractionState = {
  session: string
  lastSeq: number
  lastTMs: number
  mode: Mode
  viewer: ViewerState
  variantCount: number
  defaultIndex: number
  variantIndex: number
  /** Accepted swipes since the last reset (diagnostic; a natural return does not count). */
  swaps: number
  lastSwipeMs: number
  lastRaiseMs: number
  /** True on the packet that accepted a swipe. */
  changed: boolean
  /** Natural departure: visuals ease from these values to neutral over LEAVE_EASE_MS. */
  leave: { tMs: number; x: number; y: number; proximity: number; yawDeg: number } | null
  recent: readonly EventRecord[]
  rejected: number
}

export const NEUTRAL_STATE: ViewerState = Object.freeze({ present: false, count: 0, x: 0.5, y: 0.5, proximity: 0 })

export function initialInteraction(session: string, variantCount = 1, defaultIndex = 0): InteractionState {
  const n = Math.max(1, Math.floor(variantCount))
  const d = Math.min(n - 1, Math.max(0, Math.floor(defaultIndex)))
  return {
    session,
    lastSeq: -1,
    lastTMs: -Infinity,
    mode: 'idle',
    viewer: NEUTRAL_STATE,
    variantCount: n,
    defaultIndex: d,
    variantIndex: d,
    swaps: 0,
    lastSwipeMs: -Infinity,
    lastRaiseMs: -Infinity,
    changed: false,
    leave: null,
    recent: [],
    rejected: 0,
  }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

function record(state: InteractionState, event: EventRecord): readonly EventRecord[] {
  const next = [...state.recent, event]
  return next.length > MAX_RECENT_EVENTS ? next.slice(next.length - MAX_RECENT_EVENTS) : next
}

function reject(state: InteractionState, packet: Partial<InteractionPacket>, reason: string): InteractionState {
  return {
    ...state,
    changed: false,
    rejected: state.rejected + 1,
    recent: record(state, { seq: Number(packet.seq ?? -1), tMs: Number(packet.tMs ?? -1), kind: 'packet', outcome: 'rejected', reason }),
  }
}

function validViewer(v: unknown): v is ViewerState {
  if (!v || typeof v !== 'object') return false
  const s = v as Record<string, unknown>
  const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n)
  return (
    typeof s.present === 'boolean' &&
    Number.isInteger(s.count) &&
    (s.count as number) >= 0 &&
    (s.count as number) <= 64 &&
    finite(s.x) &&
    finite(s.y) &&
    finite(s.proximity) &&
    (s.confidence === undefined || finite(s.confidence))
  )
}

/** Logical viewer yaw in degrees for one active visitor: (2x − 1) × fullYaw. Rounded to 1e-3 (the trace contract). */
export function viewerYaw(mode: Mode, viewer: ViewerState, rules: InteractionRules): number {
  if (mode === 'idle' || mode === 'group' || viewer.count !== 1) return 0
  const y = (2 * clamp01(viewer.x) - 1) * rules.fullYawDeg
  return Math.round(y * 1000) / 1000 || 0
}

/**
 * Apply one packet. Stale sessions, out-of-order or duplicate sequence numbers,
 * non-increasing times and invalid samples are rejected without changing the
 * scene. Group and absence are evaluated before gestures; a gesture is
 * eligible only when the previous and current states are both near.
 */
export function reduceInteraction(state: InteractionState, packet: InteractionPacket, rules: InteractionRules = DEFAULT_RULES): InteractionState {
  if (packet.session !== state.session) return reject(state, packet, 'stale session')
  if (!Number.isInteger(packet.seq) || packet.seq <= state.lastSeq) return reject(state, packet, packet.seq === state.lastSeq ? 'duplicate sequence' : 'out-of-order sequence')
  if (!Number.isFinite(packet.tMs) || packet.tMs <= state.lastTMs) return reject(state, packet, 'time did not advance')
  if (!validViewer(packet.state)) return reject(state, packet, 'invalid sample')
  if (packet.gesture !== undefined && !(GESTURES as readonly string[]).includes(packet.gesture)) return reject(state, packet, 'unknown gesture')

  const t = packet.tMs
  const viewer: ViewerState = {
    present: packet.state.count > 0,
    count: packet.state.count,
    x: clamp01(packet.state.x),
    y: clamp01(packet.state.y),
    proximity: clamp01(packet.state.proximity),
    ...(packet.state.confidence !== undefined ? { confidence: packet.state.confidence } : {}),
  }
  const prev = state.mode
  let next: InteractionState = { ...state, lastSeq: packet.seq, lastTMs: t, viewer, changed: false }
  const log = (event: Omit<EventRecord, 'seq' | 'tMs'>) => {
    next = { ...next, recent: record(next, { seq: packet.seq, tMs: t, ...event }) }
  }

  if (packet.control === 'reset') {
    const fresh = initialInteraction(state.session, state.variantCount, state.defaultIndex)
    next = { ...fresh, lastSeq: packet.seq, lastTMs: t, viewer: { ...NEUTRAL_STATE }, recent: next.recent }
    log({ kind: 'reset', outcome: 'accepted' })
    return next
  }

  if (viewer.count === 0) {
    // Natural departure: authored default, cooldowns cleared, visuals ease back.
    next = {
      ...next,
      mode: 'idle',
      variantIndex: rules.resetVariantOnLeave ? state.defaultIndex : state.variantIndex,
      lastSwipeMs: -Infinity,
      lastRaiseMs: -Infinity,
      leave:
        prev === 'idle'
          ? state.leave
          : { tMs: t, x: state.viewer.x, y: state.viewer.y, proximity: state.viewer.proximity, yawDeg: viewerYaw(prev, state.viewer, rules) },
    }
    if (prev !== 'idle') log({ kind: 'leave', outcome: 'accepted' })
    if (packet.gesture) log({ kind: packet.gesture, outcome: 'rejected', reason: 'no viewer' })
    return next
  }

  next = { ...next, leave: null }
  if (viewer.count > 1) {
    // Group: keep the current product, centre it, cancel personal effects and gestures.
    next = { ...next, mode: 'group', lastRaiseMs: -Infinity }
    if (prev !== 'group') log({ kind: 'group', outcome: 'accepted' })
    if (packet.gesture) log({ kind: packet.gesture, outcome: 'rejected', reason: 'group mode' })
    return next
  }

  const near = prev === 'near' ? viewer.proximity > rules.exitNear : viewer.proximity >= rules.enterNear
  next = { ...next, mode: near ? 'near' : 'present' }
  if (prev === 'idle') log({ kind: 'enter', outcome: 'accepted' })
  const eligible = near && prev === 'near'

  if (packet.gesture === 'swipeLeft' || packet.gesture === 'swipeRight') {
    if (!eligible) log({ kind: packet.gesture, outcome: 'rejected', reason: near ? 'just became near' : 'not near' })
    else if (t - state.lastSwipeMs < rules.swipeCooldownMs) log({ kind: packet.gesture, outcome: 'rejected', reason: 'cooldown' })
    else if (state.variantCount < 2) log({ kind: packet.gesture, outcome: 'rejected', reason: 'only one product' })
    else {
      const n = state.variantCount
      const step = packet.gesture === 'swipeRight' ? 1 : -1
      next = { ...next, variantIndex: (((state.variantIndex + step) % n) + n) % n, lastSwipeMs: t, swaps: state.swaps + 1, changed: true }
      log({ kind: packet.gesture, outcome: 'accepted' })
    }
  } else if (packet.gesture === 'raise') {
    if (!eligible) log({ kind: 'raise', outcome: 'rejected', reason: near ? 'just became near' : 'not near' })
    else if (t - state.lastRaiseMs < rules.raiseCooldownMs) log({ kind: 'raise', outcome: 'rejected', reason: 'cooldown' })
    else {
      next = { ...next, lastRaiseMs: t }
      log({ kind: 'raise', outcome: 'accepted' })
    }
  }
  return next
}

/** What the scene should show at interaction time `tMs` (≥ the last packet time). */
export type InteractionView = {
  mode: Mode
  variantIndex: number
  /** Logical viewer yaw in degrees (before the element's authored turn and clamp). */
  yawDeg: number
  /** Normalized position and proximity driving parallax and light, eased on natural departure. */
  x: number
  y: number
  proximity: number
  /** One active visitor (directional effects allowed). */
  single: boolean
  /** Shimmer: active flag (the trace contract) and a 0–1 envelope for drawing. */
  flare: boolean
  flareAmount: number
  /** Shimmer phase 0–1 across its duration. */
  flarePhase: number
  /** Leave easing in progress (callers keep redrawing until it ends). */
  settling: boolean
}

export function interactionView(state: InteractionState, tMs: number, rules: InteractionRules = DEFAULT_RULES): InteractionView {
  const single = (state.mode === 'present' || state.mode === 'near') && state.viewer.count === 1
  const sinceRaise = tMs - state.lastRaiseMs
  const flare = state.mode === 'near' && sinceRaise >= 0 && sinceRaise < rules.flareDurationMs
  const phase = flare ? sinceRaise / rules.flareDurationMs : 0
  const base = {
    mode: state.mode,
    variantIndex: state.variantIndex,
    single,
    flare,
    flareAmount: flare ? Math.sin(Math.PI * phase) : 0,
    flarePhase: phase,
  }
  if (single) {
    return { ...base, yawDeg: viewerYaw(state.mode, state.viewer, rules), x: state.viewer.x, y: state.viewer.y, proximity: state.viewer.proximity, settling: false }
  }
  if (state.mode === 'idle' && state.leave) {
    const k = Math.min(1, Math.max(0, (tMs - state.leave.tMs) / LEAVE_EASE_MS))
    if (k < 1) {
      const e = 1 - k * k * (3 - 2 * k) // smooth ease back to neutral
      return {
        ...base,
        yawDeg: state.leave.yawDeg * e,
        x: 0.5 + (state.leave.x - 0.5) * e,
        y: 0.5 + (state.leave.y - 0.5) * e,
        proximity: state.leave.proximity * e,
        settling: true,
      }
    }
  }
  // Idle, settled or group: neutral presentation (group keeps its product, centred).
  return { ...base, yawDeg: 0, x: 0.5, y: 0.5, proximity: state.mode === 'group' ? state.viewer.proximity : 0, settling: false }
}
