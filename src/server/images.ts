// Upload inspection: identify PNG, JPEG and WebP by their bytes (never by file
// name or declared type), read pixel dimensions from the headers and detect
// obvious truncation. Anything else (SVG, GIF, HTML, executables…) is refused.
import { MAX_IMAGE_SIDE } from '../core/schema.ts'

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024
export const MAX_IMAGE_PIXELS = 40_000_000

export type ImageInfo = { mediaType: 'image/png' | 'image/jpeg' | 'image/webp'; ext: 'png' | 'jpg' | 'webp'; width: number; height: number; hasAlpha: boolean }
export type ImageCheck = { ok: true; info: ImageInfo } | { ok: false; status: 413 | 415 | 422; message: string }

const u32be = (b: Uint8Array, o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0
const u16be = (b: Uint8Array, o: number) => (b[o]! << 8) | b[o + 1]!
const u16le = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8)
const u24le = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16)
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n))

function png(b: Uint8Array): ImageInfo | string {
  if (b.length < 45 || ascii(b, 12, 4) !== 'IHDR') return 'is a damaged PNG (no header chunk)'
  const width = u32be(b, 16)
  const height = u32be(b, 20)
  const colorType = b[25]!
  let hasAlpha = colorType === 4 || colorType === 6
  // Walk chunks: look for tRNS and require a final IEND (catches truncated transfers).
  let o = 8
  let sawEnd = false
  while (o + 8 <= b.length) {
    const len = u32be(b, o)
    const type = ascii(b, o + 4, 4)
    if (type === 'tRNS') hasAlpha = true
    if (type === 'IEND') {
      sawEnd = true
      break
    }
    o += 12 + len
  }
  if (!sawEnd) return 'is a truncated or damaged PNG'
  return { mediaType: 'image/png', ext: 'png', width, height, hasAlpha }
}

function jpeg(b: Uint8Array): ImageInfo | string {
  if (b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return 'is a truncated or damaged JPEG'
  let o = 2
  while (o + 9 < b.length) {
    if (b[o] !== 0xff) return 'is a damaged JPEG'
    const marker = b[o + 1]!
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      o += 2
      continue
    }
    const len = u16be(b, o + 2)
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isSof) return { mediaType: 'image/jpeg', ext: 'jpg', width: u16be(b, o + 7), height: u16be(b, o + 5), hasAlpha: false }
    o += 2 + len
  }
  return 'is a JPEG without a frame header'
}

function webp(b: Uint8Array): ImageInfo | string {
  if (u32le(b, 4) + 8 > b.length) return 'is a truncated WebP'
  const chunk = ascii(b, 12, 4)
  if (chunk === 'VP8X') return { mediaType: 'image/webp', ext: 'webp', width: u24le(b, 24) + 1, height: u24le(b, 27) + 1, hasAlpha: (b[20]! & 0x10) !== 0 }
  if (chunk === 'VP8L') {
    const bits = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24)
    return { mediaType: 'image/webp', ext: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, hasAlpha: ((bits >> 28) & 1) === 1 }
  }
  if (chunk === 'VP8 ') return { mediaType: 'image/webp', ext: 'webp', width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff, hasAlpha: false }
  return 'is a WebP of an unsupported kind'
}

const u32le = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0

export function inspectImage(bytes: Uint8Array, declaredType?: string | null): ImageCheck {
  if (bytes.length === 0) return { ok: false, status: 422, message: 'The upload is empty.' }
  if (bytes.length > MAX_UPLOAD_BYTES) return { ok: false, status: 413, message: `The upload is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.` }
  let result: ImageInfo | string
  if (bytes.length > 8 && u32be(bytes, 0) === 0x89504e47 && u32be(bytes, 4) === 0x0d0a1a0a) result = png(bytes)
  else if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) result = jpeg(bytes)
  else if (bytes.length > 30 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') result = webp(bytes)
  else return { ok: false, status: 415, message: 'Only PNG, JPEG and WebP images are accepted. SVG, GIF and other formats are refused.' }
  if (typeof result === 'string') return { ok: false, status: 422, message: `The file ${result}.` }
  if (declaredType && declaredType !== 'application/octet-stream' && declaredType !== result.mediaType) {
    return { ok: false, status: 415, message: `The file contents are ${result.mediaType}, but it was declared as ${declaredType}.` }
  }
  const { width, height } = result
  if (width < 1 || height < 1 || width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE || width * height > MAX_IMAGE_PIXELS) {
    return { ok: false, status: 422, message: `Image size ${width} × ${height} is outside the limit of ${MAX_IMAGE_SIDE} px per side and ${MAX_IMAGE_PIXELS / 1e6} megapixels.` }
  }
  return { ok: true, info: result }
}
