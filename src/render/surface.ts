// Offscreen surfaces and a small bounded cache for static artwork sprites.
export type Surface = HTMLCanvasElement | OffscreenCanvas
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export function createSurface(width: number, height: number): Surface {
  const w = Math.max(1, Math.ceil(width))
  const h = Math.max(1, Math.ceil(height))
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas
}

export function context2d(surface: Surface): Ctx2D {
  const ctx = surface.getContext('2d') as Ctx2D | null
  if (!ctx) throw new Error('Canvas 2D is not available in this browser')
  return ctx
}

export class SpriteCache {
  private map = new Map<string, Surface>()
  constructor(private limit = 32) {}
  get(key: string, build: () => Surface): Surface {
    const hit = this.map.get(key)
    if (hit) {
      this.map.delete(key)
      this.map.set(key, hit)
      return hit
    }
    const made = build()
    this.map.set(key, made)
    while (this.map.size > this.limit) this.map.delete(this.map.keys().next().value as string)
    return made
  }
  clear(): void {
    this.map.clear()
  }
}
