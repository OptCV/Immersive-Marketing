// Simulated wall around the display: neutral surface, diffuse halo from the
// logical zone colors, the monitor bezel and an optional zone overlay.
// Drawn on its own canvas; the clean ad canvas sits on top, untouched.
import { zonesFor, type EdgeLayout } from '../lighting/layout.ts'
import type { Rect } from '../core/evaluate.ts'
import { context2d, createSurface, type Ctx2D, type Surface } from './surface.ts'

export type WallOptions = {
  width: number
  height: number
  /** Screen (active image) rectangle in wall-canvas pixels. */
  screen: Rect
  bezel: number
  layout: EdgeLayout
  rgb: Uint8Array
  lightOn: boolean
  showZones: boolean
}

let lightBuffer: Surface | null = null

export function drawWall(ctx: Ctx2D, o: WallOptions): void {
  const { width: W, height: H, screen: s, bezel } = o
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 1

  // Neutral matte wall.
  const wall = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.max(W, H) * 0.75)
  wall.addColorStop(0, '#3a3a3e')
  wall.addColorStop(1, '#202023')
  ctx.fillStyle = wall
  ctx.fillRect(0, 0, W, H)

  const outer: Rect = { x: s.x - bezel, y: s.y - bezel, w: s.w + 2 * bezel, h: s.h + 2 * bezel }

  if (o.lightOn) drawHalo(ctx, o, outer)

  // Monitor shadow and bezel.
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.55)'
  ctx.shadowBlur = bezel * 3
  ctx.shadowOffsetY = bezel * 0.6
  ctx.fillStyle = '#0c0c0e'
  ctx.beginPath()
  ctx.roundRect(outer.x, outer.y, outer.w, outer.h, bezel * 0.6)
  ctx.fill()
  ctx.restore()
  ctx.strokeStyle = 'rgba(255,255,255,0.08)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(outer.x + 0.5, outer.y + 0.5, outer.w - 1, outer.h - 1, bezel * 0.6)
  ctx.stroke()
  ctx.fillStyle = '#000'
  ctx.fillRect(s.x, s.y, s.w, s.h)

  if (o.showZones) drawZoneOverlay(ctx, o, outer)
  ctx.restore()
}

function zonePoint(outer: Rect, x: number, y: number, inset = 0): [number, number] {
  return [outer.x + x * outer.w + (x === 0 ? -inset : x === 1 ? inset : 0), outer.y + y * outer.h + (y === 0 ? -inset : y === 1 ? inset : 0)]
}

function drawHalo(ctx: Ctx2D, o: WallOptions, outer: Rect): void {
  // Accumulate light at quarter resolution, then blur it onto the wall.
  const q = 4
  const bw = Math.ceil(o.width / q)
  const bh = Math.ceil(o.height / q)
  if (!lightBuffer || lightBuffer.width !== bw || lightBuffer.height !== bh) lightBuffer = createSurface(bw, bh)
  const b = context2d(lightBuffer)
  b.setTransform(1, 0, 0, 1, 0, 0)
  b.globalCompositeOperation = 'source-over'
  b.fillStyle = '#000'
  b.fillRect(0, 0, bw, bh)
  b.globalCompositeOperation = 'lighter'
  b.scale(1 / q, 1 / q)

  const zones = zonesFor(o.layout)
  const counts = o.layout
  const reach = Math.min(outer.w, outer.h) * 0.36
  for (const z of zones) {
    const r = o.rgb[z.slot * 3]!
    const g = o.rgb[z.slot * 3 + 1]!
    const bl = o.rgb[z.slot * 3 + 2]!
    if (r + g + bl === 0) continue
    const edgeIndex = z.edge === 'top' ? 0 : z.edge === 'right' ? 1 : z.edge === 'bottom' ? 2 : 3
    const edgeLen = edgeIndex % 2 === 0 ? outer.w : outer.h
    const spacing = edgeLen / counts[edgeIndex]!
    // Emitter sits just behind the bezel, pushed outward along the edge normal.
    const [px, py] = zonePoint(outer, z.x, z.y, reach * 0.12)
    const radius = reach
    // Each zone's share keeps total brightness independent of zone density.
    const share = Math.min(1, (spacing / radius) * 2.1)
    const grad = b.createRadialGradient(px, py, 0, px, py, radius)
    grad.addColorStop(0, `rgba(${r},${g},${bl},${(0.85 * share).toFixed(4)})`)
    grad.addColorStop(0.25, `rgba(${r},${g},${bl},${(0.42 * share).toFixed(4)})`)
    grad.addColorStop(0.6, `rgba(${r},${g},${bl},${(0.1 * share).toFixed(4)})`)
    grad.addColorStop(1, `rgba(${r},${g},${bl},0)`)
    b.fillStyle = grad
    b.beginPath()
    b.arc(px, py, radius, 0, Math.PI * 2)
    b.fill()
  }
  ctx.save()
  // Additive: the wall receives light; it never darkens.
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = 0.85
  ctx.filter = `blur(${Math.max(2, Math.round(reach * 0.06))}px)`
  ctx.drawImage(lightBuffer, 0, 0, o.width, o.height)
  ctx.restore()
}

function drawZoneOverlay(ctx: Ctx2D, o: WallOptions, outer: Rect): void {
  const zones = zonesFor(o.layout)
  const size = Math.max(4, Math.min(12, (outer.h / Math.max(o.layout[1], o.layout[3])) * 0.7))
  const gap = size * 1.1
  ctx.save()
  ctx.font = `${Math.max(9, size)}px "Segoe UI", system-ui, sans-serif`
  ctx.textBaseline = 'middle'
  for (const z of zones) {
    const [x, y] = zonePoint(outer, z.x, z.y, gap)
    const r = o.rgb[z.slot * 3]!
    const g = o.rgb[z.slot * 3 + 1]!
    const b = o.rgb[z.slot * 3 + 2]!
    ctx.fillStyle = `rgb(${r},${g},${b})`
    ctx.fillRect(x - size / 2, y - size / 2, size, size)
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.lineWidth = 1
    ctx.strokeRect(x - size / 2 + 0.5, y - size / 2 + 0.5, size - 1, size - 1)
    if (z.index === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.75)'
      ctx.textAlign = z.edge === 'left' ? 'right' : 'left'
      const lx = z.edge === 'left' ? x - size : z.edge === 'right' ? x + size : x - size / 2
      const ly = z.edge === 'top' ? y - size * 1.3 : z.edge === 'bottom' ? y + size * 1.3 : y
      ctx.fillText(String(z.slot), lx, ly)
    }
  }
  ctx.restore()
}
