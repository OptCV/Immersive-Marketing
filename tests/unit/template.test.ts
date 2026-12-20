import { describe, expect, test } from 'bun:test'
import { evaluateScene, type DrawOp } from '../../src/core/evaluate.ts'
import { setMarker, updateCue, updateElement, upsertAsset, pruneUnusedAssets, documentsEqual } from '../../src/core/edits.ts'
import { deriveBaseColor, instantiateBrief } from '../../src/core/template.ts'
import { loadProject, loadProjectOrThrow } from '../../src/core/validate.ts'
import { aurelDocs, readExample } from '../fixtures.ts'

const golden = readExample('examples/briefs/golden-hour.json')
const blue = readExample('examples/briefs/blue-hour.json')

function build(brief: unknown) {
  const r = instantiateBrief(brief)
  if (!r.ok) throw new Error(r.errors.join('\n'))
  return r.documents
}

const op = (docs: ReturnType<typeof build>, frame: number, id: string) =>
  evaluateScene(loadProjectOrThrow(docs), frame).ops.find((o) => o.elementId === id) as DrawOp

describe('fragrance-window v1', () => {
  test('the Golden Hour brief reproduces the reference AUREL documents exactly', () => {
    expect(build(golden)).toEqual(aurelDocs())
  })

  test('the base color derivation keeps the warm reference', () => {
    expect(deriveBaseColor('#FFC276')).toBe('#160B08')
  })

  test('Blue Hour uses the same template with a different product, copy, palette and light', () => {
    const g = build(golden)
    const b = build(blue)
    const ids = (d: any) => d.scene.elements.map((e: any) => `${e.id}:${e.role}:${e.kind}:${e.z}`)
    expect(ids(b)).toEqual(ids(g))
    expect((b.campaign as any).template).toEqual({ id: 'fragrance-window', version: 1 })
    expect((b.campaign as any).assets[1]).toEqual({ id: 'bottle', generator: 'perfumeBottle', shape: 'round' })
    expect((b.scene as any).elements.find((e: any) => e.id === 'headline').content).toBe('Blue Hour')
    expect((b.scene as any).elements.find((e: any) => e.id === 'cta').content).toBe('Explore the evening edition')
    const cues = (b.cues as any).cues
    expect(cues.every((c: any) => c.color === '#DAEEFF')).toBe(true)
    expect(cues.find((c: any) => c.id === 'bottle-glint-wall').intensity).toBe(0.42)
    expect(cues.find((c: any) => c.id === 'dawn').intensity).toBeCloseTo(0.18 * (0.42 / 0.55), 4)
    const base = (b.cues as any).baseColor as string
    expect(Number.parseInt(base.slice(5, 7), 16)).toBeGreaterThan(Number.parseInt(base.slice(1, 3), 16)) // cool: blue > red
  })

  test('both products share the anchor, baseline and shadow; silhouettes differ without stretching', () => {
    const g = build(golden)
    const b = build(blue)
    const gh = op(g, 255, 'hero') as Extract<DrawOp, { type: 'perfumeBottle' }>
    const bh = op(b, 255, 'hero') as Extract<DrawOp, { type: 'perfumeBottle' }>
    expect(bh.subject.anchor).toEqual(gh.subject.anchor)
    expect(bh.subject.rect.y + bh.subject.rect.h).toBeCloseTo(gh.subject.rect.y + gh.subject.rect.h)
    expect(gh.subject.shape).toBe('faceted')
    expect(bh.subject.shape).toBe('round')
    expect(bh.subject.rect.w / bh.subject.rect.h).toBeCloseTo(0.66)
    expect(gh.subject.rect.w / gh.subject.rect.h).toBeCloseTo(0.6)
    const gs = op(g, 255, 'base-shadow') as Extract<DrawOp, { type: 'shadow' }>
    const bs = op(b, 255, 'base-shadow') as Extract<DrawOp, { type: 'shadow' }>
    expect(bs.subject.anchor).toEqual(gs.subject.anchor)
    expect((op(b, 255, 'headline') as any).y).toBe((op(g, 255, 'headline') as any).y)
  })

  test('a landscape canvas re-lays the template without stretching the artwork', () => {
    const docs = build({ ...(blue as object), id: 'aurel-blue-wide', canvas: { width: 1920, height: 1080 } })
    const p = loadProjectOrThrow(docs)
    expect(p.lighting.layout).toEqual([32, 18, 32, 18])
    const hero = op(docs, 255, 'hero') as Extract<DrawOp, { type: 'perfumeBottle' }>
    expect(hero.subject.rect.w / hero.subject.rect.h).toBeCloseTo(0.66)
    expect(hero.subject.rect.y + hero.subject.rect.h).toBeCloseTo(0.78 * 1080)
    const stage = op(docs, 255, 'environment') as Extract<DrawOp, { type: 'stoneStage' }>
    expect(stage.groundX).toBeCloseTo(hero.subject.anchor[0])
    expect(stage.plinthRadius).toBeGreaterThan(hero.subject.rect.w / 2)
    for (const id of ['wordmark', 'headline', 'cta']) {
      const t = op(docs, 255, id) as Extract<DrawOp, { type: 'text' }>
      expect(t.x).toBeGreaterThan(hero.subject.rect.x + hero.subject.rect.w)
    }
  })

  test('invalid briefs are rejected with the field named', () => {
    const bad = (patch: object) => {
      const r = instantiateBrief({ ...(golden as object), ...patch })
      expect(r.ok).toBe(false)
      return r.ok ? [] : r.errors
    }
    expect(bad({ template: { id: 'poster', version: 1 } })).toEqual(['brief · template poster version 1 is not installed'])
    expect(bad({ template: { id: 'fragrance-window', version: 2 } })[0]).toContain('version 2 is not installed')
    expect(bad({ palette: { back: 'plum', glass: '#000000', metal: '#000000', light: '#000000', type: '#000000' } })[0]).toContain(
      'brief · palette.back must be a six-digit',
    )
    expect(bad({ glintExit: 300 })[0]).toContain('glintExit must be a frame from 151 to 299')
    expect(bad({ headline: '' })[0]).toContain('brief · headline')
    expect(bad({ artwork: 'square' })[0]).toContain('brief · artwork')
    expect(bad({ id: 'Bad Id' })[0]).toContain('brief · id must be a lowercase identifier')
    expect(bad({ script: 'alert(1)' }).join()).toContain('script')
    expect(bad({ canvas: { width: 1081, height: 1920 } })[0]).toContain('canvas.width must be an even number')
  })
})

describe('pure edit operations', () => {
  test('edits return new documents and never mutate their input', () => {
    const docs = aurelDocs()
    const frozen = JSON.stringify(docs)
    const edited = updateElement(docs, 'headline', { content: 'Late Light' })
    expect(JSON.stringify(docs)).toBe(frozen)
    expect((edited.scene as any).elements.find((e: any) => e.id === 'headline').content).toBe('Late Light')
    expect(edited.cues).toBe(docs.cues) // structural sharing
    expect(documentsEqual(docs, edited)).toBe(false)
    expect(documentsEqual(docs, aurelDocs())).toBe(true)
  })

  test('marker, cue and asset edits validate through the loader', () => {
    let docs = setMarker(aurelDocs(), 'glintExit', 195)
    docs = updateCue(docs, 'sweep', { color: '#FF0000', intensity: 0.3 })
    docs = upsertAsset(docs, { id: 'photo', path: 'assets/photo.png', mediaType: 'image/png', credit: 'Studio shot', width: 600, height: 1000 })
    docs = updateElement(docs, 'hero', { assetId: 'photo' })
    const p = loadProjectOrThrow(docs)
    expect(p.markers.glintExit).toBe(195)
    const hero = evaluateScene(p, 255).ops.find((o) => o.elementId === 'hero')!
    expect(hero.type).toBe('image')
    const g = (hero as Extract<DrawOp, { type: 'image' }>).subject!
    expect(g.rect.w / g.rect.h).toBeCloseTo(0.6) // 600 × 1000 contained, never stretched
    expect(g.rect.y + g.rect.h).toBeCloseTo(0.71 * 1920)
    // The glint and shadow bind to the imported product's geometry.
    const glint = evaluateScene(p, 120).ops.find((o) => o.elementId === 'reflection') as Extract<DrawOp, { type: 'glint' }>
    expect(glint.subject.shape).toBe('image')
    const pruned = pruneUnusedAssets(docs)
    expect((pruned.campaign as any).assets.map((a: any) => a.id)).toEqual(['set', 'dust', 'photo'])
  })

  test('an invalid edit is caught before it can be accepted', () => {
    const docs = updateElement(aurelDocs(), 'cta', { fontSize: -1 })
    expect(loadProject(docs).ok).toBe(false)
    expect(() => updateElement(aurelDocs(), 'missing', {})).toThrow('No element missing')
  })
})
