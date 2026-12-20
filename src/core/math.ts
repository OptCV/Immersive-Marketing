// Small pure numeric helpers shared by the scene evaluator and lighting math.

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1)
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/** u² × (3 − 2u) for clamped u. */
export function smoothstep(u: number): number {
  const x = clamp01(u)
  return x * x * (3 - 2 * x)
}

export function ease(kind: 'linear' | 'smoothstep', u: number): number {
  return kind === 'smoothstep' ? smoothstep(u) : clamp01(u)
}

export function positiveMod(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus
}

/**
 * Signed distance from `peak` to `frame` in frames. When looping, the shortest
 * way around the loop is used so an envelope near the seam stays continuous.
 */
export function signedFrameDistance(frame: number, peak: number, frameCount: number, loop: boolean): number {
  const d = frame - peak
  if (!loop) return d
  const m = positiveMod(d, frameCount)
  return m > frameCount / 2 ? m - frameCount : m
}

/** Attack/release envelope around a peak frame: 0 at peak − attack, 1 at peak, 0 at peak + release. */
export function peakEnvelope(
  frame: number,
  peak: number,
  attack: number,
  release: number,
  frameCount: number,
  loop: boolean,
  easing: 'linear' | 'smoothstep' = 'smoothstep',
): number {
  const d = signedFrameDistance(frame, peak, frameCount, loop)
  if (d <= 0) return d < -attack ? 0 : ease(easing, 1 + d / attack)
  return d > release ? 0 : ease(easing, 1 - d / release)
}
