// sRGB ↔ linear conversion and hex parsing. Mixing happens in linear light;
// conversion back to sRGB is clamped and rounded once into RGB8.

export type Rgb = readonly [number, number, number]

export function hexToRgb8(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function srgbToLinear(c8: number): number {
  const c = c8 / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function linearToSrgb(linear: number): number {
  const l = linear <= 0 ? 0 : linear >= 1 ? 1 : linear
  return l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055
}

export function hexToLinear(hex: string): Rgb {
  const [r, g, b] = hexToRgb8(hex)
  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)]
}

export function linearToByte(linear: number): number {
  return Math.round(linearToSrgb(linear) * 255)
}

export function rgb8ToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`
}
