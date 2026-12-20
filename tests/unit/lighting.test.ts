import { describe, expect, test } from 'bun:test'
import { compileCinematicTrack, cueState, evaluateCinematicFrame, evaluateCinematicLinear } from '../../src/lighting/cues.ts'
import { hexToRgb8, linearToByte, srgbToLinear } from '../../src/lighting/color.ts'
import { edgeStartSlot, zonesFor, zoneCount } from '../../src/lighting/layout.ts'
import { assertTrackLength, byteOffset, frameSlice, frameStride, trackLength } from '../../src/lighting/track.ts'
import { evaluateScene } from '../../src/core/evaluate.ts'
import { loadProjectOrThrow } from '../../src/core/validate.ts'
import { aurel, aurelDocs } from '../fixtures.ts'

const project = aurel()
const layout = project.lighting.layout
const ctx = { markers: project.markers, frameCount: 360, loop: true }

describe('zone layout', () => {
  test('clockwise from the upper left', () => {
    expect(zoneCount(layout)).toBe(100)
    expect(['top', 'right', 'bottom', 'left'].map((e) => edgeStartSlot(layout, e as any))).toEqual([0, 18, 50, 68])
    const z = zonesFor(layout)
    expect(z[0]).toMatchObject({ edge: 'top', x: 0.5 / 18, y: 0 })
    expect(z[18]).toMatchObject({ edge: 'right', x: 1, y: 0.5 / 32 })
    expect(z[50]).toMatchObject({ edge: 'bottom', y: 1 })
    expect(z[50]!.x).toBeCloseTo(1 - 0.5 / 18)
    expect(z[99]).toMatchObject({ edge: 'left', x: 0 })
    expect(z[99]!.y).toBeCloseTo(0.5 / 32)
  })
})

describe('track byte layout', () => {
  test('reference quantities', () => {
    expect(frameStride(layout)).toBe(300)
    expect(trackLength(layout, 360)).toBe(108_000)
    expect(byteOffset(layout, 180)).toBe(54_000)
    expect(byteOffset(layout, 180, edgeStartSlot(layout, 'right'))).toBe(54_054)
    expect(byteOffset(layout, 359, 99) + 2).toBe(107_999)
  })

  test('compiled cinematic track matches per-frame evaluation', () => {
    const track = compileCinematicTrack(project.lighting, ctx)
    assertTrackLength(track, layout, 360)
    expect(() => assertTrackLength(track.subarray(1), layout, 360)).toThrow('expected 360 frames × 100 zones × 3 = 108000')
    for (const f of [0, 75, 180, 359]) expect(frameSlice(track, layout, f)).toEqual(evaluateCinematicFrame(project.lighting, f, ctx))
    expect(compileCinematicTrack(project.lighting, ctx)).toEqual(track)
  })
})

describe('cue math', () => {
  const cue = (id: string) => project.lighting.cues.find((c) => c.id === id)!

  test('bloom envelope peaks at the marker and is zero at its ends', () => {
    const bloom = cue('bottle-glint-wall')
    expect(cueState(bloom, 180, ctx).temporal).toBe(1)
    expect(cueState(bloom, 150, ctx).temporal).toBe(0)
    expect(cueState(bloom, 210, ctx).temporal).toBe(0)
    expect(cueState(bloom, 165, ctx).temporal).toBeCloseTo(0.5)
  })

  test('the two center zones of the right edge agree at the peak', () => {
    const rgb = evaluateCinematicFrame(project.lighting, 180, ctx)
    const a = (18 + 15) * 3
    const b = (18 + 16) * 3
    expect([...rgb.subarray(a, a + 3)]).toEqual([...rgb.subarray(b, b + 3)])
    // Right edge is brighter than the left at the peak.
    const left = (68 + 16) * 3
    expect(rgb[a]!).toBeGreaterThan(rgb[left]! + 60)
  })

  test('fade peaks midway and intervals exclude their end', () => {
    const dawn = cue('dawn')
    expect(cueState(dawn, 30, ctx).temporal).toBe(1)
    expect(cueState(dawn, 0, ctx).temporal).toBe(0)
    expect(cueState(dawn, 60, ctx).temporal).toBe(0)
  })

  test('sweep travels left to right across the top', () => {
    let previous = -1
    for (const f of [70, 90, 110, 130]) {
      const rgb = evaluateCinematicFrame(project.lighting, f, ctx)
      let best = 0
      for (let i = 1; i < 18; i++) if (rgb[i * 3]! > rgb[best * 3]!) best = i
      expect(best).toBeGreaterThan(previous)
      previous = best
    }
  })

  test('hold fades in and out', () => {
    const halo = cue('hero-halo')
    expect(cueState(halo, 210, ctx).temporal).toBe(0)
    expect(cueState(halo, 222, ctx).temporal).toBe(1)
    expect(cueState(halo, 299, ctx).temporal).toBe(1)
    expect(cueState(halo, 359, ctx).temporal).toBeLessThan(0.01)
  })

  test('mixing happens in linear light and rounds once', () => {
    const linear = evaluateCinematicLinear(project.lighting, 180, ctx)
    const rgb = evaluateCinematicFrame(project.lighting, 180, ctx)
    for (let i = 0; i < rgb.length; i++) expect(rgb[i]).toBe(linearToByte(linear[i]!))
    const base = hexToRgb8(project.lighting.baseColor)
    expect(linearToByte(srgbToLinear(base[0]))).toBe(base[0])
  })

  test('changing a cue intensity does not change visual frames', () => {
    const docs = aurelDocs()
    docs.cues.cues[2].intensity = 0.9
    const brighter = loadProjectOrThrow(docs)
    const a = evaluateScene(project, 180)
    const b = evaluateScene(brighter, 180)
    expect(b.ops).toEqual(a.ops)
    expect(b.lighting.rgb).not.toEqual(a.lighting.rgb)
  })

  test('priority decides overlapping cues', () => {
    const docs = aurelDocs()
    // Make the halo outrank the bloom: the right edge at 215 then follows the halo.
    docs.campaign.markers.glintExit = 195
    const normal = loadProjectOrThrow(docs)
    docs.cues.cues.find((c: any) => c.id === 'hero-halo').priority = 20
    docs.cues.cues.find((c: any) => c.id === 'hero-halo').color = '#0000FF'
    const swapped = loadProjectOrThrow(docs)
    const slot = (18 + 16) * 3
    const ctxN = { markers: normal.markers, frameCount: 360, loop: true }
    const a = evaluateCinematicFrame(normal.lighting, 215, ctxN)
    const b = evaluateCinematicFrame(swapped.lighting, 215, ctxN)
    expect(b[slot + 2]!).toBeGreaterThan(a[slot + 2]!)
  })
})
