// Capture page, loaded by the local builder in a controlled headless browser.
// It uses the same evaluator, renderer and wall drawing as the Studio, renders
// exact integer frames at full resolution, and hands raw pixels to the builder
// one frame at a time (the builder acknowledges each frame after FFmpeg has
// accepted it, which bounds memory). No editor, no inspection overrides.
import { evaluateScene, type ImageRef } from '../core/evaluate.ts'
import { isModelAsset } from '../core/schema.ts'
import { formatIssue, loadProject, type SourceDocuments } from '../core/validate.ts'
import { ensureFonts, FONT_STACK } from '../render/fonts.ts'
import { SceneRenderer, type ModelSource } from '../render/renderer.ts'
import { drawWall } from '../render/wall.ts'

type FramesJob = { mode: 'frames'; documents: SourceDocuments; frames: number[] }
type ProofPanel = { frame: number; label: string; rgb: number[]; still: string }
type ProofJob = {
  mode: 'proof'
  canvas: { width: number; height: number }
  layout: [number, number, number, number]
  title: string
  lines: string[]
  panels: ProofPanel[]
}
type Job = FramesJob | ProofJob

const token = new URLSearchParams(location.search).get('token') ?? ''
const auth = { 'x-capture-token': token }

async function fail(message: string): Promise<void> {
  await fetch('/fail', { method: 'POST', headers: auth, body: message }).catch(() => undefined)
}

async function bitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url, { headers: auth })
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`)
  return createImageBitmap(await res.blob())
}

async function renderFrames(job: FramesJob): Promise<void> {
  const result = loadProject(job.documents)
  if (!result.ok) return fail(result.errors.map(formatIssue).join('\n'))
  const project = result.project
  const { width: W, height: H } = project.campaign.canvas
  // Preload every image the scene can draw, so no frame is captured before its artwork.
  const images = new Map<string, ImageBitmap>()
  for (const asset of Object.values(project.assets)) {
    if ('path' in asset && asset.mediaType.startsWith('image/')) images.set(asset.path, await bitmap(`/asset/${asset.path}`))
  }
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!ctx) return fail('Canvas 2D is not available in the capture browser')
  // 3D subjects: the same Three.js pass as the Studio preview, loaded only when needed.
  // A 3D export never silently substitutes a still: no WebGL means the build fails
  // and the previous package stays in place.
  let models: ModelSource | undefined
  const modelPaths = Object.values(project.assets).filter(isModelAsset).map((a) => a.path)
  if (modelPaths.length) {
    const { ThreeModelSource } = await import('../render3d/three-models.ts')
    const source = new ThreeModelSource(
      async (path) => {
        const res = await fetch(`/asset/${path}`, { headers: auth })
        if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`)
        return res.arrayBuffer()
      },
      () => undefined,
    )
    if (source.unavailableReason) return fail(`3D export needs WebGL 2 in the capture browser: ${source.unavailableReason}. The previous package is unchanged.`)
    const loadedModels = await source.preload(modelPaths)
    const broken = loadedModels.filter((m) => m.error)
    if (broken.length) return fail(`A 3D model could not be loaded: ${broken.map((m) => `${m.path} (${m.error})`).join(', ')}`)
    models = source
    console.log(`capture 3D backend: ${source.stats.backend}`)
  }
  const renderer = new SceneRenderer({ get: (ref: ImageRef) => images.get(ref.path) }, models)
  for (const frame of job.frames) {
    const report = renderer.render(ctx, evaluateScene(project, frame), W)
    if (report.missingImages.length) return fail(`Missing artwork at frame ${frame}: ${report.missingImages.join(', ')}`)
    if (report.missingModels.length) return fail(`3D model not ready at frame ${frame}: ${report.missingModels.join(', ')}`)
    if (report.modelFallbacks.length) return fail(`3D rendering failed at frame ${frame}: ${report.modelFallbacks.map((f) => f.reason).join(', ')}. A still fallback is never exported as motion.`)
    const pixels = ctx.getImageData(0, 0, W, H).data
    const res = await fetch(`/frame/${frame}`, { method: 'POST', headers: { ...auth, 'content-type': 'application/octet-stream' }, body: pixels })
    if (!res.ok) return // the builder stopped (cancel or encoder failure) and reports why
  }
  await fetch('/done', { method: 'POST', headers: auth })
}

/** Approval sheet: each panel shows the clean decoded frame on a mock wall lit by the compiled track. Labels sit outside the ad. */
async function renderProof(job: ProofJob): Promise<void> {
  const portrait = job.canvas.height >= job.canvas.width
  const screenH = portrait ? 560 : 300
  const screenW = Math.round((screenH * job.canvas.width) / job.canvas.height)
  const margin = Math.round(Math.max(screenW, screenH) * 0.22)
  const panelW = screenW + margin * 2
  const panelH = screenH + margin * 2
  const header = 96
  const footer = 56
  const gap = 12
  const W = job.panels.length * panelW + (job.panels.length + 1) * gap
  const H = header + panelH + footer + gap
  const sheet = document.createElement('canvas')
  sheet.width = W
  sheet.height = H
  const ctx = sheet.getContext('2d')!
  ctx.fillStyle = '#141518'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#e9e9ec'
  ctx.font = `600 30px ${FONT_STACK.sans}`
  ctx.fillText(job.title, gap + 8, 44)
  ctx.fillStyle = '#9b9da6'
  ctx.font = `400 17px ${FONT_STACK.sans}`
  ctx.fillText(job.lines.join('   ·   '), gap + 8, 76)
  const wall = document.createElement('canvas')
  wall.width = panelW
  wall.height = panelH
  const wctx = wall.getContext('2d')!
  for (let i = 0; i < job.panels.length; i++) {
    const p = job.panels[i]!
    const x = gap + i * (panelW + gap)
    const screen = { x: margin, y: margin, w: screenW, h: screenH }
    drawWall(wctx, { width: panelW, height: panelH, screen, bezel: Math.max(5, screenW * 0.024), layout: job.layout, rgb: Uint8Array.from(p.rgb), lightOn: true, showZones: false })
    const still = await bitmap(p.still)
    wctx.drawImage(still, screen.x, screen.y, screen.w, screen.h)
    ctx.drawImage(wall, x, header)
    ctx.fillStyle = '#e9e9ec'
    ctx.font = `600 18px ${FONT_STACK.sans}`
    ctx.fillText(p.label, x + 4, header + panelH + 30)
  }
  ctx.fillStyle = '#6f717a'
  ctx.font = `400 13px ${FONT_STACK.sans}`
  ctx.fillText('Simulated wall: shows spatial intent and timing only, not a physical measurement.', gap + 8, H - 12)
  const blob = await new Promise<Blob | null>((r) => sheet.toBlob(r, 'image/png'))
  if (!blob) return fail('Could not encode the approval sheet')
  await fetch('/proof', { method: 'POST', headers: { ...auth, 'content-type': 'image/png' }, body: blob })
}

async function main() {
  try {
    const res = await fetch('/job', { headers: auth })
    if (!res.ok) return fail(`job request failed: HTTP ${res.status}`)
    const job = (await res.json()) as Job
    if (!(await ensureFonts(20_000))) return fail('The bundled typefaces did not load in the capture browser')
    if (job.mode === 'frames') await renderFrames(job)
    else await renderProof(job)
  } catch (error) {
    await fail((error as Error).stack ?? String(error))
  }
}

void main()
