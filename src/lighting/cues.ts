// Authored cue evaluation (cinematic mode). Pure: same inputs, same bytes.
import { clamp01, ease, peakEnvelope } from '../core/math.ts'
import type { Cue, CueDocument } from '../core/schema.ts'
import { hexToLinear, linearToByte } from './color.ts'
import { zoneCount, zonesFor, type EdgeLayout, type Zone } from './layout.ts'

export type CueContext = {
  markers: Readonly<Record<string, number>>
  frameCount: number
  loop: boolean
}

/** Fraction of a sweep's duration used to fade its leading and trailing ends. */
export const SWEEP_TIME_FADE = 0.15
/** Half-width of a sweep's soft spot, in normalized edge units. */
export const SWEEP_HALF_WIDTH = 0.22
/** Inner feather of a range with an interior boundary, as a fraction of its length. */
export const RANGE_FEATHER = 0.25

export type CueState = { temporal: number; center?: number }

/** Time envelope of a cue at a frame, in [0, 1]. Intervals include start and exclude end. */
export function cueState(cue: Cue, frame: number, ctx: CueContext): CueState {
  const easing = cue.easing ?? 'smoothstep'
  switch (cue.effect) {
    case 'fade': {
      if (frame < cue.start || frame >= cue.end) return { temporal: 0 }
      const p = (frame - cue.start) / (cue.end - cue.start)
      return { temporal: ease(easing, 1 - Math.abs(2 * p - 1)) }
    }
    case 'sweep': {
      if (frame < cue.start || frame >= cue.end) return { temporal: 0 }
      const span = Math.max(1, cue.end - 1 - cue.start)
      const p = (frame - cue.start) / span
      const center = cue.target.from + (cue.target.to - cue.target.from) * p
      return { temporal: ease(easing, Math.min(p, 1 - p) / SWEEP_TIME_FADE), center }
    }
    case 'hold': {
      if (frame < cue.start || frame >= cue.end) return { temporal: 0 }
      const fadeIn = cue.fadeInFrames > 0 ? ease(easing, (frame - cue.start) / cue.fadeInFrames) : 1
      const fadeOut = cue.fadeOutFrames > 0 ? ease(easing, (cue.end - frame) / cue.fadeOutFrames) : 1
      return { temporal: Math.min(fadeIn, fadeOut) }
    }
    case 'bloom': {
      const peak = ctx.markers[cue.peakMarker]
      if (peak === undefined) return { temporal: 0 }
      return { temporal: peakEnvelope(frame, peak, cue.attackFrames, cue.releaseFrames, ctx.frameCount, ctx.loop, easing) }
    }
  }
}

/** Resolve a cue's peak frame (bloom) or interval for display. */
export function cueSpan(cue: Cue, ctx: CueContext): { start: number; end: number; peak?: number } {
  if (cue.effect === 'bloom') {
    const peak = ctx.markers[cue.peakMarker] ?? 0
    return { start: peak - cue.attackFrames, end: peak + cue.releaseFrames + 1, peak }
  }
  return { start: cue.start, end: cue.end }
}

function rangeWeight(u: number, from: number, to: number, easing: 'linear' | 'smoothstep'): number {
  if (u < from || u > to) return 0
  const feather = (to - from) * RANGE_FEATHER
  const left = from > 0 ? ease(easing, (u - from) / feather) : 1
  const right = to < 1 ? ease(easing, (to - u) / feather) : 1
  return Math.min(left, right)
}

/** Spatial weight of a cue for a zone, given its current state. */
export function cueSpatial(cue: Cue, zone: Zone, state: CueState): number {
  const easing = cue.easing ?? 'smoothstep'
  const { edge, from, to } = cue.target
  if (edge !== 'all' && zone.edge !== edge) return 0
  const u = edge === 'all' ? zone.g : zone.u
  if (cue.effect === 'sweep') {
    if (u < from || u > to) return 0
    const c = state.center ?? from
    return ease(easing, 1 - Math.abs(u - c) / SWEEP_HALF_WIDTH)
  }
  return rangeWeight(u, from, to, easing)
}

/**
 * Linear-light zone colors for one frame (N × 3 floats). Cinematic mode starts
 * from the authored base color; hybrid passes the ambient sample as `start`.
 */
export function evaluateCinematicLinear(doc: CueDocument, frame: number, ctx: CueContext, layout: EdgeLayout = doc.layout, start?: Float32Array): Float32Array {
  const zones = zonesFor(layout)
  const out = new Float32Array(zoneCount(layout) * 3)
  if (start) {
    if (start.length !== out.length) throw new Error(`ambient sample has ${start.length / 3} zones; the layout has ${out.length / 3}`)
    out.set(start)
  } else {
    const base = hexToLinear(doc.baseColor)
    for (let i = 0; i < zones.length; i++) out.set(base, i * 3)
  }
  // doc.cues is already sorted by ascending priority, then id: higher priority applies last.
  for (const cue of doc.cues) {
    const state = cueState(cue, frame, ctx)
    if (state.temporal <= 0) continue
    const color = hexToLinear(cue.color)
    const blend = cue.blend ?? 'mix'
    for (const zone of zones) {
      const w = clamp01(cue.intensity * state.temporal * cueSpatial(cue, zone, state))
      if (w <= 0) continue
      const o = zone.slot * 3
      for (let ch = 0; ch < 3; ch++) {
        const current = out[o + ch]!
        out[o + ch] = blend === 'add' ? current + color[ch]! * w : current + (color[ch]! - current) * w
      }
    }
  }
  return out
}

export function linearToRgb8(linear: Float32Array, out = new Uint8Array(linear.length)): Uint8Array {
  for (let i = 0; i < linear.length; i++) out[i] = linearToByte(linear[i]!)
  return out
}

export function evaluateCinematicFrame(doc: CueDocument, frame: number, ctx: CueContext): Uint8Array {
  return linearToRgb8(evaluateCinematicLinear(doc, frame, ctx))
}

export type LightingMode = 'ambient' | 'cinematic' | 'hybrid'

/**
 * Compile a full track, frame-major RGB8. Ambient and hybrid need one linear
 * ambient sample per frame (already smoothed). Device corrections never apply here.
 */
export function compileTrack(doc: CueDocument, ctx: CueContext, mode: LightingMode, ambient?: readonly Float32Array[]): Uint8Array {
  if (mode !== 'cinematic' && (!ambient || ambient.length !== ctx.frameCount)) {
    throw new Error(`${mode} lighting needs ${ctx.frameCount} ambient samples, got ${ambient?.length ?? 0}`)
  }
  const stride = zoneCount(doc.layout) * 3
  const track = new Uint8Array(stride * ctx.frameCount)
  for (let f = 0; f < ctx.frameCount; f++) {
    const target = track.subarray(f * stride, (f + 1) * stride)
    const linear = mode === 'ambient' ? ambient![f]! : evaluateCinematicLinear(doc, f, ctx, doc.layout, mode === 'hybrid' ? ambient![f] : undefined)
    linearToRgb8(linear, target)
  }
  return track
}

/** All frames of a cinematic track, frame-major RGB8. */
export function compileCinematicTrack(doc: CueDocument, ctx: CueContext): Uint8Array {
  const stride = zoneCount(doc.layout) * 3
  const track = new Uint8Array(stride * ctx.frameCount)
  for (let f = 0; f < ctx.frameCount; f++) {
    linearToRgb8(evaluateCinematicLinear(doc, f, ctx), track.subarray(f * stride, (f + 1) * stride))
  }
  return track
}
