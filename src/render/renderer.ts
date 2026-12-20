// The one Canvas 2D renderer, shared by Studio preview and (later) frame capture.
// Input: an EvaluatedScene. Output: pixels of the clean advertisement only —
// environmental lighting is never painted here.
import type { EvaluatedScene, ImageRef, SubjectGeometry } from '../core/evaluate.ts'
import { bottleKey, renderBottleSprites, type BottleSprites } from './bottle.ts'
import { drawDust } from './dust.ts'
import { drawGlint, drawShadow, drawTrail } from './effects.ts'
import { renderStageSprite, stageKey } from './stage.ts'
import { SpriteCache, context2d, createSurface, type Ctx2D, type Surface } from './surface.ts'
import { drawText, type TextReport } from './text.ts'

export type RenderReport = { text: TextReport[]; ms: number; missingImages: string[] }

/** Supplies decoded project-local images by relative path. Loading and I/O stay outside the renderer. */
export type ImageSource = {
  /** For a video asset, `frame` is the integer frame wanted; the source may return its latest decoded frame. */
  get(ref: ImageRef, frame?: number): (CanvasImageSource & { width: number; height: number }) | undefined
}

const NO_IMAGES: ImageSource = { get: () => undefined }

export class SceneRenderer {
  private sprites = new SpriteCache(24)
  private bottles = new Map<string, BottleSprites>()

  constructor(private images: ImageSource = NO_IMAGES) {}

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
    const missingImages: string[] = []
    for (const op of scene.ops) {
      if (op.opacity <= 0) continue
      switch (op.type) {
        case 'stoneStage': {
          const key = stageKey(op, scale, W, H)
          const [bx, by] = op.backdropOffset
          ctx.save()
          ctx.globalAlpha = op.opacity
          if (bx === 0 && by === 0) {
            // No viewer parallax: one sprite, byte-identical to the authored render.
            const sprite = this.sprites.get(key, () => renderStageSprite(op, scale, W, H))
            ctx.drawImage(sprite, op.rect.x + op.offset[0], op.rect.y + op.offset[1], op.rect.w, op.rect.h)
          } else {
            // Viewer parallax: the far backdrop moves; the plinth under the product stays.
            const back = this.sprites.get(`${key}|back`, () => renderStageSprite(op, scale, W, H, 'back'))
            const front = this.sprites.get(`${key}|front`, () => renderStageSprite(op, scale, W, H, 'front'))
            ctx.drawImage(back, op.rect.x + op.offset[0] + bx, op.rect.y + op.offset[1] + by, op.rect.w, op.rect.h)
            ctx.drawImage(front, op.rect.x + op.offset[0], op.rect.y + op.offset[1], op.rect.w, op.rect.h)
          }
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
        case 'image': {
          const img = this.images.get(op.image)
          if (!img) {
            missingImages.push(op.image.path)
            break
          }
          this.withSubjectTransform(ctx, op.anchor, op.rotation, () => {
            ctx.globalAlpha = op.opacity
            ctx.drawImage(img, op.rect.x, op.rect.y, op.rect.w, op.rect.h)
          })
          break
        }
        case 'video': {
          const img = this.images.get(op.video, op.frame)
          if (!img) {
            missingImages.push(op.video.path)
            break
          }
          ctx.drawImage(img, op.rect.x, op.rect.y, op.rect.w, op.rect.h)
          break
        }
        case 'goldDust':
          drawDust(ctx, op)
          break
        case 'shadow':
          drawShadow(ctx, op)
          break
        case 'glint': {
          const b = this.maskFor(op.subject, scale)
          if (!b) break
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
    return { text, ms: t1 - t0, missingImages }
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

  /** Alpha mask of the subject: the built-in silhouette or the imported image's own alpha. */
  private maskFor(subject: SubjectGeometry, scale: number): { mask: Surface; pad: number } | undefined {
    if (subject.shape !== 'image') return this.bottle(subject, scale)
    const ref = subject.image
    const img = ref && this.images.get(ref)
    if (!ref || !img) return undefined
    const pad = 2
    const key = ['mask', ref.path, scale.toFixed(4), subject.rect.w.toFixed(2), subject.rect.h.toFixed(2)].join('|')
    const mask = this.sprites.get(key, () => {
      const surface = createSurface(subject.rect.w * scale + pad * 2, subject.rect.h * scale + pad * 2)
      const m = context2d(surface)
      m.drawImage(img, pad, pad, subject.rect.w * scale, subject.rect.h * scale)
      m.globalCompositeOperation = 'source-in'
      m.fillStyle = '#fff'
      m.fillRect(0, 0, surface.width, surface.height)
      return surface
    })
    return { mask, pad }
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
