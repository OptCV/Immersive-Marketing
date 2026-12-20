// Center region: neutral wall, monitor and the clean ad canvas on top.
// Drawing is driven by store subscriptions, not React renders.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { evaluateScene, type Rect } from '../../core/evaluate.ts'
import { SceneRenderer } from '../../render/renderer.ts'
import { drawWall } from '../../render/wall.ts'
import { sampleAmbient } from '../../lighting/ambient.ts'
import { evaluateCinematicLinear, linearToRgb8 } from '../../lighting/cues.ts'
import { imageCache } from '../images.ts'
import { store, useStudio, type StudioState } from '../store.ts'

type Layout = { cssW: number; cssH: number; screen: Rect; bezel: number; dpr: number }

function computeLayout(availW: number, availH: number, canvasW: number, canvasH: number, zoom: 'fit' | 'actual'): Layout {
  const dpr = window.devicePixelRatio || 1
  const aspect = canvasW / canvasH
  if (zoom === 'actual') {
    const w = canvasW / dpr
    const h = canvasH / dpr
    const marginX = Math.max(w * 0.45, (availW - w) / 2)
    const marginY = Math.max(h * 0.12, (availH - h) / 2)
    const bezel = Math.max(6, w * 0.022)
    return { cssW: w + marginX * 2, cssH: h + marginY * 2, screen: { x: marginX, y: marginY, w, h }, bezel, dpr }
  }
  let h = availH * 0.8
  let w = h * aspect
  if (w > availW * 0.7) {
    w = availW * 0.7
    h = w / aspect
  }
  const bezel = Math.max(5, w * 0.024)
  return { cssW: availW, cssH: availH, screen: { x: (availW - w) / 2, y: (availH - h) / 2, w, h }, bezel, dpr }
}

const DRAW_KEYS: (keyof StudioState)[] = ['project', 'frame', 'inspection', 'showZones', 'fontsReady', 'assetsVersion', 'viewer']

export function Stage() {
  const scrollRef = useRef<HTMLDivElement>(null)
  const wallRef = useRef<HTMLCanvasElement>(null)
  const adRef = useRef<HTMLCanvasElement>(null)
  const zoom = useStudio((s) => s.zoom)
  const project = useStudio((s) => s.project)
  const lightOn = useStudio((s) => !s.inspection.hiddenRoles.includes('environmentalLighting') && (s.inspection.soloRoles.length + s.inspection.soloElements.length === 0 || s.inspection.soloRoles.includes('environmentalLighting')))
  const frame = useStudio((s) => s.frame)
  const [layout, setLayout] = useState<Layout | null>(null)
  const canvasW = project?.campaign.canvas.width ?? 1080
  const canvasH = project?.campaign.canvas.height ?? 1920

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => {
      const next = computeLayout(el.clientWidth, el.clientHeight, canvasW, canvasH, zoom)
      setLayout((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [zoom, canvasW, canvasH])

  useEffect(() => {
    const wall = wallRef.current
    const ad = adRef.current
    if (!layout || !wall || !ad) return
    const { dpr, screen } = layout
    // Assigning a canvas size clears it, so only resize when the size really changes;
    // readiness (data-frame) is then signalled again after the next draw.
    const resize = (canvas: HTMLCanvasElement, w: number, h: number) => {
      if (canvas.width === w && canvas.height === h) return
      canvas.width = w
      canvas.height = h
      delete canvas.dataset.frame
    }
    resize(wall, Math.round(layout.cssW * dpr), Math.round(layout.cssH * dpr))
    const adW = Math.min(canvasW, Math.round(screen.w * dpr))
    resize(ad, adW, Math.round((adW * canvasH) / canvasW))
    const wallCtx = wall.getContext('2d')
    const adCtx = ad.getContext('2d', { alpha: false })
    if (!wallCtx || !adCtx) return
    const renderer = new SceneRenderer(imageCache)
    let scheduled = 0
    let last: Partial<StudioState> = {}

    const draw = () => {
      scheduled = 0
      const s = store.get()
      if (!s.project) return
      const scene = evaluateScene(s.project, s.frame, s.viewer, s.inspection)
      const report = renderer.render(adCtx, scene, ad.width)
      let rgb = scene.lighting.rgb
      if (s.project.campaign.kind === 'flattened') {
        // Estimated hybrid preview: sample the edges of the frame just drawn (same pure
        // functions as the builder, without its temporal smoothing), then apply the cues.
        const c = s.project.campaign
        const pixels = adCtx.getImageData(0, 0, ad.width, ad.height)
        const ambient = sampleAmbient(
          { width: ad.width, height: ad.height, channels: 4, data: pixels.data },
          { layout: s.project.lighting.layout, depth: s.project.lighting.sampleDepth, ...(c.video ? { activeRect: c.video.activeRect } : {}) },
        )
        rgb = linearToRgb8(evaluateCinematicLinear(s.project.lighting, scene.frame, { markers: s.project.markers, frameCount: c.frameCount, loop: c.loop }, s.project.lighting.layout, ambient))
      }
      drawWall(wallCtx, {
        width: wall.width,
        height: wall.height,
        screen: { x: screen.x * dpr, y: screen.y * dpr, w: screen.w * dpr, h: screen.h * dpr },
        bezel: layout.bezel * dpr,
        layout: scene.lighting.layout,
        rgb,
        lightOn: scene.lighting.enabled,
        showZones: s.showZones,
      })
      ad.dataset.frame = String(scene.frame)
      wall.dataset.frame = String(scene.frame)
      wall.dataset.light = scene.lighting.enabled ? 'on' : 'off'
      const overflow = report.text.filter((t) => t.overflow && t.width > 0).map((t) => t.elementId)
      if (overflow.join() !== s.textOverflow.join()) store.set({ textOverflow: overflow })
    }
    const schedule = () => {
      if (!scheduled) scheduled = requestAnimationFrame(draw)
    }
    const unsubscribe = store.subscribe(() => {
      const s = store.get()
      if (DRAW_KEYS.some((k) => last[k] !== s[k])) {
        last = Object.fromEntries(DRAW_KEYS.map((k) => [k, s[k]]))
        schedule()
      }
    })
    last = Object.fromEntries(DRAW_KEYS.map((k) => [k, store.get()[k]]))
    schedule()
    return () => {
      unsubscribe()
      if (scheduled) cancelAnimationFrame(scheduled)
      renderer.dispose()
    }
  }, [layout, canvasW, canvasH])

  const time = project ? (frame / project.campaign.fps).toFixed(2) : '0.00'
  return (
    <div className={`stage-scroll zoom-${zoom}`} ref={scrollRef}>
      {layout && (
        <div className="stage-content" style={{ width: layout.cssW, height: layout.cssH }}>
          <canvas
            ref={wallRef}
            id="wall-canvas"
            className="wall-canvas"
            style={{ width: layout.cssW, height: layout.cssH }}
            role="img"
            aria-label={`Simulated wall around the display. Environmental light ${lightOn ? 'on' : 'off'}.`}
          />
          <canvas
            ref={adRef}
            id="ad-canvas"
            className="ad-canvas"
            style={{ left: layout.screen.x, top: layout.screen.y, width: layout.screen.w, height: layout.screen.h }}
            role="img"
            aria-label={`Clean advertisement preview at frame ${frame}, ${time} seconds`}
          />
        </div>
      )}
    </div>
  )
}

/** Fullscreen clean playback: the saved ad only. No wall, controls or debug text. */
export function CleanView() {
  const ref = useRef<HTMLDivElement>(null)
  const adRef = useRef<HTMLCanvasElement>(null)
  const base = useStudio((s) => s.base)

  useEffect(() => {
    const el = ref.current
    const ad = adRef.current
    if (!el || !ad || !base) return
    const { width: W, height: H } = base.campaign.canvas
    const ctx = ad.getContext('2d', { alpha: false })
    if (!ctx) return
    const renderer = new SceneRenderer(imageCache)
    let raf = 0
    let lastFrame = -1
    let lastFonts = false
    let lastAssets = -1
    const fit = () => {
      const dpr = window.devicePixelRatio || 1
      const scale = Math.min(el.clientWidth / W, el.clientHeight / H)
      ad.style.width = `${W * scale}px`
      ad.style.height = `${H * scale}px`
      ad.width = Math.min(W, Math.round(W * scale * dpr))
      ad.height = Math.round((ad.width * H) / W)
      lastFrame = -1
    }
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const s = store.get()
      if (s.frame === lastFrame && s.fontsReady === lastFonts && s.assetsVersion === lastAssets) return
      lastFrame = s.frame
      lastFonts = s.fontsReady
      lastAssets = s.assetsVersion
      // Clean view: the current draft (or saved reference) without inspection overrides or marker experiments.
      renderer.render(ctx, evaluateScene(base, s.frame), ad.width)
      ad.dataset.frame = String(s.frame)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    raf = requestAnimationFrame(loop)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(raf)
      renderer.dispose()
    }
  }, [base])

  return (
    <div className="clean-view" ref={ref} role="dialog" aria-label="Clean screen playback. Press Escape to return to the Studio.">
      <canvas ref={adRef} id="clean-canvas" />
    </div>
  )
}
