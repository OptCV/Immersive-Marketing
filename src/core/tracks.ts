// Keyframe sampling: hold outside the track, interpolate between adjacent keys.
import { ease } from './math.ts'
import type { ResolvedKey } from './validate.ts'

export function sampleTrack(keys: readonly ResolvedKey[] | undefined, frame: number, fallback: number): number {
  if (!keys || keys.length === 0) return fallback
  const first = keys[0]!
  if (frame <= first.at) return first.value
  const last = keys[keys.length - 1]!
  if (frame >= last.at) return last.value
  // Binary search for the segment [a, b] containing frame.
  let lo = 0
  let hi = keys.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (keys[mid]!.at <= frame) lo = mid
    else hi = mid
  }
  const a = keys[lo]!
  const b = keys[hi]!
  const t = (frame - a.at) / (b.at - a.at)
  return a.value + (b.value - a.value) * ease(a.easing, t)
}
