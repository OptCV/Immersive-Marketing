// The one Canvas 2D renderer, shared by Studio preview and (later) frame capture.
// Input: an EvaluatedScene. Output: pixels of the clean advertisement only —
// environmental lighting is never painted here.
import type { EvaluatedScene } from '../core/evaluate.ts'
import { bottleKey, renderBottleSprites, type BottleSprites } from './bottle.ts'
import { drawDust } from './dust.ts'
import { drawGlint, drawShadow, drawTrail } from './effects.ts'
import { renderStageSprite, stageKey } from './stage.ts'
import { SpriteCache, type Ctx2D, type Surface } from './surface.ts'
import { drawText, type TextReport } from './text.ts'

export type RenderReport = { text: TextReport[]; ms: number }

export class SceneRenderer {
  private sprites = new SpriteCache(24)
  private bottles = new Map<string, BottleSprites>()

  /** Render `scene` into a context whose backing store is `pixelWidth` wide. */
  render(ctx: Ctx2D, scene: EvaluatedScene, pixelWidth: number): RenderReport {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0
    const scale = pixelWidth / scene.width
    const W = scene.width
    const H = scene.height
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, Math.ceil(W * scale), Math.ceil(H * scale))
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.beginPath()
    ctx.rect(0, 0, W, H)
    ctx.clip()

    const text: TextReport[] = []
    for (const op of scene.ops) {
      if (op.opacity <= 0) continue
      switch (op.type) {
        case 'stoneStage': {
          const sprite = this.sprites.get(stageKey(op, scale, W, H), () => renderStageSprite(op, scale, W, H))
          ctx.save()
          ctx.globalAlpha = op.opacity
          ctx.drawImage(sprite, op.rect.x + op.offset[0], op.rect.y + op.offset[1], op.rect.w, op.rect.h)
          ctx.restore()
          break
        }
        case 'perfumeBottle': {
          const b = this.bottle(op.subject, scale)
          this.withSubjectTransform(ctx, op.subject.anchor, op.subject.rotation, () => {
            ctx.globalAlpha = op.opacity
            this.drawSprite(ctx, b.sprite, b.pad, op.subject.rect, scale)
          })
          break
        }
        case 'goldDust':
          drawDust(ctx, op)
          break
        case 'shadow':
          drawShadow(ctx, op)
          break
        case 'glint': {
          const b = this.bottle(op.subject, scale)
          this.withSubjectTransform(ctx, op.subject.anchor, op.subject.rotation, () => drawGlint(ctx, op, b.mask, b.pad, scale))
          break
        }
        case 'trail':
          drawTrail(ctx, op)
          break
        case 'text':
          text.push(drawText(ctx, op))
          break
      }
    }
    ctx.restore()
    const t1 = typeof performance !== 'undefined' ? performance.now() : 0
    return { text, ms: t1 - t0 }
  }

  private bottle(subject: Parameters<typeof bottleKey>[0], scale: number): BottleSprites {
    const key = bottleKey(subject, scale)
    let hit = this.bottles.get(key)
    if (!hit) {
      hit = renderBottleSprites(subject, scale)
      this.bottles.set(key, hit)
      while (this.bottles.size > 8) this.bottles.delete(this.bottles.keys().next().value as string)
    }
    return hit
  }

  private drawSprite(ctx: Ctx2D, sprite: Surface, pad: number, rect: { x: number; y: number }, scale: number): void {
    ctx.drawImage(sprite, rect.x - pad / scale, rect.y - pad / scale, sprite.width / scale, sprite.height / scale)
  }

  private withSubjectTransform(ctx: Ctx2D, anchor: readonly [number, number], rotation: number, draw: () => void): void {
    ctx.save()
    if (rotation) {
      ctx.translate(anchor[0], anchor[1])
      ctx.rotate((rotation * Math.PI) / 180)
      ctx.translate(-anchor[0], -anchor[1])
    }
    draw()
    ctx.restore()
  }

  dispose(): void {
    this.sprites.clear()
    this.bottles.clear()
  }
}
