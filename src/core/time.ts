// Time ↔ frame conversion shared by preview, review and kiosk clocks.
import { positiveMod } from './math.ts'

export type Timing = { fps: number; frameCount: number; loop: boolean }

/** Tolerance for timestamp quantization, in frames. */
export const FRAME_EPSILON = 0.0001

/**
 * floor((seconds + offsetMs / 1000) × fps + ε), wrapped with positive modulo
 * when looping, otherwise clamped to [0, frameCount − 1].
 */
export function frameAtSeconds(seconds: number, timing: Timing, offsetMs = 0): number {
  const raw = Math.floor((seconds + offsetMs / 1000) * timing.fps + FRAME_EPSILON)
  return normalizeFrame(raw, timing)
}

export function normalizeFrame(frame: number, timing: Pick<Timing, 'frameCount' | 'loop'>): number {
  const f = Math.floor(frame)
  if (timing.loop) return positiveMod(f, timing.frameCount)
  return f < 0 ? 0 : f >= timing.frameCount ? timing.frameCount - 1 : f
}

export function secondsAtFrame(frame: number, fps: number): number {
  return frame / fps
}

/** "m:ss.ff" display, where ff is the frame within the second. */
export function formatTimecode(frame: number, fps: number): string {
  const totalSeconds = Math.floor(frame / fps)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  const frames = frame % fps
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(frames).padStart(2, '0')}`
}
