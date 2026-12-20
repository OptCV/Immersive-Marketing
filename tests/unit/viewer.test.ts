// T11 · simulated viewer at a held frame (docs/AUREL.md, "Future interaction proof").
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { evaluateScene, NEUTRAL_VIEWER, VIEWER_RESPONSE, type DrawOp, type EvaluatedScene } from '../../src/core/evaluate.ts'
import { compileCinematicTrack } from '../../src/lighting/cues.ts'
import { srgbToLinear } from '../../src/lighting/color.ts'
import { aurel } from '../fixtures.ts'

const project = aurel()
const FRAME = 120
const at = (x: number, proximity = 0) => evaluateScene(project, FRAME, { present: true, x, proximity })
const op = <T extends DrawOp['type']>(s: EvaluatedScene, id: string) => s.ops.find((o) => o.elementId === id) as Extract<DrawOp, { type: T }>
const baseline = evaluateScene(project, FRAME)

describe('simulated viewer at frame 120', () => {
  test('an absent or centred-but-absent viewer changes nothing', () => {
    expect(evaluateScene(project, FRAME, NEUTRAL_VIEWER)).toEqual(baseline)
    expect(evaluateScene(project, FRAME, { present: false, x: 0, proximity: 1 }).ops).toEqual(baseline.ops)
  })

  test('the backdrop moves against the viewer, within the overscan: no exposed edges', () => {
    const left = op<'stoneStage'>(at(0), 'environment')
    const right = op<'stoneStage'>(at(1), 'environment')
    const overscan = 0.1 * 1080
    expect(left.backdropOffset[0]).toBeGreaterThan(0)
    expect(right.backdropOffset[0]).toBeLessThan(0)
    for (const s of [left, right]) {
      expect(Math.abs(s.backdropOffset[0])).toBeLessThanOrEqual(overscan * VIEWER_RESPONSE.backdrop + 1e-9)
      expect(s.rect.x + s.backdropOffset[0]).toBeLessThanOrEqual(0)
      expect(s.rect.x + s.rect.w + s.backdropOffset[0]).toBeGreaterThanOrEqual(1080)
      expect(s.offset).toEqual([0, 0]) // the plinth layer under the product stays put
    }
  })

  test('foreground dust travels further than background dust, both against the viewer', () => {
    const shift = (s: EvaluatedScene, id: string) => op<'goldDust'>(s, id).particles[0]!.x - op<'goldDust'>(baseline, id).particles[0]!.x
    const backR = shift(at(1), 'motes-back')
    const frontR = shift(at(1), 'motes-front')
    expect(backR).toBeLessThan(0)
    expect(frontR).toBeLessThan(backR)
    expect(Math.abs(frontR) / Math.abs(backR)).toBeCloseTo(VIEWER_RESPONSE.dustFront / VIEWER_RESPONSE.dustBack, 5)
    expect(shift(at(0), 'motes-front')).toBeGreaterThan(0)
  })

  test('the highlight shifts within the product mask; product, shadow and typography stay fixed', () => {
    const l = op<'glint'>(at(0), 'reflection')
    const r = op<'glint'>(at(1), 'reflection')
    expect(r.progress).toBeGreaterThan(l.progress)
    expect(r.progress).toBeLessThanOrEqual(1)
    expect(r.subject).toEqual(op<'glint'>(baseline, 'reflection').subject) // same mask geometry
    for (const id of ['hero', 'base-shadow', 'wordmark', 'headline', 'cta']) {
      expect(op(at(0, 1), id)).toEqual(op(baseline, id))
      expect(op(at(1, 1), id)).toEqual(op(baseline, id))
    }
  })

  test('proximity raises the wall light gently and boundedly', () => {
    const near = at(0.5, 1).lighting.rgb
    const base = baseline.lighting.rgb
    let sumNear = 0
    let sumBase = 0
    for (let i = 0; i < base.length; i++) {
      expect(near[i]!).toBeGreaterThanOrEqual(base[i]!)
      expect(near[i]!).toBeLessThanOrEqual(255)
      // In linear light no zone gains more than the configured 35 % (+ rounding).
      expect(srgbToLinear(near[i]!)).toBeLessThanOrEqual(Math.min(1, srgbToLinear(base[i]!) * (1 + VIEWER_RESPONSE.light)) + 0.004)
      sumNear += near[i]!
      sumBase += base[i]!
    }
    expect(sumNear).toBeGreaterThan(sumBase)
    expect(at(0.5, 0).lighting.rgb).toEqual(base)
  })

  test('reset reproduces the authored frame exactly; source and compiled bytes are untouched', () => {
    const before = JSON.stringify(project.source)
    const track = compileCinematicTrack(project.lighting, { markers: project.markers, frameCount: 360, loop: true })
    for (let x = 0; x <= 1; x += 0.25) at(x, x)
    expect(evaluateScene(project, FRAME, NEUTRAL_VIEWER)).toEqual(baseline)
    expect(JSON.stringify(project.source)).toBe(before)
    expect(compileCinematicTrack(project.lighting, { markers: project.markers, frameCount: 360, loop: true })).toEqual(track)
    // The export path never passes a viewer: the capture page evaluates (project, frame) only.
    const capture = readFileSync(resolve(import.meta.dir, '../../src/capture/main.ts'), 'utf8')
    expect(capture).toMatch(/evaluateScene\(project, frame\)/)
    expect(capture).not.toMatch(/viewer/i)
  })
})
