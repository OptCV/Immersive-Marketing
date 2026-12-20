// Canvas-side color helpers (sRGB hex in, CSS color strings out).
import { hexToRgb8 } from '../lighting/color.ts'

export type RGB = [number, number, number]

/** Parse '#RRGGBB' or 'rgb(r,g,b)' / 'rgba(r,g,b,a)'. Throws on anything else so bad colors never fail silently. */
export function rgbOf(color: string): RGB {
  if (/^#[0-9A-Fa-f]{6}$/.test(color)) {
    const [r, g, b] = hexToRgb8(color)
    return [r, g, b]
  }
  const m = color.match(/^rgba?\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)(?:,\s*[\d.]+)?\)$/)
  if (!m) throw new Error(`Unsupported color ${JSON.stringify(color)}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

export function mixRgb(a: string, b: string, t: number): RGB {
  const x = rgbOf(a)
  const y = rgbOf(b)
  return [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]
}

export function css(rgb: RGB, alpha = 1): string {
  const [r, g, b] = rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))))
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${Math.max(0, alpha).toFixed(4)})`
}

export function mix(a: string, b: string, t: number, alpha = 1): string {
  return css(mixRgb(a, b, t), alpha)
}

export function withAlpha(hex: string, alpha: number): string {
  return css(rgbOf(hex), alpha)
}

export const BLACK = '#000000'
export const WHITE = '#FFFFFF'
