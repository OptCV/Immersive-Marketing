// Built-in `goldDust` particles: positions come from the evaluator; this only paints them.
import type { DrawOp } from '../core/evaluate.ts'
import { WHITE, mix, withAlpha } from './color.ts'
import type { Ctx2D } from './surface.ts'

type DustOp = Extract<DrawOp, { type: 'goldDust' }>

export function drawDust(ctx: Ctx2D, op: DustOp): void {
  ctx.save()
  ctx.globalCompositeOperation = 'screen'
  for (const p of op.particles) {
    const a = p.a * op.opacity
    if (a <= 0.002) continue
    if (op.plane === 'back') {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 2.6)
      g.addColorStop(0, mix(op.color, WHITE, 0.5, a))
      g.addColorStop(0.35, withAlpha(op.color, a * 0.7))
      g.addColorStop(1, withAlpha(op.glow, 0))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.r * 2.6, 0, Math.PI * 2)
      ctx.fill()
    } else {
      // Out-of-focus foreground motes: soft discs with a faint rim.
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r)
      g.addColorStop(0, withAlpha(op.color, a * 0.32))
      g.addColorStop(0.8, withAlpha(op.glow, a * 0.24))
      g.addColorStop(1, withAlpha(op.glow, 0))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}
