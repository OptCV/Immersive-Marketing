// The shared scene evaluator. Inputs: a validated project, a frame and optional
// normalized viewer values (plus temporary inspection overrides that never
// touch the source). Output: canvas-space drawing instructions and lighting
// intent. No React, DOM, Bun, filesystem or hardware access.
import { evaluateCinematicFrame } from '../lighting/cues.ts'
import { linearToByte, srgbToLinear } from '../lighting/color.ts'
import type { EdgeLayout } from '../lighting/layout.ts'
import { clamp01, lerp, peakEnvelope, signedFrameDistance, smoothstep } from './math.ts'
import { elementRandom, hashSeed } from './rng.ts'
import type { EdgeName, GoldDustAsset, PerfumeBottleAsset, Role, StoneStageAsset, VisualRole } from './schema.ts'
import { normalizeFrame } from './time.ts'
import { sampleTrack } from './tracks.ts'
import type { ResolvedElement, ValidatedProject } from './validate.ts'

export type ViewerInput = { present: boolean; x: number; proximity: number }
export const NEUTRAL_VIEWER: ViewerInput = Object.freeze({ present: false, x: 0.5, proximity: 0 })

/**
 * How the scene answers a simulated viewer (T11). All responses are bounded,
 * deterministic functions of (x, proximity); an absent viewer changes nothing.
 * dx = x − 0.5 ∈ [−0.5, 0.5]; the backdrop moves against the viewer.
 */
export const VIEWER_RESPONSE = {
  /** Backdrop travel at the far left/right, as a fraction of the overscan (never more than all of it). */
  backdrop: 0.9,
  /** Dust travel per unit dx, as a fraction of the canvas width: far (back) slower than near (front). */
  dustBack: 0.03,
  dustFront: 0.1,
  /** Glint progress shift per unit dx (the highlight stays clipped to the product's alpha). */
  glint: 0.12,
  /** Extra wall light at full proximity, in linear light (1.35 = +35 %). */
  light: 0.35,
} as const

function viewerDx(v: ViewerInput): number {
  return v.present ? Math.min(1, Math.max(0, v.x)) - 0.5 : 0
}

/** Temporary inspection state. Lives outside the source and never reaches an export. */
export type Inspection = {
  hiddenRoles?: readonly Role[]
  hiddenElements?: readonly string[]
  soloRoles?: readonly Role[]
  soloElements?: readonly string[]
}

export type Rect = { x: number; y: number; w: number; h: number }
export type Point = readonly [number, number]

/** Intrinsic width ÷ height of each built-in bottle silhouette. */
export const BOTTLE_ASPECT = { faceted: 0.6, round: 0.66 } as const
export const DEFAULT_GROUND = 0.71

/** A project-local raster file, already validated and measured at import. */
export type ImageRef = { assetId: string; path: string; width: number; height: number }

export type SubjectGeometry = {
  elementId: string
  /** Built-in silhouette, or 'image' for imported artwork whose alpha is the mask. */
  shape: PerfumeBottleAsset['shape'] | 'image'
  image?: ImageRef
  /** Bounding box of the artwork in canvas pixels. */
  rect: Rect
  /** Anchor (base) point in canvas pixels. */
  anchor: Point
  rotation: number
  colors: { glass: string; metal: string; light: string; back: string; type: string }
}

export type Particle = { x: number; y: number; r: number; a: number }

type OpBase = { elementId: string; role: VisualRole; z: number; opacity: number }

export type DrawOp =
  | (OpBase & {
      type: 'stoneStage'
      rect: Rect
      offset: Point
      /** Viewer parallax for the far backdrop only (the plinth under the product stays). Clamped to the overscan. */
      backdropOffset: Point
      groundX: number
      groundY: number
      plinthRadius: number
      textureSeed: number
      colors: { back: string; light: string; metal: string }
    })
  | (OpBase & { type: 'perfumeBottle'; subject: SubjectGeometry })
  | (OpBase & { type: 'image'; image: ImageRef; rect: Rect; anchor: Point; rotation: number; subject?: SubjectGeometry })
  /** Flattened source: the normalized input video at an integer frame, filling the canvas. */
  | (OpBase & { type: 'video'; video: ImageRef; frame: number; rect: Rect })
  | (OpBase & { type: 'goldDust'; plane: 'back' | 'front'; particles: Particle[]; color: string; glow: string })
  | (OpBase & { type: 'shadow'; subject: SubjectGeometry; color: string })
  | (OpBase & { type: 'glint'; subject: SubjectGeometry; progress: number; color: string })
  | (OpBase & {
      type: 'trail'
      subject: SubjectGeometry
      edge: EdgeName
      path: Point[]
      head: number
      tail: number
      intensity: number
      color: string
    })
  | (OpBase & {
      type: 'text'
      content: string
      x: number
      y: number
      fontPx: number
      color: string
      typeface: 'serif' | 'sans'
      letterSpacingEm: number
      align: 'left' | 'center' | 'right'
      maxWidth: number
    })

export type ElementStatus = 'drawn' | 'hidden' | 'inactive' | 'suppressed' | 'transparent'

export type LightingIntent = {
  /** False when environmental lighting is hidden or excluded by solo. */
  enabled: boolean
  mode: 'cinematic'
  layout: EdgeLayout
  /** Logical zone colors, RGB8, clockwise from the upper left. */
  rgb: Uint8Array
}

export type EvaluatedScene = {
  frame: number
  width: number
  height: number
  ops: DrawOp[]
  status: Record<string, { status: ElementStatus; reason?: string }>
  lighting: LightingIntent
  viewer: ViewerInput
}

function paletteColor(project: ValidatedProject, slot: string | undefined, fallback: string): string {
  return (slot && project.campaign.palette[slot]) || fallback
}

function subjectColors(project: ValidatedProject): SubjectGeometry['colors'] {
  return {
    glass: paletteColor(project, 'glass', '#CF7727'),
    metal: paletteColor(project, 'metal', '#DEB871'),
    light: paletteColor(project, 'light', '#FFC276'),
    back: paletteColor(project, 'back', '#291332'),
    type: paletteColor(project, 'type', '#FFF1D9'),
  }
}

function elementOpacity(el: ResolvedElement, frame: number): number {
  return clamp01((el.opacity ?? 1) * sampleTrack(el.resolvedTracks.opacity, frame, 1))
}

function isActive(el: ResolvedElement, frame: number): boolean {
  return frame >= el.interval[0] && frame < el.interval[1]
}

/** Intrinsic width ÷ height of an artwork asset, when it has one. */
export function artworkAspect(project: ValidatedProject, assetId: string): number | undefined {
  const asset = project.assets[assetId]
  if (!asset) return undefined
  if ('path' in asset) return asset.width / asset.height
  if (asset.generator === 'perfumeBottle') return BOTTLE_ASPECT[asset.shape]
  return undefined
}

/** Geometry of a subject artwork at a frame, whether or not it is drawn. */
export function subjectGeometry(project: ValidatedProject, el: ResolvedElement, frame: number): SubjectGeometry | undefined {
  if (el.kind !== 'asset') return undefined
  const asset = project.assets[el.assetId]
  const aspect = artworkAspect(project, el.assetId)
  if (!asset || aspect === undefined) return undefined
  const { width: W, height: H } = project.campaign.canvas
  const box = el.box ?? [1, 1]
  const boxW = box[0] * W
  const boxH = box[1] * H
  const fit = el.fit ?? 'contain'
  const heightLimited = fit === 'contain' ? boxW / boxH > aspect : boxW / boxH < aspect
  let h = heightLimited ? boxH : boxW / aspect
  let w = heightLimited ? boxH * aspect : boxW
  const scale = sampleTrack(el.resolvedTracks.scale, frame, el.scale ?? 1)
  w *= scale
  h *= scale
  const [px0, py0] = el.position ?? [0.5, 0.5]
  const px = sampleTrack(el.resolvedTracks.x, frame, px0) * W
  const py = sampleTrack(el.resolvedTracks.y, frame, py0) * H
  const [ax, ay] = el.anchor ?? [0.5, 0.5]
  return {
    elementId: el.id,
    shape: 'path' in asset ? 'image' : asset.generator === 'perfumeBottle' ? asset.shape : 'image',
    ...('path' in asset ? { image: { assetId: asset.id, path: asset.path, width: asset.width, height: asset.height } } : {}),
    rect: { x: px - ax * w, y: py - ay * h, w, h },
    anchor: [px, py],
    rotation: sampleTrack(el.resolvedTracks.rotation, frame, el.rotation ?? 0),
    colors: subjectColors(project),
  }
}

/** Deterministic, loop-periodic particle field. Every motion term completes an integer number of cycles per loop. */
export function dustParticles(
  seed: number,
  elementId: string,
  count: number,
  plane: 'back' | 'front',
  frame: number,
  frameCount: number,
  width: number,
  height: number,
  keepOut: readonly (readonly [number, number])[],
): Particle[] {
  const rnd = elementRandom(seed, elementId)
  const n = plane === 'back' ? count : Math.max(3, Math.round(count / 6))
  const t = frame / frameCount
  const TAU = Math.PI * 2
  const particles: Particle[] = []
  for (let i = 0; i < n; i++) {
    const baseX = rnd()
    const baseY = rnd()
    const sizeR = rnd()
    const rise = plane === 'back' ? 1 : 2 + Math.floor(rnd() * 2) // cycles per loop
    const swayCycles = 1 + Math.floor(rnd() * 3)
    const swayAmp = (plane === 'back' ? 0.012 : 0.03) * (0.4 + rnd())
    const phase = rnd()
    const twinkle = 2 + Math.floor(rnd() * 4)
    const twinklePhase = rnd()
    const brightness = 0.45 + 0.55 * rnd()
    // Travel spans [-0.06, 1.06] so the wrap happens off-canvas.
    const v = (((baseY - rise * t) % 1) + 1) % 1
    const y = (-0.06 + v * 1.12) * height
    const x = (baseX + swayAmp * Math.sin(TAU * (swayCycles * t + phase))) * width
    const r = plane === 'back' ? 1.6 + sizeR * 2.6 : 6 + sizeR * 9
    let a = brightness * (0.65 + 0.35 * Math.sin(TAU * (twinkle * t + twinklePhase)))
    for (const [top, bottom] of keepOut) {
      const margin = height * 0.03
      const dist = y < top ? top - y : y > bottom ? y - bottom : 0
      a *= smoothstep(dist / margin)
    }
    if (a > 0.003) particles.push({ x, y, r, a })
  }
  return particles
}

function trailPath(subject: SubjectGeometry, edge: EdgeName, width: number, height: number): Point[] {
  const { rect } = subject
  const start: Point = [rect.x + rect.w * 0.74, rect.y + rect.h * 0.46]
  const end: Point =
    edge === 'right' ? [width, height * 0.5] : edge === 'left' ? [0, height * 0.5] : edge === 'top' ? [start[0], 0] : [start[0], height]
  const control: Point = [lerp(start[0], end[0], 0.5), Math.min(start[1], end[1]) - height * 0.035]
  const points: Point[] = []
  const steps = 32
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const a = (1 - t) * (1 - t)
    const b = 2 * (1 - t) * t
    const c = t * t
    points.push([a * start[0] + b * control[0] + c * end[0], a * start[1] + b * control[1] + c * end[1]])
  }
  return points
}

export function evaluateScene(
  project: ValidatedProject,
  frameInput: number,
  viewer: ViewerInput = NEUTRAL_VIEWER,
  inspection: Inspection = {},
): EvaluatedScene {
  const { campaign } = project
  const { width: W, height: H, } = campaign.canvas
  const timing = { frameCount: campaign.frameCount, loop: campaign.loop }
  const frame = normalizeFrame(frameInput, timing)

  const hiddenRoles = new Set(inspection.hiddenRoles ?? [])
  const hiddenElements = new Set(inspection.hiddenElements ?? [])
  const soloRoles = new Set(inspection.soloRoles ?? [])
  const soloElements = new Set(inspection.soloElements ?? [])
  const soloActive = soloRoles.size > 0 || soloElements.size > 0

  const inspectHidden = (el: ResolvedElement) => hiddenRoles.has(el.role) || hiddenElements.has(el.id)
  const excludedBySolo = (el: ResolvedElement) => soloActive && !soloRoles.has(el.role) && !soloElements.has(el.id)

  // Subject geometry is computed for every subject so effects can be inspected
  // on their own (masks computed offscreen) without drawing the subject.
  const geometry: Record<string, SubjectGeometry> = {}
  for (const el of project.elements) {
    if (el.role !== 'subject') continue
    const g = subjectGeometry(project, el, frame)
    if (g) geometry[el.id] = g
  }
  const firstSubject = project.elements.find((el) => el.role === 'subject' && el.position)
  const groundY = (firstSubject?.position?.[1] ?? DEFAULT_GROUND) * H
  const groundX = (firstSubject?.position?.[0] ?? 0.5) * W
  // The plinth is sized from the set, not the product, so replacing a product never moves the stage.
  const plinthRadius = Math.min(W * 0.37, H * 0.38)

  const keepOut: [number, number][] = project.elements
    .filter((el) => el.kind === 'text' && el.role === 'branding')
    .map((el) => {
      const t = el as Extract<ResolvedElement, { kind: 'text' }>
      const y = (t.position?.[1] ?? 0.5) * H
      const half = t.fontSize * H * 0.75
      return [y - half, y + half]
    })

  const ops: DrawOp[] = []
  const status: EvaluatedScene['status'] = {}

  if (campaign.kind === 'flattened' && campaign.video) {
    const asset = project.assets[campaign.video.assetId]
    if (asset && 'path' in asset) {
      const hidden = hiddenRoles.has('background') || (soloActive && !soloRoles.has('background'))
      if (!hidden) {
        ops.push({
          elementId: asset.id,
          role: 'background',
          z: 0,
          opacity: 1,
          type: 'video',
          video: { assetId: asset.id, path: asset.path, width: asset.width, height: asset.height },
          frame,
          rect: { x: 0, y: 0, w: W, h: H },
        })
      }
      status[asset.id] = hidden ? { status: 'hidden', reason: 'hidden for inspection' } : { status: 'drawn' }
    }
  }

  for (const el of project.elements) {
    if (!el.visible) {
      status[el.id] = { status: 'hidden', reason: 'hidden in the saved source' }
      continue
    }
    if (inspectHidden(el)) {
      status[el.id] = { status: 'hidden', reason: 'hidden for inspection' }
      continue
    }
    if (excludedBySolo(el)) {
      status[el.id] = { status: 'hidden', reason: 'outside the current solo' }
      continue
    }
    if (!isActive(el, frame)) {
      status[el.id] = { status: 'inactive', reason: `active from ${el.interval[0]} to ${el.interval[1] - 1}` }
      continue
    }

    // Dependent elements follow their subject's stored and inspected visibility.
    // Solo is not hiding: soloing effects keeps their masks and transforms.
    let subject: SubjectGeometry | undefined
    if ('subjectId' in el && el.subjectId) {
      const owner = project.elementsById[el.subjectId]
      if (!owner || !owner.visible || inspectHidden(owner) || !isActive(owner, frame)) {
        status[el.id] = { status: 'suppressed', reason: `follows ${el.subjectId}, which is not shown` }
        continue
      }
      subject = geometry[owner.id]
    }

    const opacity = elementOpacity(el, frame)
    const base = { elementId: el.id, role: el.role, z: el.z, opacity }

    let op: DrawOp | undefined
    switch (el.kind) {
      case 'asset': {
        const asset = project.assets[el.assetId]
        if (!asset) break
        if ('path' in asset) {
          const g = subjectGeometry(project, el, frame)
          if (!g) break
          op = {
            ...base,
            type: 'image',
            image: g.image!,
            rect: g.rect,
            anchor: g.anchor,
            rotation: g.rotation,
            ...(el.role === 'subject' ? { subject: g } : {}),
          }
          break
        }
        if (asset.generator === 'stoneStage') {
          const a = asset as StoneStageAsset
          const ox = a.overscan * W
          const oy = a.overscan * H
          const travel = Math.max(-ox, Math.min(ox, -viewerDx(viewer) * 2 * VIEWER_RESPONSE.backdrop * ox))
          op = {
            ...base,
            type: 'stoneStage',
            rect: { x: -ox, y: -oy, w: W + 2 * ox, h: H + 2 * oy },
            offset: [0, 0],
            backdropOffset: [travel, 0],
            groundX,
            groundY,
            plinthRadius,
            textureSeed: hashSeed(campaign.seed, el.id),
            colors: {
              back: paletteColor(project, 'back', '#291332'),
              light: paletteColor(project, 'light', '#FFC276'),
              metal: paletteColor(project, 'metal', '#DEB871'),
            },
          }
        } else if (asset.generator === 'perfumeBottle') {
          const g = geometry[el.id] ?? subjectGeometry(project, el, frame)
          if (g) op = { ...base, type: 'perfumeBottle', subject: g }
        } else if (asset.generator === 'goldDust') {
          const a = asset as GoldDustAsset
          const plane = el.plane ?? 'back'
          op = {
            ...base,
            type: 'goldDust',
            plane,
            particles: dustParticles(campaign.seed, el.id, a.count, plane, frame, campaign.frameCount, W, H, keepOut).map((p) => {
              const shift = -viewerDx(viewer) * (plane === 'front' ? VIEWER_RESPONSE.dustFront : VIEWER_RESPONSE.dustBack) * W
              return shift === 0 ? p : { ...p, x: p.x + shift }
            }),
            color: paletteColor(project, 'light', '#FFC276'),
            glow: paletteColor(project, 'metal', '#DEB871'),
          }
        }
        break
      }
      case 'shadow':
        if (subject) op = { ...base, type: 'shadow', subject, color: paletteColor(project, el.colorSlot, '#000000') }
        break
      case 'glint': {
        if (!subject) break
        const progress = clamp01(sampleTrack(el.resolvedTracks.progress, frame, 0) + viewerDx(viewer) * VIEWER_RESPONSE.glint)
        op = { ...base, type: 'glint', subject, progress, color: paletteColor(project, el.colorSlot, '#FFFFFF') }
        break
      }
      case 'trail': {
        if (!subject) break
        const peak = project.markers[el.peakMarker] ?? 0
        const d = signedFrameDistance(frame, peak, campaign.frameCount, campaign.loop)
        if (d < -el.attackFrames || d > el.releaseFrames) break
        const intensity = peakEnvelope(frame, peak, el.attackFrames, el.releaseFrames, campaign.frameCount, campaign.loop)
        op = {
          ...base,
          type: 'trail',
          subject,
          edge: el.edge,
          path: trailPath(subject, el.edge, W, H),
          head: d <= 0 ? smoothstep(1 + d / el.attackFrames) : 1,
          tail: d <= 0 ? 0 : smoothstep(d / el.releaseFrames),
          intensity,
          color: paletteColor(project, el.colorSlot, '#FFFFFF'),
        }
        break
      }
      case 'text': {
        const typeface = el.typeface ?? (el.fontSize >= 0.03 ? 'serif' : 'sans')
        const allCaps = /[A-Z]/.test(el.content) && el.content === el.content.toUpperCase()
        const [x, y] = el.position ?? [0.5, 0.5]
        op = {
          ...base,
          type: 'text',
          content: el.content,
          x: x * W,
          y: y * H,
          fontPx: el.fontSize * H,
          color: paletteColor(project, el.colorSlot, '#FFFFFF'),
          typeface,
          letterSpacingEm: el.letterSpacing ?? (allCaps ? 0.32 : typeface === 'sans' ? 0.14 : 0.03),
          align: el.align ?? 'center',
          maxWidth: W * 0.88,
        }
        break
      }
    }

    if (!op) {
      status[el.id] = { status: 'suppressed', reason: 'nothing to draw at this frame' }
      continue
    }
    if (op.opacity <= 0) status[el.id] = { status: 'transparent', reason: 'opacity is 0 at this frame' }
    else status[el.id] = { status: 'drawn' }
    ops.push(op)
  }

  const lightingRole: Role = 'environmentalLighting'
  const lightingEnabled = !hiddenRoles.has(lightingRole) && (!soloActive || soloRoles.has(lightingRole))
  const rgb = evaluateCinematicFrame(project.lighting, frame, {
    markers: project.markers,
    frameCount: campaign.frameCount,
    loop: campaign.loop,
  })
  // A nearer viewer gets gently more wall light (bounded; device caps still apply later).
  if (viewer.present && viewer.proximity > 0) {
    const gain = 1 + VIEWER_RESPONSE.light * Math.min(1, Math.max(0, viewer.proximity))
    for (let i = 0; i < rgb.length; i++) rgb[i] = linearToByte(Math.min(1, srgbToLinear(rgb[i]!) * gain))
  }

  return {
    frame,
    width: W,
    height: H,
    ops,
    status,
    lighting: { enabled: lightingEnabled, mode: 'cinematic', layout: project.lighting.layout, rgb },
    viewer,
  }
}
