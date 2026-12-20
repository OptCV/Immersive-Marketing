// Built-in `stoneStage` generator: plum backdrop, soft horizon and a dark
// stone plinth. Drawn once per scale into a sprite that covers the overscan
// rectangle, so the set stays complete when the backdrop moves.
import type { DrawOp } from '../core/evaluate.ts'
import { mulberry32 } from '../core/rng.ts'
import { BLACK, mix, rgbOf, withAlpha } from './color.ts'
import { context2d, createSurface, type Ctx2D, type Surface } from './surface.ts'

export type StageOp = Extract<DrawOp, { type: 'stoneStage' }>

export function stageKey(op: StageOp, scale: number, canvasW: number, canvasH: number): string {
  const { rect, groundX, groundY, plinthRadius, textureSeed, colors } = op
  return ['stage', scale.toFixed(4), canvasW, canvasH, rect.x, rect.y, rect.w, rect.h, groundX, groundY, plinthRadius, textureSeed, colors.back, colors.light, colors.metal].join('|')
}

/** 'back' = far backdrop (moves with viewer parallax), 'front' = plinth, grain and vignette (fixed). */
export type StagePart = 'all' | 'back' | 'front'

export function renderStageSprite(op: StageOp, scale: number, W: number, H: number, part: StagePart = 'all'): Surface {
  const { rect } = op
  const surface = createSurface(rect.w * scale, rect.h * scale)
  const ctx = context2d(surface)
  ctx.scale(scale, scale)
  ctx.translate(-rect.x, -rect.y)
  paintStage(ctx, op, W, H, part)
  return surface
}

function paintStage(ctx: Ctx2D, op: StageOp, W: number, H: number, part: StagePart = 'all'): void {
  const { rect, groundY: g, colors } = op
  const { back, light, metal } = colors
  const horizon = g - 0.085 * H
  const x0 = rect.x
  const y0 = rect.y
  const x1 = rect.x + rect.w
  const y1 = rect.y + rect.h
  const at = (y: number) => Math.min(1, Math.max(0, (y - y0) / rect.h))

  if (part !== 'front') {
  // Backdrop: deep plum, warming toward the horizon, darker floor below it.
  const sky = ctx.createLinearGradient(0, y0, 0, y1)
  sky.addColorStop(0, mix(back, BLACK, 0.62))
  sky.addColorStop(at(0.18 * H), mix(back, BLACK, 0.3))
  sky.addColorStop(at(horizon - 0.12 * H), back)
  sky.addColorStop(at(horizon - 0.004 * H), mix(back, light, 0.13))
  sky.addColorStop(at(horizon + 0.004 * H), mix(back, BLACK, 0.38))
  sky.addColorStop(at(g + 0.12 * H), mix(back, BLACK, 0.62))
  sky.addColorStop(1, mix(back, BLACK, 0.8))
  ctx.fillStyle = sky
  ctx.fillRect(x0, y0, rect.w, rect.h)

  // Warm key light behind the product.
  // Everything that belongs to the set is placed relative to the product's ground point.
  const gx = op.groundX
  const r = op.plinthRadius
  const keyY = g - 0.28 * H
  const halo = ctx.createRadialGradient(gx, keyY, 0, gx, keyY, H * 0.6)
  halo.addColorStop(0, withAlpha(light, 0.22))
  halo.addColorStop(0.35, withAlpha(light, 0.08))
  halo.addColorStop(1, withAlpha(light, 0))
  ctx.fillStyle = halo
  ctx.fillRect(x0, y0, rect.w, rect.h)

  // A soft vertical shaft from above.
  ctx.save()
  const shaft = ctx.createLinearGradient(0, y0, 0, horizon)
  shaft.addColorStop(0, withAlpha(light, 0.07))
  shaft.addColorStop(1, withAlpha(light, 0.015))
  ctx.fillStyle = shaft
  ctx.beginPath()
  ctx.moveTo(gx - r * 0.27, y0)
  ctx.lineTo(gx + r * 0.27, y0)
  ctx.lineTo(gx + r * 0.973, horizon)
  ctx.lineTo(gx - r * 0.973, horizon)
  ctx.closePath()
  ctx.filter = `blur(${Math.round(W * 0.03)}px)`
  ctx.fill()
  ctx.restore()

  // Horizon glow line and floor sheen.
  const band = ctx.createLinearGradient(0, horizon - 0.02 * H, 0, horizon + 0.02 * H)
  band.addColorStop(0, withAlpha(light, 0))
  band.addColorStop(0.5, withAlpha(light, 0.09))
  band.addColorStop(1, withAlpha(light, 0))
  ctx.fillStyle = band
  ctx.fillRect(x0, horizon - 0.02 * H, rect.w, 0.04 * H)

  ctx.save()
  ctx.translate(gx, horizon + 0.03 * H)
  ctx.scale(1, 0.18)
  const sheen = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.89)
  sheen.addColorStop(0, withAlpha(light, 0.1))
  sheen.addColorStop(1, withAlpha(light, 0))
  ctx.fillStyle = sheen
  ctx.fillRect(-W, -W, W * 2, W * 2)
  ctx.restore()

  }
  if (part === 'back') return
  paintPlinth(ctx, op, W, H, y1)

  // Fine grain to avoid banding in the dark gradients.
  const grain = mulberry32(op.textureSeed ^ 0x9e3779b9)
  for (let i = 0; i < 2600; i++) {
    const gx = x0 + grain() * rect.w
    const gy = y0 + grain() * rect.h
    ctx.fillStyle = grain() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.05)'
    ctx.fillRect(gx, gy, 1.6, 1.6)
  }

  // Vignette.
  const vignette = ctx.createRadialGradient(W * 0.5, H * 0.46, H * 0.3, W * 0.5, H * 0.46, H * 0.85)
  vignette.addColorStop(0, 'rgba(0,0,0,0)')
  vignette.addColorStop(1, 'rgba(0,0,0,0.6)')
  ctx.fillStyle = vignette
  ctx.fillRect(x0, y0, rect.w, rect.h)

  // Metal reference so the brass tone belongs to the set, very subtle at the floor.
  ctx.fillStyle = withAlpha(metal, 0.015)
  ctx.fillRect(x0, horizon, rect.w, y1 - horizon)
}

function paintPlinth(ctx: Ctx2D, op: StageOp, W: number, H: number, bottom: number): void {
  const { back, light, metal } = op.colors
  const stone = mix(back, '#6A6366', 0.42)
  const stoneRgb = rgbOf(stone)
  const cx = op.groundX
  const top = op.groundY
  const rx = op.plinthRadius
  const ry = H * 0.03

  const body = new Path2D()
  body.moveTo(cx + rx, top)
  body.ellipse(cx, top, rx, ry, 0, 0, Math.PI)
  body.lineTo(cx - rx, bottom)
  body.lineTo(cx + rx, bottom)
  body.closePath()

  // Soft shadow the plinth casts onto the floor and backdrop.
  ctx.save()
  ctx.filter = `blur(${Math.round(W * 0.025)}px)`
  ctx.fillStyle = 'rgba(0,0,0,0.55)'
  ctx.fillRect(cx - rx * 1.06, top - ry * 0.4, rx * 2.12, bottom - top)
  ctx.restore()

  const shade = (k: number) => `rgb(${stoneRgb.map((v) => Math.round(v * k)).join(',')})`
  const sides = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0)
  sides.addColorStop(0, shade(0.32))
  sides.addColorStop(0.2, shade(0.95))
  sides.addColorStop(0.42, shade(0.8))
  sides.addColorStop(0.78, shade(0.45))
  sides.addColorStop(1, shade(0.22))
  ctx.fillStyle = sides
  ctx.fill(body)

  const fall = ctx.createLinearGradient(0, top, 0, top + 0.28 * H)
  fall.addColorStop(0, 'rgba(0,0,0,0)')
  fall.addColorStop(1, 'rgba(0,0,0,0.6)')
  ctx.fillStyle = fall
  ctx.fill(body)

  // Top face, lit from above by the warm key.
  const topFace = new Path2D()
  topFace.ellipse(cx, top, rx, ry, 0, 0, Math.PI * 2)
  ctx.save()
  ctx.translate(cx, top)
  ctx.scale(1, ry / rx)
  const lit = ctx.createRadialGradient(-rx * 0.1, 0, 0, 0, 0, rx)
  lit.addColorStop(0, mix(stone, light, 0.34))
  lit.addColorStop(0.55, mix(stone, light, 0.16))
  lit.addColorStop(1, shade(0.95))
  ctx.restore()
  ctx.save()
  ctx.translate(cx, top)
  ctx.scale(1, ry / rx)
  ctx.fillStyle = lit
  ctx.beginPath()
  ctx.arc(0, 0, rx, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Stone texture: seeded speckles and a few veins, clipped to the plinth.
  const rnd = mulberry32(op.textureSeed)
  ctx.save()
  const clip = new Path2D()
  clip.addPath(body)
  clip.addPath(topFace)
  ctx.clip(clip)
  for (let i = 0; i < 1500; i++) {
    const sx = cx - rx + rnd() * rx * 2
    const sy = top - ry + rnd() * (bottom - top + ry)
    const r = 0.5 + rnd() * 1.6
    ctx.fillStyle = rnd() < 0.45 ? withAlpha(light, 0.03 + rnd() * 0.05) : `rgba(0,0,0,${(0.08 + rnd() * 0.12).toFixed(3)})`
    ctx.beginPath()
    ctx.arc(sx, sy, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.lineCap = 'round'
  for (let i = 0; i < 5; i++) {
    const sx = cx - rx + rnd() * rx * 2
    const sy = top + rnd() * 0.1 * H
    ctx.strokeStyle = mix(stone, metal, 0.35, 0.09 + rnd() * 0.07)
    ctx.lineWidth = 0.8 + rnd() * 1.4
    ctx.beginPath()
    ctx.moveTo(sx, sy)
    ctx.bezierCurveTo(
      sx + (rnd() - 0.5) * 160,
      sy + 60 + rnd() * 80,
      sx + (rnd() - 0.5) * 220,
      sy + 140 + rnd() * 120,
      sx + (rnd() - 0.5) * 260,
      sy + 260 + rnd() * 200,
    )
    ctx.stroke()
  }
  ctx.restore()

  // Polished front lip catching the light.
  ctx.save()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = withAlpha(light, 0.32)
  ctx.beginPath()
  ctx.ellipse(cx, top, rx, ry, 0, Math.PI * 0.08, Math.PI * 0.92)
  ctx.stroke()
  ctx.lineWidth = 1.2
  ctx.strokeStyle = withAlpha(light, 0.14)
  ctx.beginPath()
  ctx.ellipse(cx, top, rx, ry, 0, Math.PI * 1.05, Math.PI * 1.95)
  ctx.stroke()
  const lip = ctx.createLinearGradient(0, top, 0, top + ry * 2.6)
  lip.addColorStop(0, withAlpha(light, 0.1))
  lip.addColorStop(1, withAlpha(light, 0))
  ctx.fillStyle = lip
  ctx.beginPath()
  ctx.ellipse(cx, top, rx, ry, 0, 0, Math.PI)
  ctx.lineTo(cx - rx, top + ry * 2.6)
  ctx.lineTo(cx + rx, top + ry * 2.6)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}
