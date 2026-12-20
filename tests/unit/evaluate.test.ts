import { describe, expect, test } from 'bun:test'
import { PlaybackClock } from '../../src/core/clock.ts'
import { evaluateScene, type DrawOp, type EvaluatedScene } from '../../src/core/evaluate.ts'
import { evaluateCinematicLinear } from '../../src/lighting/cues.ts'
import { loadProjectOrThrow, withMarkers } from '../../src/core/validate.ts'
import { aurel, aurelDocs } from '../fixtures.ts'

const project = aurel()
const op = (s: EvaluatedScene, id: string) => s.ops.find((o) => o.elementId === id)
const ids = (s: EvaluatedScene) => s.ops.map((o) => o.elementId)

describe('deterministic evaluation', () => {
  test('frame 120 direct, by stepping and after seeking backward are identical', () => {
    const direct = evaluateScene(project, 120)
    const clock = new PlaybackClock({ fps: 30, frameCount: 360, loop: true })
    let stepped = evaluateScene(project, clock.frameAt(0))
    for (let i = 0; i < 120; i++) stepped = evaluateScene(project, clock.step(1, i))
    clock.seek(330, 0)
    evaluateScene(project, clock.frameAt(0))
    const back = evaluateScene(project, clock.seek(120, 0))
    expect(stepped).toEqual(direct)
    expect(back).toEqual(direct)
  })

  test('a different seed changes only seed-dependent artwork', () => {
    const docs = aurelDocs()
    docs.campaign.seed = 1234
    const other = loadProjectOrThrow(docs)
    for (const frame of [0, 120, 180, 255]) {
      const a = evaluateScene(project, frame)
      const b = evaluateScene(other, frame)
      expect(ids(a)).toEqual(ids(b))
      const changed = a.ops.filter((o, i) => JSON.stringify(o) !== JSON.stringify(b.ops[i])).map((o) => o.type)
      expect(changed.length).toBeGreaterThan(0)
      for (const type of changed) expect(['goldDust', 'stoneStage']).toContain(type)
      expect(a.lighting.rgb).toEqual(b.lighting.rgb)
    }
  })

  test('toggling one dust element leaves the other unchanged', () => {
    const a = evaluateScene(project, 77)
    const b = evaluateScene(project, 77, undefined, { hiddenElements: ['motes-back'] })
    expect(op(b, 'motes-back')).toBeUndefined()
    expect(op(b, 'motes-front')).toEqual(op(a, 'motes-front'))
  })

  test('the contact shadow draws below its subject', () => {
    const order = ids(evaluateScene(project, 120))
    expect(order.indexOf('base-shadow')).toBeLessThan(order.indexOf('hero'))
    expect(order).toEqual(['environment', 'motes-back', 'base-shadow', 'hero', 'reflection', 'motes-front', 'wordmark', 'headline', 'cta'])
  })

  test('the bottle base sits on the plinth at 71% of the height', () => {
    const hero = op(evaluateScene(project, 0), 'hero') as Extract<DrawOp, { type: 'perfumeBottle' }>
    expect(hero.subject.anchor[1]).toBeCloseTo(0.71 * 1920)
    expect(hero.subject.rect.y + hero.subject.rect.h).toBeCloseTo(0.71 * 1920)
    const stage = op(evaluateScene(project, 0), 'environment') as Extract<DrawOp, { type: 'stoneStage' }>
    expect(stage.groundY).toBeCloseTo(0.71 * 1920)
    expect(stage.rect).toEqual({ x: -108, y: -192, w: 1296, h: 2304 })
    // Contain fit preserves the silhouette aspect.
    expect(hero.subject.rect.w / hero.subject.rect.h).toBeCloseTo(0.6)
  })
})

describe('layer independence', () => {
  test('hiding the subject removes it and its dependent effects only', () => {
    const full = evaluateScene(project, 120)
    const hidden = evaluateScene(project, 120, undefined, { hiddenRoles: ['subject'] })
    for (const id of ['hero', 'base-shadow', 'reflection', 'edge-trail']) expect(op(hidden, id)).toBeUndefined()
    expect(hidden.status['base-shadow']!.status).toBe('suppressed')
    for (const id of ['environment', 'motes-back', 'motes-front', 'wordmark']) expect(op(hidden, id)).toEqual(op(full, id))
  })

  test('hiding atmosphere leaves the bottle geometry unchanged', () => {
    const full = evaluateScene(project, 120)
    const hidden = evaluateScene(project, 120, undefined, { hiddenRoles: ['atmosphere'] })
    expect(op(hidden, 'hero')).toEqual(op(full, 'hero'))
    expect(op(hidden, 'motes-back')).toBeUndefined()
  })

  test('soloing effects keeps their masks without drawing the subject', () => {
    const full = evaluateScene(project, 165)
    const solo = evaluateScene(project, 165, undefined, { soloRoles: ['visualEffects'] })
    expect(ids(solo)).toEqual(['base-shadow', 'reflection', 'edge-trail'])
    expect(op(solo, 'reflection')).toEqual(op(full, 'reflection'))
  })

  test('disabling visual effects at 165 removes the glint and keeps the bottle', () => {
    const full = evaluateScene(project, 165)
    const glint = op(full, 'reflection') as Extract<DrawOp, { type: 'glint' }>
    expect(glint.opacity).toBeGreaterThan(0.4)
    const off = evaluateScene(project, 165, undefined, { hiddenRoles: ['visualEffects'] })
    expect(op(off, 'reflection')).toBeUndefined()
    expect(op(off, 'hero')).toEqual(op(full, 'hero'))
  })

  test('environmental lighting never changes the canvas instructions', () => {
    for (const frame of [0, 120, 180, 255]) {
      const on = evaluateScene(project, frame)
      const off = evaluateScene(project, frame, undefined, { hiddenRoles: ['environmentalLighting'] })
      expect(off.ops).toEqual(on.ops)
      expect(on.lighting.enabled).toBe(true)
      expect(off.lighting.enabled).toBe(false)
    }
  })

  test('hiding branding at 255 does not disturb the product', () => {
    const full = evaluateScene(project, 255)
    const hidden = evaluateScene(project, 255, undefined, { hiddenRoles: ['branding'] })
    expect(op(hidden, 'hero')).toEqual(op(full, 'hero'))
    expect(ids(hidden).filter((id) => ['wordmark', 'headline', 'cta'].includes(id))).toEqual([])
  })

  test('stored visibility is respected and reported', () => {
    const docs = aurelDocs()
    docs.scene.elements.find((e: any) => e.id === 'hero').visible = false
    const s = evaluateScene(loadProjectOrThrow(docs), 120)
    expect(s.status.hero!.reason).toBe('hidden in the saved source')
    expect(op(s, 'reflection')).toBeUndefined()
  })
})

describe('timeline moments', () => {
  test('at 180 the trail reaches the right border at full strength', () => {
    const trail = op(evaluateScene(project, 180), 'edge-trail') as Extract<DrawOp, { type: 'trail' }>
    expect(trail.head).toBe(1)
    expect(trail.tail).toBe(0)
    expect(trail.intensity).toBe(1)
    expect(trail.path.at(-1)![0]).toBe(1080)
    expect(op(evaluateScene(project, 149), 'edge-trail')).toBeUndefined()
    expect(op(evaluateScene(project, 211), 'edge-trail')).toBeUndefined()
  })

  test('the branding copy holds from 210 to 300', () => {
    for (const f of [210, 255, 299]) expect(op(evaluateScene(project, f), 'headline')!.opacity).toBe(1)
    expect(evaluateScene(project, 120).status.headline!.status).toBe('transparent')
  })

  test('moving glintExit to 195 moves trail and wall peak by exactly half a second', () => {
    const moved = withMarkers(project, { glintExit: 195 })
    if (!moved.ok) throw new Error('override failed')
    const trailAt = (p: typeof project, f: number) => (op(evaluateScene(p, f), 'edge-trail') as any)?.intensity ?? 0
    const rightPeak = (p: typeof project) => {
      let best = -1
      let bestFrame = -1
      for (let f = 0; f < 360; f++) {
        const lin = evaluateCinematicLinear(p.lighting, f, { markers: p.markers, frameCount: 360, loop: true })
        const o = (18 + 16) * 3 // a central right-edge zone, compared in linear light
        const v = lin[o]! + lin[o + 1]! + lin[o + 2]!
        if (v > best) [best, bestFrame] = [v, f]
      }
      return bestFrame
    }
    const trailPeak = (p: typeof project) => {
      let best = -1
      let bestFrame = -1
      for (let f = 0; f < 360; f++) if (trailAt(p, f) > best) [best, bestFrame] = [trailAt(p, f), f]
      return bestFrame
    }
    expect(trailPeak(project)).toBe(180)
    expect(rightPeak(project)).toBe(180)
    expect(trailPeak(moved.project)).toBe(195)
    expect(rightPeak(moved.project)).toBe(195)
    expect((195 - 180) / project.campaign.fps).toBe(0.5)
    const glint = (p: typeof project, f: number) => (op(evaluateScene(p, f), 'reflection') as any).opacity
    expect(glint(project, 180)).toBe(0)
    expect(glint(moved.project, 180)).toBeGreaterThan(0)
    expect(glint(moved.project, 195)).toBe(0)
  })
})

describe('loop', () => {
  test('frame 360 is frame 0', () => {
    expect(evaluateScene(project, 360)).toEqual(evaluateScene(project, 0))
    expect(evaluateScene(project, -1).frame).toBe(359)
  })

  test('the seam has no flash or jump', () => {
    const last = evaluateScene(project, 359)
    const first = evaluateScene(project, 0)
    expect(ids(last)).toEqual(ids(first))
    for (const o of last.ops) {
      const next = op(first, o.elementId)!
      expect(Math.abs(o.opacity - next.opacity)).toBeLessThan(0.02)
    }
    const glint = (s: EvaluatedScene) => (op(s, 'reflection') as any).progress
    expect(glint(last)).toBe(0)
    expect(glint(first)).toBe(0)
    // Dust moves by at most one frame's travel across the seam.
    const a = (op(last, 'motes-back') as any).particles
    const b = (op(first, 'motes-back') as any).particles
    const before = (op(evaluateScene(project, 358), 'motes-back') as any).particles
    const step = Math.max(...a.map((p: any, i: number) => Math.hypot(p.x - before[i].x, p.y - before[i].y)))
    const seam = Math.max(...a.map((p: any, i: number) => (b[i] ? Math.hypot(p.x - b[i].x, p.y - b[i].y) : 0)))
    expect(seam).toBeLessThan(step * 1.5 + 0.5)
  })

  test('wall light changes smoothly everywhere, including the seam', () => {
    let worst = 0
    for (let f = 0; f < 360; f++) {
      const a = evaluateScene(project, f).lighting.rgb
      const b = evaluateScene(project, f + 1).lighting.rgb
      for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i]! - b[i]!))
    }
    expect(worst).toBeLessThanOrEqual(24)
  })
})

describe('branding safety', () => {
  test('back dust stays out of the wordmark band', () => {
    for (let f = 0; f < 360; f += 7) {
      const dust = op(evaluateScene(project, f), 'motes-back') as Extract<DrawOp, { type: 'goldDust' }>
      const y = 0.11 * 1920
      const half = 0.05 * 1920 * 0.75
      for (const p of dust.particles) if (p.y > y - half && p.y < y + half) expect(p.a).toBeLessThan(0.003)
    }
  })
})
