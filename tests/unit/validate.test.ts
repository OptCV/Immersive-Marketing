import { describe, expect, test } from 'bun:test'
import { formatIssue, loadProject, withMarkers } from '../../src/core/validate.ts'
import { aurel, aurelDocs, type Docs } from '../fixtures.ts'

function errorsOf(mutate: (d: Docs) => void): string[] {
  const docs = aurelDocs()
  mutate(docs)
  const result = loadProject(docs)
  expect(result.ok).toBe(false)
  return result.ok ? [] : result.errors.map(formatIssue)
}

const el = (d: Docs, id: string) => d.scene.elements.find((e: any) => e.id === id)

describe('reference documents', () => {
  test('all three AUREL documents load and validate', () => {
    const result = loadProject(aurelDocs())
    if (!result.ok) throw new Error(result.errors.map(formatIssue).join('\n'))
    const p = result.project
    expect(p.campaign.id).toBe('aurel-golden')
    expect(p.elements).toHaveLength(10)
    expect(p.lighting.cues).toHaveLength(4)
    expect(new Set(p.elements.map((e) => e.role))).toEqual(new Set(['background', 'atmosphere', 'subject', 'visualEffects', 'branding']))
    expect(result.warnings.map(formatIssue)).toEqual([])
  })

  test('draw order is z then id, independent of array order', () => {
    const docs = aurelDocs()
    docs.scene.elements.reverse()
    const result = loadProject(docs)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.project.elements.map((e) => e.id)).toEqual(aurel().elements.map((e) => e.id))
  })

  test('markers resolve into keyframes', () => {
    const p = aurel()
    expect(p.elementsById.reflection!.resolvedTracks.opacity!.map((k) => k.at)).toEqual([0, 45, 150, 180])
  })

  test('cues are ordered by priority, then id', () => {
    expect(aurel().lighting.cues.map((c) => c.id)).toEqual(['dawn', 'hero-halo', 'bottle-glint-wall', 'sweep'])
  })
})

describe('rejections name the file, element and field', () => {
  test('bad role', () => {
    const errors = errorsOf((d) => (el(d, 'hero').role = 'foreground'))
    expect(errors).toContain("scene.json · hero · role is not one of background, atmosphere, subject, visualEffects, branding: 'foreground'")
  })

  test('environmental lighting on the canvas', () => {
    const errors = errorsOf((d) => (el(d, 'environment').role = 'environmentalLighting'))
    expect(errors[0]).toContain('scene.json · environment · role environmentalLighting belongs in the cue document')
  })

  test('duplicate element', () => {
    const errors = errorsOf((d) => d.scene.elements.push({ ...el(d, 'cta') }))
    expect(errors).toContain('scene.json · cta · id is a duplicate element id')
  })

  test('unknown asset', () => {
    const errors = errorsOf((d) => (el(d, 'hero').assetId = 'lamp'))
    expect(errors).toContain('scene.json · hero · assetId refers to missing asset lamp')
  })

  test('missing subject gives the documented message', () => {
    const errors = errorsOf((d) => (d.scene.elements = d.scene.elements.filter((e: any) => e.id !== 'hero')))
    expect(errors).toContain('scene.json · reflection · subjectId refers to missing element hero')
  })

  test('cyclic binding', () => {
    const errors = errorsOf((d) => {
      el(d, 'hero').subjectId = 'base-shadow'
    })
    expect(errors.some((e) => e.includes('cyclic binding') && e.includes('hero') && e.includes('base-shadow'))).toBe(true)
  })

  test('self binding', () => {
    const errors = errorsOf((d) => (el(d, 'hero').subjectId = 'hero'))
    expect(errors).toContain('scene.json · hero · subjectId binds the element to itself (cyclic binding)')
  })

  test('effect bound to a non-subject', () => {
    const errors = errorsOf((d) => (el(d, 'reflection').subjectId = 'environment'))
    expect(errors).toContain('scene.json · reflection · subjectId must refer to a subject element, but environment is background')
  })

  test('missing marker in a keyframe, trail and cue', () => {
    const errors = errorsOf((d) => (d.campaign.markers = {}))
    expect(errors).toContain('scene.json · reflection · tracks.progress[3].at refers to missing marker glintExit')
    expect(errors).toContain('scene.json · edge-trail · peakMarker refers to missing marker glintExit')
    expect(errors).toContain('cues.json · bottle-glint-wall · peakMarker refers to missing marker glintExit')
  })

  test('invalid times', () => {
    expect(errorsOf((d) => (el(d, 'headline').tracks.opacity[0].at = 400))).toContain(
      'scene.json · headline · tracks.opacity[0].at must resolve to an integer frame in [0, 360), got 400',
    )
    expect(errorsOf((d) => (el(d, 'headline').tracks.opacity[0].at = 12.5))[0]).toContain('got 12.5')
    expect(errorsOf((d) => (d.campaign.markers.glintExit = 360))).toContain('campaign.json · markers.glintExit must be an integer frame in [0, 360)')
    expect(errorsOf((d) => (d.cues.cues[0].end = 0))[0]).toContain('cues.json · dawn · start and end must be integer frames')
  })

  test('two keyframes at one resolved time', () => {
    const errors = errorsOf((d) => (d.campaign.markers.glintExit = 300))
    expect(errors).toContain('scene.json · reflection · tracks.progress has two keyframes at frame 300 after resolving markers')
  })

  test('escaping and remote paths', () => {
    expect(errorsOf((d) => (d.campaign.scene = '../outside.json'))).toContain('campaign.json · scene escapes the project directory')
    expect(errorsOf((d) => (d.campaign.lighting = 'C:/cues.json'))).toContain('campaign.json · lighting must not name a drive')
    expect(errorsOf((d) => (d.campaign.scene = 'https://example.com/scene.json'))).toContain(
      'campaign.json · scene must be a local file, not a URL or remote reference',
    )
    const errors = errorsOf((d) => d.campaign.assets.push({ id: 'photo', path: 'assets/../../secret.png', mediaType: 'image/png', credit: 'x', width: 10, height: 10 }))
    expect(errors).toContain('campaign.json · photo · path escapes the project directory')
  })

  test('unknown major version', () => {
    expect(errorsOf((d) => (d.campaign.version = '3.0.0'))).toEqual(['campaign.json · version has unsupported major version 3; this build reads 1.x and 2.x'])
  })

  test('unknown generator is never dispatched', () => {
    expect(errorsOf((d) => (d.campaign.assets[0].generator = 'eval'))).toContain(
      "campaign.json · set · generator is not an allowlisted built-in generator: 'eval'",
    )
  })

  test('unknown fields (such as script hooks) are rejected', () => {
    const errors = errorsOf((d) => (el(d, 'cta').onload = 'alert(1)'))
    expect(errors.some((e) => e.startsWith('scene.json · cta ·') && e.includes('onload'))).toBe(true)
  })

  test('missing palette slot and bad cue range', () => {
    expect(errorsOf((d) => (el(d, 'cta').colorSlot = 'gold'))).toContain('scene.json · cta · colorSlot refers to missing palette color gold')
    expect(errorsOf((d) => (d.cues.cues[1].target.from = 1))[0]).toContain('cues.json · sweep · target.from from must be less than to')
  })

  test('a flattened source needs its video and no layers', () => {
    expect(errorsOf((d) => (d.campaign.kind = 'flattened'))).toContain('campaign.json · video is required for a flattened source')
    expect(errorsOf((d) => (d.campaign.video = { assetId: 'set', fit: 'contain', activeRect: [0, 0, 1, 1] }))).toContain('campaign.json · video is only allowed on flattened sources')
  })

  test('non-object input', () => {
    const result = loadProject({ campaign: 'nope', scene: null, cues: [] })
    expect(result.ok).toBe(false)
  })
})

describe('marker overrides', () => {
  test('moving glintExit is a single data change and does not touch the source', () => {
    const p = aurel()
    const moved = withMarkers(p, { glintExit: 195 })
    expect(moved.ok).toBe(true)
    if (!moved.ok) return
    expect(moved.project.markers.glintExit).toBe(195)
    expect(p.markers.glintExit).toBe(180)
    expect((p.source.campaign as any).markers.glintExit).toBe(180)
    const a = structuredClone(moved.project.source.campaign as any)
    const b = structuredClone(p.source.campaign as any)
    delete a.markers
    delete b.markers
    expect(a).toEqual(b)
    expect(moved.project.source.scene).toBe(p.source.scene)
    expect(moved.project.source.cues).toBe(p.source.cues)
  })
})
