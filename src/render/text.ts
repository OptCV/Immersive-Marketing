// Branding text: literal content, local typefaces, centered by default.
import type { DrawOp } from '../core/evaluate.ts'
import { FONT_STACK, FONT_WEIGHT } from './fonts.ts'
import type { Ctx2D } from './surface.ts'

type TextOp = Extract<DrawOp, { type: 'text' }>

export type TextReport = { elementId: string; width: number; maxWidth: number; overflow: boolean }

export function drawText(ctx: Ctx2D, op: TextOp): TextReport {
  ctx.save()
  ctx.globalAlpha = op.opacity
  ctx.font = `${FONT_WEIGHT[op.typeface]} ${op.fontPx}px ${FONT_STACK[op.typeface]}`
  const spacing = op.letterSpacingEm * op.fontPx
  ctx.letterSpacing = `${spacing}px`
  ctx.textAlign = op.align
  ctx.textBaseline = 'middle'
  const width = ctx.measureText(op.content).width
  // letterSpacing adds trailing space after the last glyph; re-center.
  const x = op.align === 'center' ? op.x + spacing / 2 : op.align === 'right' ? op.x + spacing : op.x
  ctx.shadowColor = 'rgba(0,0,0,0.45)'
  ctx.shadowBlur = op.fontPx * 0.35
  ctx.fillStyle = op.color
  if (op.opacity > 0) ctx.fillText(op.content, x, op.y)
  ctx.restore()
  return { elementId: op.elementId, width, maxWidth: op.maxWidth, overflow: width - spacing > op.maxWidth }
}
