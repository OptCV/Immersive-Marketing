// Visual-effect drawing: contact shadow, alpha-masked glint and light trail.
import type { DrawOp, Point } from '../core/evaluate.ts'
import { WHITE, withAlpha } from './color.ts'
import { context2d, createSurface, type Ctx2D, type Surface } from './surface.ts'

type ShadowOp = Extract<DrawOp, { type: 'shadow' }>
type GlintOp = Extract<DrawOp, { type: 'glint' }>
type TrailOp = Extract<DrawOp, { type: 'trail' }>

export function drawShadow(ctx: Ctx2D, op: ShadowOp): void {
  const { anchor } = op.subject
  // A 3D subject's contact shadow follows its current silhouette width (it changes as the product turns).
  const rect = { w: op.subject.footprintW ?? op.subject.rect.w }
  const [ax, ay] = anchor
  ctx.save()
  ctx.globalAlpha = op.opacity
  // Wide soft falloff.
  ctx.translate(ax, ay)
  ctx.scale(1, 0.085)
  const soft = ctx.createRadialGradient(0, 0, 0, 0, 0, rect.w * 0.62)
  soft.addColorStop(0, withAlpha(op.color, 0.62))
  soft.addColorStop(0.55, withAlpha(op.color, 0.3))
  soft.addColorStop(1, withAlpha(op.color, 0))
  ctx.fillStyle = soft
  ctx.beginPath()
  ctx.arc(0, 0, rect.w * 0.62, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  // Tight contact core right under the base.
  ctx.save()
  ctx.globalAlpha = op.opacity
  ctx.translate(ax, ay)
  ctx.scale(1, 0.05)
  const core = ctx.createRadialGradient(0, 0, 0, 0, 0, rect.w * 0.46)
  core.addColorStop(0, withAlpha(op.color, 0.85))
  core.addColorStop(0.8, withAlpha(op.color, 0.5))
  core.addColorStop(1, withAlpha(op.color, 0))
  ctx.fillStyle = core
  ctx.beginPath()
  ctx.arc(0, 0, rect.w * 0.46, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/**
 * The moving glint: a diagonal band swept by `progress`, clipped to the
 * subject's alpha mask offscreen. The subject itself is never drawn here.
 */
export function drawGlint(ctx: Ctx2D, op: GlintOp, mask: Surface, pad: number, scale: number): void {
  if (op.opacity <= 0) return
  const { rect } = op.subject
  const layer = createSurface(mask.width, mask.height)
  const g = context2d(layer)
  g.translate(pad, pad)
  g.scale(scale, scale)
  const w = rect.w
  const h = rect.h
  // progress 0 enters at the left, ~0.9 crosses the right facet, 1 has just left the glass.
  const cx = -0.2 * w + op.progress * 1.3 * w
  g.save()
  g.translate(cx, h * 0.5)
  g.rotate((-24 * Math.PI) / 180)
  const band = g.createLinearGradient(-0.2 * w, 0, 0.2 * w, 0)
  band.addColorStop(0, withAlpha(op.color, 0))
  band.addColorStop(0.32, withAlpha(op.color, 0.35))
  band.addColorStop(0.47, withAlpha(WHITE, 0.95))
  band.addColorStop(0.53, withAlpha(WHITE, 0.95))
  band.addColorStop(0.68, withAlpha(op.color, 0.35))
  band.addColorStop(1, withAlpha(op.color, 0))
  g.fillStyle = band
  g.fillRect(-0.2 * w, -h, 0.4 * w, h * 2)
  const thin = g.createLinearGradient(0.24 * w, 0, 0.3 * w, 0)
  thin.addColorStop(0, withAlpha(op.color, 0))
  thin.addColorStop(0.5, withAlpha(op.color, 0.55))
  thin.addColorStop(1, withAlpha(op.color, 0))
  g.fillStyle = thin
  g.fillRect(0.24 * w, -h, 0.06 * w, h * 2)
  g.restore()
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.globalCompositeOperation = 'destination-in'
  g.drawImage(mask, 0, 0)

  ctx.save()
  ctx.globalAlpha = op.opacity
  ctx.globalCompositeOperation = 'screen'
  ctx.drawImage(layer, rect.x - pad / scale, rect.y - pad / scale, mask.width / scale, mask.height / scale)
  ctx.restore()
}

function pathLengths(points: readonly Point[]): number[] {
  const out = [0]
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]!
    const [x1, y1] = points[i]!
    out.push(out[i - 1]! + Math.hypot(x1 - x0, y1 - y0))
  }
  return out
}

function pointAt(points: readonly Point[], lengths: number[], s: number): Point {
  const total = lengths[lengths.length - 1]!
  const target = Math.max(0, Math.min(1, s)) * total
  for (let i = 1; i < lengths.length; i++) {
    if (lengths[i]! >= target) {
      const a = points[i - 1]!
      const b = points[i]!
      const t = (target - lengths[i - 1]!) / Math.max(1e-6, lengths[i]! - lengths[i - 1]!)
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    }
  }
  return points[points.length - 1]!
}

/** Light trail leaving the product toward a display edge. */
export function drawTrail(ctx: Ctx2D, op: TrailOp): void {
  const strength = op.intensity * op.opacity
  if (strength <= 0.001 || op.head <= op.tail) return
  const lengths = pathLengths(op.path)
  const steps = 40
  const pts: Point[] = []
  for (let i = 0; i <= steps; i++) pts.push(pointAt(op.path, lengths, op.tail + ((op.head - op.tail) * i) / steps))
  const tailPt = pts[0]!
  const headPt = pts[pts.length - 1]!

  ctx.save()
  ctx.globalCompositeOperation = 'screen'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const passes: [number, number, string][] = [
    [64, 0.12, op.color],
    [28, 0.3, op.color],
    [11, 0.7, op.color],
    [4, 1, WHITE],
  ]
  for (const [width, alpha, color] of passes) {
    const grad = ctx.createLinearGradient(tailPt[0], tailPt[1], headPt[0], headPt[1])
    grad.addColorStop(0, withAlpha(color, 0))
    grad.addColorStop(0.55, withAlpha(color, alpha * strength * 0.6))
    grad.addColorStop(1, withAlpha(color, alpha * strength))
    ctx.strokeStyle = grad
    ctx.lineWidth = width
    ctx.beginPath()
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
    ctx.stroke()
  }
  // Flare at the head; at the peak it sits on the display border.
  const r = 36 + 44 * strength
  const flare = ctx.createRadialGradient(headPt[0], headPt[1], 0, headPt[0], headPt[1], r)
  flare.addColorStop(0, withAlpha(WHITE, 0.95 * strength))
  flare.addColorStop(0.2, withAlpha(op.color, 0.6 * strength))
  flare.addColorStop(0.5, withAlpha(op.color, 0.15 * strength))
  flare.addColorStop(1, withAlpha(op.color, 0))
  ctx.fillStyle = flare
  ctx.beginPath()
  ctx.arc(headPt[0], headPt[1], r, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}
