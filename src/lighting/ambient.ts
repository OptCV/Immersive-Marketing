// Ambient light: sample an inward band of the active image along each edge of
// a decoded frame, in linear light, with a robust (trimmed) mean so isolated hot
// pixels are not pulled across the wall. Black stays black. Pure: callers
// supply decoded pixels; no decoding or I/O happens here.
import { srgbToLinear } from './color.ts'
import { zonesFor, zoneCount, type EdgeLayout } from './layout.ts'

export type FrameImage = { width: number; height: number; channels: 3 | 4; data: Uint8Array | Uint8ClampedArray }

export type AmbientOptions = {
  layout: EdgeLayout
  /** Band depth as a fraction of the active image dimension normal to the edge (reference 0.04). */
  depth: number
  /** Active image as normalized [x, y, w, h]; padding outside it is never sampled. Default: whole frame. */
  activeRect?: readonly [number, number, number, number]
  /** Fraction trimmed from each end of the luma distribution (default 0.1). */
  trim?: number
  /** Pixel stride inside a band (default 2). */
  step?: number
}

const LINEAR = new Float32Array(256).map((_, i) => srgbToLinear(i))
const BINS = 64

export type ZoneRect = { x0: number; y0: number; x1: number; y1: number }

/** Pixel rectangle sampled for each zone, in canonical slot order. */
export function zoneRects(width: number, height: number, opts: Pick<AmbientOptions, 'layout' | 'depth' | 'activeRect'>): ZoneRect[] {
  const [rx, ry, rw, rh] = opts.activeRect ?? [0, 0, 1, 1]
  const ax = rx * width
  const ay = ry * height
  const aw = rw * width
  const ah = rh * height
  const bandV = Math.max(1, opts.depth * ah)
  const bandH = Math.max(1, opts.depth * aw)
  const counts = opts.layout
  return zonesFor(opts.layout).map((z) => {
    const n = counts[['top', 'right', 'bottom', 'left'].indexOf(z.edge)]!
    const a = z.index / n
    const b = (z.index + 1) / n
    switch (z.edge) {
      case 'top':
        return { x0: ax + aw * a, x1: ax + aw * b, y0: ay, y1: ay + bandV }
      case 'right':
        return { x0: ax + aw - bandH, x1: ax + aw, y0: ay + ah * a, y1: ay + ah * b }
      case 'bottom':
        return { x0: ax + aw * (1 - b), x1: ax + aw * (1 - a), y0: ay + ah - bandV, y1: ay + ah }
      case 'left':
        return { x0: ax, x1: ax + bandH, y0: ay + ah * (1 - b), y1: ay + ah * (1 - a) }
    }
  })
}

/** Linear-light zone colors (N × 3) for one decoded frame. */
export function sampleAmbient(img: FrameImage, opts: AmbientOptions): Float32Array {
  const rects = zoneRects(img.width, img.height, opts)
  const out = new Float32Array(zoneCount(opts.layout) * 3)
  const trim = opts.trim ?? 0.1
  const step = Math.max(1, Math.floor(opts.step ?? 2))
  const { data, channels, width, height } = img
  const sums = new Float64Array(BINS * 3)
  const counts = new Uint32Array(BINS)
  rects.forEach((r, slot) => {
    sums.fill(0)
    counts.fill(0)
    let total = 0
    const x0 = Math.max(0, Math.floor(r.x0))
    const x1 = Math.min(width, Math.max(x0 + 1, Math.ceil(r.x1)))
    const y0 = Math.max(0, Math.floor(r.y0))
    const y1 = Math.min(height, Math.max(y0 + 1, Math.ceil(r.y1)))
    for (let y = y0; y < y1; y += step) {
      let o = (y * width + x0) * channels
      for (let x = x0; x < x1; x += step, o += step * channels) {
        const R = data[o]!
        const G = data[o + 1]!
        const B = data[o + 2]!
        const bin = ((R * 54 + G * 183 + B * 19) >> 8) >> 2
        counts[bin]!++
        sums[bin * 3] = sums[bin * 3]! + LINEAR[R]!
        sums[bin * 3 + 1] = sums[bin * 3 + 1]! + LINEAR[G]!
        sums[bin * 3 + 2] = sums[bin * 3 + 2]! + LINEAR[B]!
        total++
      }
    }
    // Trimmed mean over the luma histogram: drop `trim` of the samples at each end, prorating edge bins.
    const lo = total * trim
    const hi = total * (1 - trim)
    let seen = 0
    let kept = 0
    let r0 = 0
    let g0 = 0
    let b0 = 0
    for (let bin = 0; bin < BINS; bin++) {
      const c = counts[bin]!
      if (c === 0) continue
      const start = seen
      const end = seen + c
      seen = end
      const take = Math.max(0, Math.min(end, hi) - Math.max(start, lo))
      if (take <= 0) continue
      const f = take / c
      r0 += sums[bin * 3]! * f
      g0 += sums[bin * 3 + 1]! * f
      b0 += sums[bin * 3 + 2]! * f
      kept += take
    }
    if (kept > 0) {
      out[slot * 3] = r0 / kept
      out[slot * 3 + 1] = g0 / kept
      out[slot * 3 + 2] = b0 / kept
    }
  })
  return out
}

/**
 * Repeatable short temporal filter (1, 2, 1) / 4 across adjacent frames, in
 * linear light. Wraps at the loop, clamps otherwise. Depends only on the
 * whole track, never on playback history, so direct seeking stays exact.
 */
export function smoothAmbient(frames: readonly Float32Array[], loop: boolean): Float32Array[] {
  const n = frames.length
  return frames.map((cur, f) => {
    const prev = frames[f > 0 ? f - 1 : loop ? n - 1 : 0]!
    const next = frames[f < n - 1 ? f + 1 : loop ? 0 : n - 1]!
    const out = new Float32Array(cur.length)
    for (let i = 0; i < cur.length; i++) out[i] = (prev[i]! + 2 * cur[i]! + next[i]!) / 4
    return out
  })
}
