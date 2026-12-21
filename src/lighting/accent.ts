// Directional viewer accent (D37, T18). One pure function shared by the Studio
// wall preview (via the evaluator) and the player's device hub, so the screen
// and the strip answer the same evaluated viewer state. Mixing happens in
// linear light on logical zones; resampling, gains and the device ceiling are
// applied afterwards, exactly once, by the physical mapping.
import { hexToLinear, linearToByte, srgbToLinear } from './color.ts'
import type { EdgeLayout } from './layout.ts'

/** Default horizontal reach of the accent (fraction of the screen width). */
export const ACCENT_FALLOFF = 0.5

/** Horizontal position (0 = audience left, 1 = right) of each logical zone, clockwise from the upper left. */
export function zoneColumns(layout: EdgeLayout): number[] {
  const [top, right, bottom, left] = layout
  const out: number[] = []
  for (let i = 0; i < top; i++) out.push((i + 0.5) / top)
  for (let i = 0; i < right; i++) out.push(1)
  for (let i = 0; i < bottom; i++) out.push(1 - (i + 0.5) / bottom)
  for (let i = 0; i < left; i++) out.push(0)
  return out
}

/** Accent strength for a viewer: peakMix × proximity for one active visitor, 0 otherwise (absent or group). */
export function accentMix(viewer: { present: boolean; single?: boolean; proximity: number }, peakMix: number): number {
  if (!viewer.present || !viewer.single) return 0
  return Math.max(0, peakMix) * Math.min(1, Math.max(0, viewer.proximity))
}

/**
 * Blend logical zones toward `color` in linear light, weighted by closeness to
 * the viewer's side `x`. Modifies and returns `rgb` (sRGB8, canonical slot order).
 */
export function applyAccent(rgb: Uint8Array, layout: EdgeLayout, x: number, mix: number, color: string, falloff = ACCENT_FALLOFF): Uint8Array {
  if (!(mix > 0)) return rgb
  const target = hexToLinear(color)
  const cx = Math.min(1, Math.max(0, x))
  zoneColumns(layout).forEach((col, z) => {
    const w = mix * Math.max(0, 1 - Math.abs(col - cx) / falloff)
    if (w <= 0) return
    for (let c = 0; c < 3; c++) {
      const i = z * 3 + c
      rgb[i] = linearToByte(srgbToLinear(rgb[i]!) * (1 - w) + target[c]! * w)
    }
  })
  return rgb
}
