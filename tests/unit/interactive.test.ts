// T14/T15 headless contract: v2 source, 3D subject geometry, variants and export isolation.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { evaluateScene, modelEnvelope, projectedWidth, type DrawOp } from '../../src/core/evaluate.ts'
import { makeInteractiveCampaign, sourceName } from '../../src/core/interactive.ts'
import type { ModelAsset } from '../../src/core/schema.ts'
import { briefSchema, type Brief } from '../../src/core/template.ts'
import { formatIssue, loadProject, loadProjectOrThrow, type SourceDocuments } from '../../src/core/validate.ts'
import { applyVariant, exportDocuments, variantProject } from '../../src/core/variants.ts'

const ROOT = resolve(import.meta.dir, '../..')
const json = (p: string) => JSON.parse(readFileSync(resolve(ROOT, p), 'utf8'))
const reference: SourceDocuments = { campaign: json('examples/aurel/campaign.json'), scene: json('examples/aurel/scene.json'), cues: json('examples/aurel/cues.json') }
const binding = json('PostM5/examples/interaction.json')
const inventory = json('PostM5/examples/model-inventory.json') as { path: string; sha256: string; bytes: number; triangles: number; boundsMm: { min: number[]; max: number[] } }[]
const briefs: Brief[] = ['golden-hour', 'blue-hour'].map((n) => briefSchema.parse(json(`examples/briefs/${n}.json`)))

function modelFor(key: string): ModelAsset {
  const entry = inventory.find((e) => sourceName(e.path) === `aurel-${key}.glb`)!
  return {
    id: `model-${key}`,
    path: `assets/model-${key}.glb`,
    mediaType: 'model/gltf-binary',
    credit: 'kit model test fixture',
    sha256: entry.sha256,
    bytes: entry.bytes,
    triangles: entry.triangles,
    bounds: { min: entry.boundsMm.min.map((v) => v / 1000) as [number, number, number], max: entry.boundsMm.max.map((v) => v / 1000) as [number, number, number] },
  }
}

function build() {
  const result = makeInteractiveCampaign(reference, binding, { gold: { model: modelFor('gold') }, blue: { model: modelFor('blue') } }, briefs)
  if (!result.ok) throw new Error(result.errors.join('\n'))
  return result.documents
}

const op = <T extends DrawOp['type']>(ops: DrawOp[], type: T, id?: string) => ops.find((o) => o.type === type && (!id || o.elementId === id)) as Extract<DrawOp, { type: T }> | undefined

describe('interactive campaign from the kit binding', () => {
  const docs = build()
  const result = loadProject(docs)
  if (!result.ok) throw new Error(result.errors.map(formatIssue).join('\n'))
  const project = result.project

  test('is a valid v2 source with all six roles, the hero as a 3D subject and both variants', () => {
    expect(project.major).toBe(2)
    expect((docs.campaign as { version: string }).version).toBe('2.0.0')
    expect(project.elementsById.hero!.kind).toBe('model3d')
    expect(project.campaign.interaction!.variants.map((v) => v.key)).toEqual(['gold', 'blue'])
    expect(project.campaign.interaction!.defaultVariant).toBe('gold')
    expect(new Set(project.elements.map((e) => e.role)).size).toBe(5)
    expect(project.lighting.role).toBe('environmentalLighting')
    // No path from the kit is persisted.
    expect(JSON.stringify(docs)).not.toMatch(/models\/aurel-|PostM5/)
  })

  test('the base sits at [0.5, 0.71] and the framing envelope never changes while turning (no pumping)', () => {
    const rects = [0, 60, 120, 180, 255, 359].map((f) => op(evaluateScene(project, f).ops, 'model3d')!.subject)
    for (const s of rects) {
      expect(s.anchor[0]).toBeCloseTo(540, 6)
      expect(s.anchor[1]).toBeCloseTo(0.71 * 1920, 6)
      expect(s.rect).toEqual(rects[0]!.rect)
    }
    const yaws = rects.map((s) => s.model!.yawDeg)
    expect(yaws[2]).toBe(0) // authored yaw 0 at frame 120
    expect(yaws[0]).toBe(-6)
    expect(yaws[3]).toBe(6)
    expect(Math.abs(yaws[5]! - -6)).toBeLessThan(0.01) // seam
  })

  test('direct seek and sequential evaluation give identical transforms at 120', () => {
    const direct = op(evaluateScene(project, 120).ops, 'model3d')!.subject
    let seq = direct
    for (let f = 0; f <= 120; f++) seq = op(evaluateScene(project, f).ops, 'model3d')!.subject
    expect(seq).toEqual(direct)
  })

  test('viewer yaw adds to the authored turn and is clamped to ±24°; the envelope covers every allowed angle', () => {
    const at = (yawDeg: number, frame = 120) => op(evaluateScene(project, frame, { present: true, x: 0.5, proximity: 0.7, yawDeg }).ops, 'model3d')!.subject.model!
    expect(at(-9).yawDeg).toBe(-9)
    expect(at(18, 180).yawDeg).toBe(24)
    const bounds = modelFor('gold').bounds
    const env = modelEnvelope(bounds, 24)
    for (let a = -24; a <= 24; a += 1) expect(projectedWidth(bounds, a)).toBeLessThanOrEqual(env.w + 1e-9)
  })

  test('the contact shadow follows the current silhouette; hiding the hero removes shadow, glint and trail', () => {
    const scene = (yawDeg: number) => evaluateScene(project, 180, { present: true, x: 0.5, proximity: 0.7, yawDeg })
    const w0 = op(scene(-6).ops, 'shadow')!.subject.footprintW!
    const w1 = op(scene(18).ops, 'shadow')!.subject.footprintW!
    expect(w1).not.toBeCloseTo(w0, 3)
    const hidden = evaluateScene(project, 180, undefined, { hiddenElements: ['hero'] })
    expect(hidden.ops.map((o) => o.type)).not.toContain('model3d')
    expect(hidden.ops.map((o) => o.type)).not.toContain('shadow')
    expect(hidden.ops.map((o) => o.type)).not.toContain('glint')
    expect(hidden.ops.map((o) => o.type)).not.toContain('trail')
    expect(hidden.ops.some((o) => o.type === 'stoneStage')).toBe(true)
  })

  test('Blue swaps model, palette, headline, CTA and light together, as one validated project', () => {
    const blue = variantProject(project, 'blue')!
    const gold = variantProject(project, 'gold')!
    expect(blue.elementsById.hero!.kind === 'model3d' && blue.elementsById.hero!.assetId).toBe('model-blue')
    expect(blue.campaign.palette.light).toBe('#DAEEFF')
    expect((blue.elementsById.headline as { content: string }).content).toBe('Blue Hour')
    expect((blue.elementsById.cta as { content: string }).content).toBe('Explore the evening edition')
    expect(blue.lighting.cues.every((c) => c.color === '#DAEEFF')).toBe(true)
    expect(gold.campaign.palette.light).toBe('#FFC276')
    // The round blue bottle has a different (wider) silhouette and footprint.
    const sb = op(evaluateScene(blue, 120).ops, 'shadow')!.subject
    const sg = op(evaluateScene(gold, 120).ops, 'shadow')!.subject
    expect(sb.footprintW! / sb.rect.h).toBeGreaterThan(sg.footprintW! / sg.rect.h)
    // The right-edge peak marker is shared.
    expect(blue.markers.glintExit).toBe(180)
  })

  test('the wall accent is directional, bounded by peakLedMix × proximity, off for groups, and never in the clean ops', () => {
    const gold = variantProject(project, 'gold')!
    const neutral = evaluateScene(gold, 120)
    const right = evaluateScene(gold, 120, { present: true, x: 1, proximity: 1, single: true })
    const group = evaluateScene(gold, 120, { present: true, x: 1, proximity: 1, single: false })
    expect(Array.from(group.lighting.rgb)).toEqual(Array.from(neutral.lighting.rgb))
    const [top, rightN] = project.lighting.layout
    const rightZone = (top + Math.floor(rightN / 2)) * 3
    const leftZone = (project.lighting.layout[0] + rightN + project.lighting.layout[2] + 5) * 3
    expect(right.lighting.rgb[rightZone]! + right.lighting.rgb[rightZone + 2]!).toBeGreaterThan(neutral.lighting.rgb[rightZone]! + neutral.lighting.rgb[rightZone + 2]!)
    expect(Array.from(right.lighting.rgb.slice(leftZone, leftZone + 3))).toEqual(Array.from(neutral.lighting.rgb.slice(leftZone, leftZone + 3)))
    expect(right.ops.map((o) => o.type)).toEqual(neutral.ops.map((o) => o.type))
  })

  test('exports render only the saved default; a Blue default is explicit and a Gold copy is untouched', () => {
    const goldExport = exportDocuments(docs)
    expect(JSON.stringify(goldExport)).toEqual(JSON.stringify(applyVariant(docs, 'gold')))
    const blueDefault = JSON.parse(JSON.stringify(docs))
    blueDefault.campaign.interaction.defaultVariant = 'blue'
    const exported = loadProjectOrThrow(exportDocuments(blueDefault))
    expect(exported.elementsById.hero!.kind === 'model3d' && exported.elementsById.hero!.assetId).toBe('model-blue')
    expect(JSON.stringify(exportDocuments(docs))).toEqual(JSON.stringify(goldExport)) // the Gold source did not change
  })
})

describe('compatibility boundaries', () => {
  test('a v1 source using any v2 feature is refused with a precise message', () => {
    const docs = build()
    const v1 = JSON.parse(JSON.stringify(docs))
    v1.campaign.version = '1.0.0'
    const result = loadProject(v1)
    expect(result.ok).toBe(false)
    if (result.ok) return
    const messages = result.errors.map(formatIssue)
    expect(messages).toContain('campaign.json · interaction uses viewer interaction variants, which needs source version 2.0.0 (use “Save as interactive copy”)')
    expect(messages.some((m) => m.includes('hero · kind uses a 3D model subject'))).toBe(true)
    expect(messages.some((m) => m.includes('hero · tracks.yaw uses an authored turn'))).toBe(true)
  })

  test('the reference v1 source still validates unchanged as major 1, and a v1 → v2 version bump alone is valid', () => {
    expect(loadProjectOrThrow(reference).major).toBe(1)
    const bumped = JSON.parse(JSON.stringify(reference))
    bumped.campaign.version = '2.0.0'
    expect(loadProjectOrThrow(bumped).major).toBe(2)
  })

  test('a model asset must be referenced as model3d, and a binding naming a missing element is refused', () => {
    const docs = build()
    const bad = JSON.parse(JSON.stringify(docs))
    bad.scene.elements.find((e: { id: string }) => e.id === 'hero').kind = 'asset'
    delete bad.scene.elements.find((e: { id: string }) => e.id === 'hero').tracks
    delete bad.scene.elements.find((e: { id: string }) => e.id === 'hero').yawLimitDeg
    delete bad.scene.elements.find((e: { id: string }) => e.id === 'hero').mount
    expect(loadProject(bad).ok).toBe(false)
    const r = makeInteractiveCampaign(reference, { ...binding, targetElementId: 'product' }, { gold: { model: modelFor('gold') }, blue: { model: modelFor('blue') } }, briefs)
    expect(r.ok).toBe(false)
  })
})

describe('editing an interactive source', () => {
  test('pruning unused assets keeps variant models and their still fallbacks', async () => {
    const { pruneUnusedAssets } = await import('../../src/core/edits.ts')
    const still = { id: 'still-blue', path: 'assets/still-blue.png', mediaType: 'image/png', credit: 'still', width: 100, height: 160 }
    const r = makeInteractiveCampaign(reference, binding, { gold: { model: modelFor('gold') }, blue: { model: modelFor('blue'), still } }, briefs)
    if (!r.ok) throw new Error(r.errors.join())
    const ids = (d: SourceDocuments) => (d.campaign as { assets: { id: string }[] }).assets.map((a) => a.id).sort()
    const pruned = pruneUnusedAssets(r.documents)
    expect(ids(pruned)).toContain('model-blue')
    expect(ids(pruned)).toContain('still-blue')
    expect(ids(pruned)).not.toContain('bottle') // the replaced 2D bottle is no longer referenced
    expect(loadProject(pruned).ok).toBe(true)
  })
})
