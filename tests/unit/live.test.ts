// T17/T18 pure parts: the live state sequence (no automatic retry), the render
// budget (degrade, then fall back), the shared accent (Studio wall = device
// path), shared replay and input expiry.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { evaluateScene } from '../../src/core/evaluate.ts'
import { DEFAULT_RULES, initialInteraction, reduceInteraction } from '../../src/core/interaction.ts'
import { parseTrace } from '../../src/core/interaction-trace.ts'
import { checkLiveManifest } from '../../src/core/live.ts'
import { loadProjectOrThrow } from '../../src/core/validate.ts'
import { isInputStale, replayRow } from '../../src/core/viewer.ts'
import { accentMix, applyAccent, zoneColumns } from '../../src/lighting/accent.ts'
import { evaluateCinematicFrame } from '../../src/lighting/cues.ts'
import { INITIAL_LIVE, liveTransition, RenderBudget, type LiveEvent, type LiveMachine } from '../../src/player/live-state.ts'
import { miniInteractive } from '../live-fixture.ts'

const ROOT = resolve(import.meta.dir, '../..')
const run = (events: LiveEvent[], m: LiveMachine = INITIAL_LIVE) => events.reduce(liveTransition, m)

describe('live state sequence', () => {
  test('preflight → live → (fade →) fallback; a failed preflight plays the film', () => {
    expect(run([{ type: 'start' }, { type: 'preflight-ok' }]).phase).toBe('live')
    const failed = run([{ type: 'start' }, { type: 'preflight-failed', reason: 'no WebGL' }])
    expect(failed).toMatchObject({ phase: 'fallback', cause: 'preflight', reason: 'no WebGL', attempts: 1 })
    const fading = run([{ type: 'start' }, { type: 'preflight-ok' }, { type: 'failure', cause: 'gpu', reason: 'lost', fade: true }])
    expect(fading.phase).toBe('fading')
    expect(liveTransition(fading, { type: 'fade-done' })).toMatchObject({ phase: 'fallback', cause: 'gpu' })
    expect(run([{ type: 'start' }, { type: 'preflight-ok' }, { type: 'failure', cause: 'performance', reason: 'slow', fade: false }]).phase).toBe('fallback')
  })

  test('nothing leaves the fallback except an operator retry (no automatic restart loop)', () => {
    let m = run([{ type: 'start' }, { type: 'preflight-failed', reason: 'x' }])
    for (const e of [{ type: 'start' }, { type: 'preflight-ok' }, { type: 'fade-done' }, { type: 'failure', cause: 'gpu', reason: 'y', fade: false }] as LiveEvent[]) m = liveTransition(m, e)
    expect(m.phase).toBe('fallback')
    m = liveTransition(m, { type: 'retry' })
    expect(m).toMatchObject({ phase: 'preflight', attempts: 2 })
  })

  test('a blocked start goes straight to the film without a preflight', () => {
    expect(run([{ type: 'start', blocked: 'too many unfinished starts' }])).toMatchObject({ phase: 'fallback', cause: 'blocked', attempts: 0 })
  })

  test('events in the wrong phase are ignored', () => {
    const live = run([{ type: 'start' }, { type: 'preflight-ok' }])
    expect(liveTransition(live, { type: 'retry' })).toBe(live)
    expect(liveTransition(live, { type: 'preflight-failed', reason: 'late' })).toBe(live)
    expect(liveTransition(INITIAL_LIVE, { type: 'failure', cause: 'gpu', reason: 'z', fade: false })).toBe(INITIAL_LIVE)
  })
})

describe('render budget', () => {
  test('within budget stays ok', () => {
    const b = new RenderBudget(30)
    for (let i = 0; i < 90; i++) b.add(12)
    for (let i = 0; i < 10; i++) expect(b.check()).toBe('ok')
    expect(b.p95()).toBe(12)
  })

  test('sustained overload lowers the internal resolution twice, then falls back; a short spike does not', () => {
    const b = new RenderBudget(30)
    const feed = (ms: number) => {
      for (let i = 0; i < 90; i++) b.add(ms)
    }
    feed(45)
    expect([b.check(), b.check()]).toEqual(['ok', 'ok'])
    expect(b.check()).toBe('degrade')
    expect(b.scale).toBeCloseTo(0.7)
    feed(45)
    b.check()
    b.check()
    expect(b.check()).toBe('degrade')
    expect(b.scale).toBe(0.5)
    feed(45)
    b.check()
    b.check()
    expect(b.check()).toBe('fallback')
    const spike = new RenderBudget(30)
    for (let i = 0; i < 90; i++) spike.add(i < 3 ? 80 : 10)
    expect([spike.check(), spike.check(), spike.check()]).toEqual(['ok', 'ok', 'ok'])
  })
})

describe('shared accent (T18)', () => {
  const layout = [18, 32, 18, 32] as const
  const flat = () => new Uint8Array(100 * 3).fill(60)

  test('no viewer, a group or mix 0 leave the base untouched', () => {
    expect(accentMix({ present: false, proximity: 1 }, 0.25)).toBe(0)
    expect(accentMix({ present: true, single: false, proximity: 1 }, 0.25)).toBe(0)
    expect(accentMix({ present: true, single: true, proximity: 0.6 }, 0.25)).toBeCloseTo(0.15)
    expect(applyAccent(flat(), layout, 0.2, 0, '#7FA8FF')).toEqual(flat())
  })

  test('the accent follows the viewer side and never touches the far side', () => {
    const cols = zoneColumns(layout)
    const lit = applyAccent(flat(), layout, 0.1, 0.25, '#7FA8FF')
    const changed = (z: number) => lit[z * 3] !== 60 || lit[z * 3 + 1] !== 60 || lit[z * 3 + 2] !== 60
    expect(cols.some((c, z) => c < 0.2 && changed(z))).toBe(true)
    expect(cols.every((c, z) => (c > 0.6 ? !changed(z) : true))).toBe(true)
  })

  test('the Studio wall preview is the cinematic frame plus exactly this accent', async () => {
    const project = loadProjectOrThrow(await miniInteractive())
    const viewer = { present: true, single: true, x: 0.3, proximity: 0.8, near: true }
    const scene = evaluateScene(project, 12, viewer)
    const base = evaluateCinematicFrame(project.lighting, 12, { markers: project.markers, frameCount: project.campaign.frameCount, loop: project.campaign.loop })
    const mix = accentMix(viewer, DEFAULT_RULES.peakLedMix)
    expect(scene.lighting.rgb).toEqual(applyAccent(base, project.lighting.layout, 0.3, mix, project.campaign.palette.light!))
  })
})

describe('shared replay and input expiry', () => {
  test('replayRow reproduces the 18 reference records (the function the Studio and the player both use)', () => {
    const trace = parseTrace(JSON.parse(readFileSync(resolve(ROOT, 'PostM5/examples/viewer-trace.json'), 'utf8')))
    if (!trace.ok) throw new Error('trace')
    const expected = JSON.parse(readFileSync(resolve(ROOT, 'PostM5/examples/expected-replay.json'), 'utf8')) as unknown[]
    let state = initialInteraction('s', 2, 0)
    const out = trace.trace.rows.map((row) => {
      const r = replayRow(state, row, 's', DEFAULT_RULES, ['gold', 'blue'])
      state = r.state
      const { tMs: _t, ...rest } = r.record
      return rest
    })
    expect(out as unknown[]).toEqual(expected)
  })

  test('present input with no packet for staleMs is stale; absent or fresh input is not', () => {
    let s = initialInteraction('s', 1, 0)
    expect(isInputStale(s, 10_000, 1500)).toBe(false)
    s = reduceInteraction(s, { session: 's', seq: 1, tMs: 100, state: { present: true, count: 1, x: 0.3, y: 0.5, proximity: 0.7 } })
    expect(isInputStale(s, 1599, 1500)).toBe(false)
    expect(isInputStale(s, 1600, 1500)).toBe(true)
    s = reduceInteraction(s, { session: 's', seq: 2, tMs: 1700, state: { present: false, count: 0, x: 0.3, y: 0.5, proximity: 0 } })
    expect(isInputStale(s, 9000, 1500)).toBe(false)
  })
})

describe('live manifest (pure checks)', () => {
  test('a v1 manifest or random JSON is not a live edition', () => {
    const v1 = JSON.parse(readFileSync(resolve(ROOT, 'tests/fixtures/v1-package-m5/manifest.json'), 'utf8'))
    const r = checkLiveManifest(v1)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors[0]).toContain('is not a live edition')
    expect(checkLiveManifest(null).ok).toBe(false)
  })
})
