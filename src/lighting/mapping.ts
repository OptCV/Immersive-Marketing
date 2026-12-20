// Physical mapping (docs/LIGHTING.md, "Physical mapping"). Pure byte math shared
// by the simulator and, later, the physical adapter:
//   1. resample each edge from logical to physical zone centers (clamped, never across a corner)
//   2. LED i reads canonical slot positiveMod(physicalZeroSlot + direction × i, N)
//   3. gains once, clamp, × operator brightness × device ceiling, hard cap floor(255 × ceiling)
import { positiveMod } from '../core/math.ts'
import type { InstallationProfile } from '../core/profile.ts'
import { linearToByte, srgbToLinear } from './color.ts'
import type { EdgeLayout } from './layout.ts'

const LIN = new Float32Array(256).map((_, i) => srgbToLinear(i))

/** Resample one frame of logical sRGB8 zones to the physical per-edge counts, in linear light. */
export function resampleEdges(logical: Uint8Array, layout: EdgeLayout, physical: EdgeLayout): Uint8Array {
  const total = physical.reduce((a, b) => a + b, 0)
  const out = new Uint8Array(total * 3)
  let inStart = 0
  let outSlot = 0
  for (let e = 0; e < 4; e++) {
    const nl = layout[e]!
    const np = physical[e]!
    for (let j = 0; j < np; j++, outSlot++) {
      const pos = ((j + 0.5) / np) * nl - 0.5
      const i0 = Math.min(nl - 1, Math.max(0, Math.floor(pos)))
      const i1 = Math.min(nl - 1, i0 + 1)
      const t = Math.min(1, Math.max(0, pos - i0))
      for (let ch = 0; ch < 3; ch++) {
        const a = LIN[logical[(inStart + i0) * 3 + ch]!]!
        const b = LIN[logical[(inStart + i1) * 3 + ch]!]!
        out[outSlot * 3 + ch] = linearToByte(a + (b - a) * t)
      }
    }
    inStart += nl
  }
  return out
}

/** Integer cap per channel for a ceiling: floor(255 × ceiling). */
export function channelCap(ceiling: number): number {
  return Math.floor(255 * Math.max(0, Math.min(1, ceiling)))
}

/** Canonical physical slot shown by LED i. */
export function slotForLed(profile: InstallationProfile, i: number): number {
  const n = profile.edgeCounts.reduce((a, b) => a + b, 0)
  return positiveMod(profile.physicalZeroSlot + profile.direction * i, n)
}

/** Reorder canonical physical slots into LED order and apply gains, brightness and the cap. */
export function mapToLeds(physical: Uint8Array, profile: InstallationProfile, brightness: number): Uint8Array {
  const n = profile.edgeCounts.reduce((a, b) => a + b, 0)
  if (physical.length !== n * 3) throw new Error(`expected ${n * 3} physical bytes, got ${physical.length}`)
  const out = new Uint8Array(n * 3)
  const cap = channelCap(profile.brightnessCap)
  const scale = Math.max(0, Math.min(1, brightness)) * profile.brightnessCap
  for (let i = 0; i < n; i++) {
    const s = slotForLed(profile, i)
    for (let ch = 0; ch < 3; ch++) {
      const gained = Math.min(255, Math.max(0, physical[s * 3 + ch]! * profile.gains[ch]!))
      out[i * 3 + ch] = Math.min(cap, Math.round(gained * scale))
    }
  }
  return out
}

/** Logical frame → bytes for the device, in LED order. */
export function mapFrame(logical: Uint8Array, layout: EdgeLayout, profile: InstallationProfile, brightness: number): Uint8Array {
  return mapToLeds(resampleEdges(logical, layout, profile.edgeCounts), profile, brightness)
}

export type TestPattern = 'edges' | 'travel'

/**
 * Calibration patterns in logical slots. `edges`: top red, right green, bottom
 * blue, left white. `travel`: one white point stepping clockwise from the upper left.
 */
export function testPattern(kind: TestPattern, layout: EdgeLayout, step: number): Uint8Array {
  const n = layout.reduce((a, b) => a + b, 0)
  const out = new Uint8Array(n * 3)
  if (kind === 'edges') {
    const colors = [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [255, 255, 255],
    ]
    let slot = 0
    for (let e = 0; e < 4; e++) for (let j = 0; j < layout[e]!; j++, slot++) out.set(colors[e]!, slot * 3)
  } else {
    out.set([255, 255, 255], positiveMod(step, n) * 3)
  }
  return out
}

export const blackFrame = (leds: number) => new Uint8Array(leds * 3)
