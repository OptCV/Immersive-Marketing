// Built-in `perfumeBottle` generator. Produces a transparent product sprite and
// a matching opaque silhouette mask (used to clip the moving glint). The static
// reflections belong to the product; the moving glint is a separate effect.
import type { SubjectGeometry } from '../core/evaluate.ts'
import { BLACK, WHITE, mix, withAlpha } from './color.ts'
import { context2d, createSurface, type Ctx2D, type Surface } from './surface.ts'

export type BottleSprites = { sprite: Surface; mask: Surface; pad: number }

export function bottleKey(subject: SubjectGeometry, scale: number): string {
  const { shape, rect, colors } = subject
  return ['bottle', shape, scale.toFixed(4), rect.w.toFixed(2), rect.h.toFixed(2), colors.glass, colors.metal, colors.light, colors.back, colors.type].join('|')
}

/** Sprites are padded so edge strokes are not cut off. */
export function renderBottleSprites(subject: SubjectGeometry, scale: number): BottleSprites {
  const { w, h } = subject.rect
  const pad = Math.ceil(4 * scale) + 2
  const make = () => createSurface(w * scale + pad * 2, h * scale + pad * 2)
  const sprite = make()
  const mask = make()
  const sctx = context2d(sprite)
  const mctx = context2d(mask)
  for (const ctx of [sctx, mctx]) {
    ctx.translate(pad, pad)
    ctx.scale(scale, scale)
  }
  const outline = subject.shape === 'round' ? roundOutline(w, h) : facetedOutline(w, h)
  mctx.fillStyle = WHITE
  for (const part of outline.parts) mctx.fill(part)
  if (subject.shape === 'round') paintRound(sctx, w, h, subject.colors)
  else paintFaceted(sctx, w, h, subject.colors)
  return { sprite, mask, pad }
}

type Outline = { body: Path2D; parts: Path2D[] }

function poly(points: readonly (readonly [number, number])[], w: number, h: number): Path2D {
  const p = new Path2D()
  points.forEach(([u, v], i) => (i === 0 ? p.moveTo(u * w, v * h) : p.lineTo(u * w, v * h)))
  p.closePath()
  return p
}

function roundedRect(x: number, y: number, w: number, h: number, r: number | number[]): Path2D {
  const p = new Path2D()
  p.roundRect(x, y, w, h, r)
  return p
}

// ---------------------------------------------------------------- faceted

const FACETED_BODY = [
  [0.4, 0.272],
  [0.6, 0.272],
  [0.93, 0.335],
  [0.97, 0.365],
  [0.97, 0.925],
  [0.9, 0.996],
  [0.1, 0.996],
  [0.03, 0.925],
  [0.03, 0.365],
  [0.07, 0.335],
] as const

function facetedOutline(w: number, h: number): Outline {
  const body = poly(FACETED_BODY, w, h)
  const cap = roundedRect(0.31 * w, 0.012 * h, 0.38 * w, 0.198 * h, [0.035 * w, 0.035 * w, 0.01 * w, 0.01 * w])
  const collar = roundedRect(0.355 * w, 0.205 * h, 0.29 * w, 0.042 * h, 0.008 * w)
  const neck = poly([[0.4, 0.245], [0.6, 0.245], [0.6, 0.28], [0.4, 0.28]], w, h)
  return { body, parts: [body, neck, collar, cap] }
}

function paintFaceted(ctx: Ctx2D, w: number, h: number, c: SubjectGeometry['colors']): void {
  const { body, parts } = facetedOutline(w, h)
  const [, neck, collar, cap] = parts as [Path2D, Path2D, Path2D, Path2D]
  const P = (u: number, v: number): [number, number] => [u * w, v * h]

  // Glass shell: dark refractive edges, warmer through the middle.
  const shell = ctx.createLinearGradient(0.03 * w, 0, 0.97 * w, 0)
  shell.addColorStop(0, mix(c.glass, BLACK, 0.72))
  shell.addColorStop(0.1, mix(c.glass, c.light, 0.28))
  shell.addColorStop(0.2, mix(c.glass, BLACK, 0.35))
  shell.addColorStop(0.55, mix(c.glass, BLACK, 0.18))
  shell.addColorStop(0.8, mix(c.glass, BLACK, 0.42))
  shell.addColorStop(0.92, mix(c.glass, c.light, 0.18))
  shell.addColorStop(1, mix(c.glass, BLACK, 0.78))
  ctx.fillStyle = shell
  ctx.fill(body)

  // Liquid cavity.
  const cavity = poly(
    [
      [0.14, 0.4],
      [0.86, 0.4],
      [0.89, 0.43],
      [0.89, 0.84],
      [0.84, 0.865],
      [0.16, 0.865],
      [0.11, 0.84],
      [0.11, 0.43],
    ],
    w,
    h,
  )
  const liquid = ctx.createLinearGradient(0, 0.4 * h, 0, 0.865 * h)
  liquid.addColorStop(0, mix(c.glass, c.light, 0.42))
  liquid.addColorStop(0.18, mix(c.glass, c.light, 0.12))
  liquid.addColorStop(0.65, c.glass)
  liquid.addColorStop(1, mix(c.glass, BLACK, 0.45))
  ctx.fillStyle = liquid
  ctx.fill(cavity)
  const volume = ctx.createLinearGradient(0.11 * w, 0, 0.89 * w, 0)
  volume.addColorStop(0, 'rgba(0,0,0,0.42)')
  volume.addColorStop(0.3, 'rgba(0,0,0,0)')
  volume.addColorStop(0.62, 'rgba(0,0,0,0.05)')
  volume.addColorStop(1, 'rgba(0,0,0,0.5)')
  ctx.fillStyle = volume
  ctx.fill(cavity)

  // Air gap above the liquid and the meniscus.
  const air = poly([[0.1, 0.365], [0.9, 0.365], [0.89, 0.4], [0.11, 0.4]], w, h)
  ctx.fillStyle = mix(c.glass, c.back, 0.55, 0.85)
  ctx.fill(air)
  ctx.strokeStyle = withAlpha(c.light, 0.75)
  ctx.lineWidth = 0.0035 * h
  ctx.beginPath()
  ctx.moveTo(...P(0.13, 0.401))
  ctx.lineTo(...P(0.87, 0.401))
  ctx.stroke()

  // Thick glass base with a refracted bright edge.
  const base = poly([[0.11, 0.865], [0.89, 0.865], [0.95, 0.925], [0.885, 0.985], [0.115, 0.985], [0.05, 0.925]], w, h)
  const baseFill = ctx.createLinearGradient(0, 0.865 * h, 0, 0.99 * h)
  baseFill.addColorStop(0, mix(c.glass, c.light, 0.55, 0.85))
  baseFill.addColorStop(0.25, mix(c.glass, BLACK, 0.2, 0.75))
  baseFill.addColorStop(1, mix(c.glass, BLACK, 0.65, 0.9))
  ctx.fillStyle = baseFill
  ctx.fill(base)
  ctx.strokeStyle = withAlpha(c.light, 0.55)
  ctx.lineWidth = 0.0025 * h
  ctx.beginPath()
  ctx.moveTo(...P(0.12, 0.867))
  ctx.lineTo(...P(0.88, 0.867))
  ctx.stroke()

  // Shoulder facet catching the key light.
  const shoulder = poly([[0.4, 0.272], [0.6, 0.272], [0.93, 0.335], [0.8, 0.37], [0.2, 0.37], [0.07, 0.335]], w, h)
  const sheen = ctx.createLinearGradient(0, 0.272 * h, 0, 0.37 * h)
  sheen.addColorStop(0, withAlpha(c.light, 0.42))
  sheen.addColorStop(1, withAlpha(c.light, 0.06))
  ctx.fillStyle = sheen
  ctx.fill(shoulder)

  // Side bevels (lit left, shaded right) and the engraved central panel.
  const leftBevel = poly([[0.03, 0.365], [0.07, 0.335], [0.2, 0.37], [0.2, 0.9], [0.1, 0.996], [0.03, 0.925]], w, h)
  ctx.fillStyle = withAlpha(c.light, 0.07)
  ctx.fill(leftBevel)
  const rightBevel = poly([[0.97, 0.365], [0.93, 0.335], [0.8, 0.37], [0.8, 0.9], [0.9, 0.996], [0.97, 0.925]], w, h)
  ctx.fillStyle = 'rgba(0,0,0,0.26)'
  ctx.fill(rightBevel)
  ctx.lineWidth = 0.004 * w
  ctx.strokeStyle = withAlpha(c.light, 0.3)
  ctx.beginPath()
  ctx.moveTo(...P(0.2, 0.9))
  ctx.lineTo(...P(0.2, 0.37))
  ctx.lineTo(...P(0.8, 0.37))
  ctx.stroke()
  ctx.strokeStyle = 'rgba(0,0,0,0.38)'
  ctx.beginPath()
  ctx.moveTo(...P(0.8, 0.37))
  ctx.lineTo(...P(0.8, 0.9))
  ctx.lineTo(...P(0.2, 0.9))
  ctx.stroke()
  ctx.strokeStyle = withAlpha(c.light, 0.16)
  ctx.beginPath()
  ctx.moveTo(...P(0.2, 0.9))
  ctx.lineTo(...P(0.1, 0.996))
  ctx.moveTo(...P(0.8, 0.9))
  ctx.lineTo(...P(0.9, 0.996))
  ctx.moveTo(...P(0.2, 0.37))
  ctx.lineTo(...P(0.07, 0.335))
  ctx.moveTo(...P(0.8, 0.37))
  ctx.lineTo(...P(0.93, 0.335))
  ctx.stroke()

  // Static asymmetric reflections (part of the product, not the moving glint).
  const streak = ctx.createLinearGradient(0.075 * w, 0, 0.14 * w, 0)
  streak.addColorStop(0, withAlpha(c.light, 0))
  streak.addColorStop(0.45, withAlpha(WHITE, 0.42))
  streak.addColorStop(1, withAlpha(c.light, 0))
  ctx.fillStyle = streak
  ctx.fill(poly([[0.075, 0.38], [0.14, 0.375], [0.14, 0.88], [0.075, 0.9]], w, h))
  const streakR = ctx.createLinearGradient(0.855 * w, 0, 0.895 * w, 0)
  streakR.addColorStop(0, withAlpha(c.light, 0))
  streakR.addColorStop(0.5, withAlpha(c.light, 0.22))
  streakR.addColorStop(1, withAlpha(c.light, 0))
  ctx.fillStyle = streakR
  ctx.fill(poly([[0.855, 0.42], [0.895, 0.42], [0.895, 0.8], [0.855, 0.8]], w, h))
  // Brass reflection from the cap on the upper glass.
  const brass = ctx.createRadialGradient(0.32 * w, 0.43 * h, 0, 0.32 * w, 0.43 * h, 0.12 * w)
  brass.addColorStop(0, withAlpha(c.metal, 0.35))
  brass.addColorStop(1, withAlpha(c.metal, 0))
  ctx.fillStyle = brass
  ctx.fill(cavity)

  paintLabel(ctx, 0.34 * w, 0.565 * h, 0.32 * w, 0.1 * h, c)

  // Outer edge definition.
  ctx.lineJoin = 'round'
  ctx.lineWidth = 0.006 * w
  ctx.strokeStyle = withAlpha(c.light, 0.45)
  ctx.stroke(body)
  ctx.lineWidth = 0.002 * w
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'
  ctx.stroke(body)

  // Glass neck, brass collar and cap.
  paintNeck(ctx, neck, w, c)
  paintMetal(ctx, collar, 0.355 * w, 0.645 * w, c.metal, 0.75)
  paintMetal(ctx, cap, 0.31 * w, 0.69 * w, c.metal, 1)
  ctx.save()
  ctx.clip(cap)
  ctx.strokeStyle = 'rgba(0,0,0,0.16)'
  ctx.lineWidth = 0.004 * w
  for (let u = 0.33; u < 0.69; u += 0.024) {
    ctx.beginPath()
    ctx.moveTo(u * w, 0.03 * h)
    ctx.lineTo(u * w, 0.205 * h)
    ctx.stroke()
  }
  const capTop = ctx.createLinearGradient(0, 0.012 * h, 0, 0.05 * h)
  capTop.addColorStop(0, withAlpha(WHITE, 0.45))
  capTop.addColorStop(1, withAlpha(WHITE, 0))
  ctx.fillStyle = capTop
  ctx.fillRect(0.31 * w, 0.012 * h, 0.38 * w, 0.04 * h)
  ctx.restore()
  ctx.fillStyle = 'rgba(0,0,0,0.45)'
  ctx.fillRect(0.355 * w, 0.205 * h, 0.29 * w, 0.006 * h)
}

// ---------------------------------------------------------------- round

function roundGeometry(w: number, h: number) {
  const r = 0.47 * w
  const baseY = 0.996 * h
  const cy = baseY - r * 0.93
  return { r, cy, baseY, cx: 0.5 * w }
}

function roundOutline(w: number, h: number): Outline {
  const { r, cy, baseY, cx } = roundGeometry(w, h)
  const cut = Math.acos((baseY - cy) / r)
  const body = new Path2D()
  // Circle with a flat base: arc from the right end of the base chord around the top.
  body.arc(cx, cy, r, Math.PI / 2 - cut, Math.PI / 2 + cut, true)
  body.closePath()
  const neckTop = 0.25 * h
  const neck = poly([[0.43, neckTop / h], [0.57, neckTop / h], [0.57, (cy - r) / h + 0.02], [0.43, (cy - r) / h + 0.02]], w, h)
  const collar = roundedRect(0.39 * w, 0.215 * h, 0.22 * w, 0.045 * h, 0.01 * w)
  const cap = roundedRect(0.335 * w, 0.012 * h, 0.33 * w, 0.21 * h, 0.06 * w)
  return { body, parts: [body, neck, collar, cap] }
}

function paintRound(ctx: Ctx2D, w: number, h: number, c: SubjectGeometry['colors']): void {
  const { body, parts } = roundOutline(w, h)
  const [, neck, collar, cap] = parts as [Path2D, Path2D, Path2D, Path2D]
  const { r, cy, cx } = roundGeometry(w, h)

  const shell = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r)
  shell.addColorStop(0, mix(c.glass, c.light, 0.35))
  shell.addColorStop(0.55, mix(c.glass, BLACK, 0.12))
  shell.addColorStop(0.9, mix(c.glass, BLACK, 0.55))
  shell.addColorStop(1, mix(c.glass, BLACK, 0.75))
  ctx.fillStyle = shell
  ctx.fill(body)

  // Liquid filling the lower two thirds of an inner sphere.
  ctx.save()
  const inner = new Path2D()
  inner.arc(cx, cy, r * 0.84, 0, Math.PI * 2)
  ctx.clip(inner)
  const level = cy - r * 0.32
  const liquid = ctx.createLinearGradient(0, level, 0, cy + r)
  liquid.addColorStop(0, mix(c.glass, c.light, 0.4))
  liquid.addColorStop(0.3, c.glass)
  liquid.addColorStop(1, mix(c.glass, BLACK, 0.5))
  ctx.fillStyle = liquid
  ctx.fillRect(cx - r, level, r * 2, r * 2)
  ctx.strokeStyle = withAlpha(c.light, 0.7)
  ctx.lineWidth = 0.004 * h
  ctx.beginPath()
  ctx.moveTo(cx - r, level)
  ctx.lineTo(cx + r, level)
  ctx.stroke()
  ctx.restore()

  // Curved static reflections.
  ctx.save()
  ctx.clip(body)
  ctx.lineCap = 'round'
  ctx.strokeStyle = withAlpha(WHITE, 0.5)
  ctx.lineWidth = 0.035 * w
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.78, Math.PI * 1.08, Math.PI * 1.36)
  ctx.stroke()
  ctx.strokeStyle = withAlpha(c.light, 0.25)
  ctx.lineWidth = 0.02 * w
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.82, Math.PI * 1.78, Math.PI * 1.92)
  ctx.stroke()
  // Thick base.
  const base = ctx.createLinearGradient(0, cy + r * 0.72, 0, cy + r)
  base.addColorStop(0, withAlpha(c.light, 0.0))
  base.addColorStop(0.3, withAlpha(c.light, 0.35))
  base.addColorStop(1, 'rgba(0,0,0,0.5)')
  ctx.fillStyle = base
  ctx.fillRect(cx - r, cy + r * 0.72, r * 2, r * 0.4)
  ctx.restore()

  paintLabel(ctx, cx - 0.17 * w, cy + r * 0.05, 0.34 * w, 0.075 * h, c)

  ctx.lineWidth = 0.006 * w
  ctx.strokeStyle = withAlpha(c.light, 0.45)
  ctx.stroke(body)

  paintNeck(ctx, neck, w, c)
  paintMetal(ctx, collar, 0.39 * w, 0.61 * w, c.metal, 0.8)
  paintMetal(ctx, cap, 0.335 * w, 0.665 * w, c.metal, 1)
  ctx.save()
  ctx.clip(cap)
  const dome = ctx.createRadialGradient(0.42 * w, 0.05 * h, 0, 0.5 * w, 0.1 * h, 0.22 * w)
  dome.addColorStop(0, withAlpha(WHITE, 0.5))
  dome.addColorStop(1, withAlpha(WHITE, 0))
  ctx.fillStyle = dome
  ctx.fillRect(0.335 * w, 0.012 * h, 0.33 * w, 0.21 * h)
  ctx.restore()
}

// ---------------------------------------------------------------- shared

/** Glass neck: dark refractive edges and a bright core, like the body. */
function paintNeck(ctx: Ctx2D, neck: Path2D, w: number, c: SubjectGeometry['colors']): void {
  const g = ctx.createLinearGradient(0.4 * w, 0, 0.6 * w, 0)
  g.addColorStop(0, mix(c.glass, BLACK, 0.55, 0.95))
  g.addColorStop(0.3, mix(c.glass, c.light, 0.45, 0.9))
  g.addColorStop(0.55, mix(c.glass, c.light, 0.15, 0.85))
  g.addColorStop(1, mix(c.glass, BLACK, 0.6, 0.95))
  ctx.fillStyle = g
  ctx.fill(neck)
  ctx.lineWidth = 0.004 * w
  ctx.strokeStyle = withAlpha(c.light, 0.35)
  ctx.stroke(neck)
}

function paintMetal(ctx: Ctx2D, path: Path2D, x0: number, x1: number, metal: string, strength: number): void {
  const g = ctx.createLinearGradient(x0, 0, x1, 0)
  g.addColorStop(0, mix(metal, BLACK, 0.62))
  g.addColorStop(0.18, mix(metal, WHITE, 0.4 * strength))
  g.addColorStop(0.32, metal)
  g.addColorStop(0.62, mix(metal, BLACK, 0.25))
  g.addColorStop(0.82, mix(metal, WHITE, 0.15 * strength))
  g.addColorStop(1, mix(metal, BLACK, 0.7))
  ctx.fillStyle = g
  ctx.fill(path)
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(0,0,0,0.45)'
  ctx.stroke(path)
}

/** The product's printed label plate: ivory with brass border and an emblem. */
function paintLabel(ctx: Ctx2D, x: number, y: number, w: number, h: number, c: SubjectGeometry['colors']): void {
  ctx.save()
  ctx.fillStyle = mix(c.type, c.metal, 0.22, 0.93)
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, h * 0.06)
  ctx.fill()
  ctx.lineWidth = Math.max(1, h * 0.035)
  ctx.strokeStyle = mix(c.metal, BLACK, 0.2)
  ctx.stroke()
  ctx.lineWidth = Math.max(0.6, h * 0.012)
  ctx.strokeStyle = mix(c.metal, BLACK, 0.35, 0.8)
  ctx.beginPath()
  ctx.roundRect(x + h * 0.1, y + h * 0.1, w - h * 0.2, h - h * 0.2, h * 0.04)
  ctx.stroke()
  // Emblem: a small faceted diamond between hairlines.
  const cx = x + w / 2
  const cy = y + h / 2
  const d = h * 0.2
  ctx.fillStyle = mix(c.back, c.metal, 0.25)
  ctx.beginPath()
  ctx.moveTo(cx, cy - d)
  ctx.lineTo(cx + d * 0.7, cy)
  ctx.lineTo(cx, cy + d)
  ctx.lineTo(cx - d * 0.7, cy)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = mix(c.back, c.metal, 0.3, 0.85)
  ctx.lineWidth = Math.max(0.6, h * 0.018)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.16, cy)
  ctx.lineTo(cx - d * 1.3, cy)
  ctx.moveTo(cx + d * 1.3, cy)
  ctx.lineTo(x + w * 0.84, cy)
  ctx.stroke()
  // Sheen across the label so it reads as part of the glass surface.
  const sheen = ctx.createLinearGradient(x, y, x + w, y + h)
  sheen.addColorStop(0, withAlpha(WHITE, 0.18))
  sheen.addColorStop(0.5, withAlpha(WHITE, 0))
  sheen.addColorStop(1, 'rgba(0,0,0,0.12)')
  ctx.fillStyle = sheen
  ctx.fillRect(x, y, w, h)
  ctx.restore()
}
