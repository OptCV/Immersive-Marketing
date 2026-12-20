// The one Canvas 2D renderer, shared by Studio preview and (later) frame capture.
// Input: an EvaluatedScene. Output: pixels of the clean advertisement only —
// environmental lighting is never painted here.
import type { EvaluatedScene, ImageRef, ModelRef, SubjectGeometry } from '../core/evaluate.ts'
import { bottleKey, renderBottleSprites, type BottleSprites } from './bottle.ts'
import { drawDust } from './dust.ts'
import { drawGlint, drawShadow, drawTrail } from './effects.ts'
import { renderStageSprite, stageKey } from './stage.ts'
import { SpriteCache, context2d, createSurface, type Ctx2D, type Surface } from './surface.ts'
import { drawText, type TextReport } from './text.ts'

export type RenderReport = {
  text: TextReport[]
  ms: number
  missingImages: string[]
  /** 3D subjects still loading (capture waits; preview redraws when ready). */
  missingModels: string[]
  /** 3D subjects drawn from their still fallback (or a placeholder) because 3D is unavailable. Never an approved motion render. */
  modelFallbacks: { elementId: string; reason: string; still: boolean }[]
}

export type ModelImage = CanvasImageSource & { width: number; height: number }

/**
 * Renders 3D subjects (D38). Implemented outside this module (src/render3d,
 * Three.js), so the shared Canvas renderer stays free of WebGL. `get` returns
 * a transparent image exactly pixelW × pixelH, framed to the model's fixed
 * envelope with the base at the bottom centre, for the pose in `model`.
 */
export type ModelSource = {
  get(model: ModelRef, pixelW: number, pixelH: number): { state: 'ready'; image: ModelImage } | { state: 'loading' } | { state: 'unavailable'; reason: string }
}

const NO_MODELS: ModelSource = { get: () => ({ state: 'unavailable', reason: '3D rendering is not available in this view' }) }

/** Supplies decoded project-local images by relative path. Loading and I/O stay outside the renderer. */
export type ImageSource = {
  /** For a video asset, `frame` is the integer frame wanted; the source may return its latest decoded frame. */
  get(ref: ImageRef, frame?: number): (CanvasImageSource & { width: number; height: number }) | undefined
}

const NO_IMAGES: ImageSource = { get: () => undefined }

export class SceneRenderer {
  private sprites = new SpriteCache(24)
  private bottles = new Map<string, BottleSprites>()

  constructor(
    private images: ImageSource = NO_IMAGES,
    private models: ModelSource = NO_MODELS,
  ) {}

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
    const missingModels: string[] = []
    const modelFallbacks: RenderReport['modelFallbacks'] = []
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
        case 'model3d': {
          const model = op.subject.model!
          const r = this.modelImage(model, op.subject, scale)
          this.withSubjectTransform(ctx, op.subject.anchor, op.subject.rotation, () => {
            ctx.globalAlpha = op.opacity
            if (r.state === 'ready') {
              ctx.drawImage(r.image, op.subject.rect.x, op.subject.rect.y, op.subject.rect.w, op.subject.rect.h)
              return
            }
            if (r.state === 'loading') {
              missingModels.push(model.path)
              return
            }
            const still = model.fallback && this.images.get(model.fallback)
            if (model.fallback && !still) missingImages.push(model.fallback.path)
            if (still) ctx.drawImage(still, op.subject.rect.x, op.subject.rect.y, op.subject.rect.w, op.subject.rect.h)
            else if (!model.fallback) drawModelPlaceholder(ctx, op.subject)
            modelFallbacks.push({ elementId: op.elementId, reason: r.reason, still: !!still })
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
    return { text, ms: t1 - t0, missingImages, missingModels, modelFallbacks }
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

  /** The 3D render at the pixel size of the subject's rect. */
  private modelImage(model: ModelRef, subject: SubjectGeometry, scale: number) {
    return this.models.get(model, Math.max(1, Math.round(subject.rect.w * scale)), Math.max(1, Math.round(subject.rect.h * scale)))
  }

  /** Alpha mask of the subject: the built-in silhouette, the imported image's own alpha, or the 3D render's alpha at the current pose. */
  private maskFor(subject: SubjectGeometry, scale: number): { mask: Surface; pad: number } | undefined {
    if (subject.shape !== 'image' && subject.shape !== 'model') return this.bottle(subject, scale)
    let img: ModelImage | undefined
    let id: string
    if (subject.shape === 'model' && subject.model) {
      const r = this.modelImage(subject.model, subject, scale)
      // Without 3D, the still fallback's alpha is the (neutral-pose) mask.
      img = r.state === 'ready' ? r.image : subject.model.fallback ? this.images.get(subject.model.fallback) : undefined
      id = r.state === 'ready' ? `model|${subject.model.path}|${subject.model.yawDeg.toFixed(3)}|${subject.model.tint}` : `still|${subject.model.fallback?.path}`
    } else {
      const ref = subject.image
      img = ref ? this.images.get(ref) : undefined
      id = ref?.path ?? ''
    }
    if (!img) return undefined
    const pad = 2
    const key = ['mask', id, scale.toFixed(4), subject.rect.w.toFixed(2), subject.rect.h.toFixed(2)].join('|')
    const mask = this.sprites.get(key, () => {
      const surface = createSurface(subject.rect.w * scale + pad * 2, subject.rect.h * scale + pad * 2)
      const m = context2d(surface)
      m.drawImage(img!, pad, pad, subject.rect.w * scale, subject.rect.h * scale)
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

/** A clearly labelled outline when a 3D subject has neither WebGL nor a still fallback. */
function drawModelPlaceholder(ctx: Ctx2D, subject: SubjectGeometry): void {
  const { x, y, w, h } = subject.rect
  ctx.save()
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'
  ctx.lineWidth = Math.max(2, w * 0.006)
  ctx.setLineDash([w * 0.04, w * 0.03])
  ctx.strokeRect(x, y, w, h)
  ctx.setLineDash([])
  ctx.fillStyle = 'rgba(255,255,255,0.8)'
  ctx.font = `600 ${Math.round(w * 0.07)}px sans-serif`
  ctx.textAlign = 'center'
  ctx.fillText('3D unavailable', x + w / 2, y + h / 2)
  ctx.restore()
}
