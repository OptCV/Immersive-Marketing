// Byte layout of a compiled lighting track: uncompressed, frame-major RGB8,
// no header or padding. Stride = zones × 3.
import { zoneCount, type EdgeLayout } from './layout.ts'

export function frameStride(layout: EdgeLayout): number {
  return zoneCount(layout) * 3
}

export function trackLength(layout: EdgeLayout, frameCount: number): number {
  return frameStride(layout) * frameCount
}

export function byteOffset(layout: EdgeLayout, frame: number, slot = 0): number {
  return frame * frameStride(layout) + slot * 3
}

export function frameSlice(track: Uint8Array, layout: EdgeLayout, frame: number): Uint8Array {
  const stride = frameStride(layout)
  return track.subarray(frame * stride, (frame + 1) * stride)
}

export function assertTrackLength(track: Uint8Array, layout: EdgeLayout, frameCount: number): void {
  const expected = trackLength(layout, frameCount)
  if (track.byteLength !== expected) {
    throw new Error(`lighting track has ${track.byteLength} bytes; expected ${frameCount} frames × ${zoneCount(layout)} zones × 3 = ${expected}`)
  }
}
