// T13: the real behavior reducer against the kit's 18 reference records, plus
// the regression cases the acceptance matrix asks for. The expected file is
// read here, on the test side only; the application never imports it.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  DEFAULT_RULES,
  initialInteraction,
  interactionRulesSchema,
  interactionView,
  reduceInteraction,
  type InteractionPacket,
  type InteractionState,
} from '../../src/core/interaction.ts'
import { parseTrace, traceRowToPacket } from '../../src/core/interaction-trace.ts'

const KIT = resolve(import.meta.dir, '../../PostM5/examples')
const read = (name: string) => JSON.parse(readFileSync(resolve(KIT, name), 'utf8'))
const binding = read('interaction.json') as { variants: { key: string }[]; viewer: Record<string, unknown> }
const expected = read('expected-replay.json') as { seq: number; state: string; variant: string; yawDeg: number; changed: boolean; flare: boolean; swaps: number }[]

const rules = interactionRulesSchema.parse(binding.viewer)
const keys = binding.variants.map((v) => v.key)

function replay(rows: InteractionPacket[], start = initialInteraction('trace', keys.length, 0)) {
  let state = start
  return rows.map((packet) => {
    state = reduceInteraction(state, packet, rules)
    const view = interactionView(state, packet.tMs, rules)
    return { state, row: { seq: packet.seq, state: state.mode as string, variant: keys[state.variantIndex]!, yawDeg: view.yawDeg, changed: state.changed, flare: view.flare, swaps: state.swaps } }
  })
}

const packet = (seq: number, tMs: number, s: Partial<InteractionPacket['state']> & { count: number }, extra: Partial<InteractionPacket> = {}): InteractionPacket => ({
  session: 's',
  seq,
  tMs,
  state: { present: s.count > 0, x: 0.5, y: 0.5, proximity: 0, ...s },
  ...extra,
})

describe('reference trace (PostM5/examples)', () => {
  const parsed = parseTrace(read('viewer-trace.json'))
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'))
  const trace = parsed.trace

  test('the kit binding uses the product default rules', () => {
    expect(rules).toEqual(DEFAULT_RULES)
    expect(trace.frame).toBe(120)
  })

  test('all 18 logical states match expected-replay.json', () => {
    const actual = replay(trace.rows.map((r) => traceRowToPacket(r, 'trace'))).map((r) => r.row)
    expect(actual).toHaveLength(18)
    expect(actual).toEqual(expected)
  })

  test('the timeline milestones from the guide', () => {
    const rows = replay(trace.rows.map((r) => traceRowToPacket(r, 'trace'))).map((r) => r.row)
    const at = (seq: number) => rows[seq]!
    expect([at(2).state, at(2).variant, at(2).yawDeg]).toEqual(['near', 'gold', -9])
    expect([at(3).state, at(3).yawDeg]).toEqual(['near', 9])
    expect(rows.filter((r) => r.seq === 4 || r.seq === 5).map((r) => r.changed)).toEqual([true, false])
    expect([at(6).flare, at(7).flare]).toEqual([true, true])
    expect([at(9).state, at(9).variant, at(10).variant]).toEqual(['group', 'blue', 'blue'])
    expect([at(12).changed, at(13).changed, at(14).changed]).toEqual([true, false, true])
    expect([at(15).variant, at(15).swaps, at(17).swaps]).toEqual(['gold', 3, 0])
  })

  test('the raise at 1,810 ms does not restart the shimmer started at 1,650 ms', () => {
    const steps = replay(trace.rows.slice(0, 8).map((r) => traceRowToPacket(r, 'trace')))
    expect(steps[7]!.state.lastRaiseMs).toBe(1650)
    expect(steps[7]!.state.recent.at(-1)).toMatchObject({ kind: 'raise', outcome: 'rejected', reason: 'cooldown' })
  })
})

describe('reducer robustness', () => {
  const enterNear = (): InteractionState => {
    let s = initialInteraction('s', 2)
    s = reduceInteraction(s, packet(0, 0, { count: 1, proximity: 0.8 }), rules)
    return reduceInteraction(s, packet(1, 100, { count: 1, proximity: 0.8 }), rules)
  }

  test('stale session, duplicate and out-of-order sequence, non-advancing time and invalid samples are rejected without effect', () => {
    const s = enterNear()
    const cases: InteractionPacket[] = [
      { ...packet(2, 200, { count: 1, proximity: 0.8 }, { gesture: 'swipeRight' }), session: 'old' },
      packet(1, 200, { count: 1, proximity: 0.8 }, { gesture: 'swipeRight' }),
      packet(0, 200, { count: 1, proximity: 0.8 }, { gesture: 'swipeRight' }),
      packet(2, 100, { count: 1, proximity: 0.8 }, { gesture: 'swipeRight' }),
      packet(2, 200, { count: 1, proximity: Number.NaN }, { gesture: 'swipeRight' }),
      packet(2, 200, { count: -1 }, { gesture: 'swipeRight' }),
    ]
    for (const p of cases) {
      const after = reduceInteraction(s, p, rules)
      expect(after.variantIndex).toBe(s.variantIndex)
      expect(after.lastSeq).toBe(s.lastSeq)
      expect(after.rejected).toBe(s.rejected + 1)
    }
    expect(reduceInteraction(s, cases[0]!, rules).recent.at(-1)!.reason).toBe('stale session')
    expect(reduceInteraction(s, cases[1]!, rules).recent.at(-1)!.reason).toBe('duplicate sequence')
  })

  test('hysteresis: enter at ≥ 0.65, stay near until ≤ 0.45, noise around one threshold does not flap', () => {
    let s = initialInteraction('s', 2)
    const modes: string[] = []
    const prox = [0.5, 0.64, 0.65, 0.5, 0.46, 0.451, 0.45, 0.6, 0.64, 0.66]
    prox.forEach((p, i) => {
      s = reduceInteraction(s, packet(i, i * 50, { count: 1, proximity: p }), rules)
      modes.push(s.mode)
    })
    expect(modes).toEqual(['present', 'present', 'near', 'near', 'near', 'near', 'present', 'present', 'present', 'near'])
  })

  test('a gesture during entry (previous state not near) cannot select a product', () => {
    let s = initialInteraction('s', 2)
    s = reduceInteraction(s, packet(0, 0, { count: 1, proximity: 0.3 }), rules)
    s = reduceInteraction(s, packet(1, 100, { count: 1, proximity: 0.9 }, { gesture: 'swipeRight' }), rules)
    expect([s.mode, s.variantIndex, s.changed]).toEqual(['near', 0, false])
  })

  test('one accepted swipe changes the product exactly once, however many identical frames follow', () => {
    let s = enterNear()
    s = reduceInteraction(s, packet(2, 900, { count: 1, proximity: 0.8 }, { gesture: 'swipeRight' }), rules)
    expect([s.variantIndex, s.swaps]).toEqual([1, 1])
    for (let i = 0; i < 30; i++) s = reduceInteraction(s, packet(3 + i, 901 + i * 33, { count: 1, proximity: 0.8 }), rules)
    expect([s.variantIndex, s.swaps, s.changed]).toEqual([1, 1, false])
  })

  test('the shared swipe cooldown is measured from the last accepted swipe; a rejected swipe does not restart it', () => {
    let s = enterNear()
    s = reduceInteraction(s, packet(2, 1000, { count: 1, proximity: 0.8 }, { gesture: 'swipeRight' }), rules)
    s = reduceInteraction(s, packet(3, 1500, { count: 1, proximity: 0.8 }, { gesture: 'swipeLeft' }), rules) // rejected
    s = reduceInteraction(s, packet(4, 1800, { count: 1, proximity: 0.8 }, { gesture: 'swipeLeft' }), rules) // 800 ms after the accepted one
    expect([s.variantIndex, s.swaps]).toEqual([0, 2])
  })

  test('group mode suppresses gestures and centres; a new session starts neutral; the event list stays bounded', () => {
    let s = enterNear()
    s = reduceInteraction(s, packet(2, 1000, { count: 2, x: 0.9, proximity: 0.9 }, { gesture: 'raise' }), rules)
    expect(s.mode).toBe('group')
    expect(interactionView(s, 1000, rules)).toMatchObject({ yawDeg: 0, x: 0.5, flare: false })
    for (let i = 0; i < 100; i++) s = reduceInteraction(s, packet(3 + i, 1100 + i, { count: 1, proximity: 0.8 }, { gesture: 'raise' }), rules)
    expect(s.recent.length).toBeLessThanOrEqual(12)
    const fresh = initialInteraction('next-owner', 2)
    expect(reduceInteraction(fresh, { ...packet(0, 0, { count: 1, proximity: 0.8 }), session: 's' }, rules).mode).toBe('idle')
  })

  test('natural departure eases back over 400 ms; hard reset is immediate and clears the counts', () => {
    let s = enterNear()
    s = reduceInteraction(s, packet(2, 200, { count: 1, x: 1, proximity: 0.8 }), rules)
    s = reduceInteraction(s, packet(3, 300, { count: 0 }), rules)
    const mid = interactionView(s, 500, rules)
    expect(mid.settling).toBe(true)
    expect(mid.yawDeg).toBeGreaterThan(0)
    expect(mid.yawDeg).toBeLessThan(18)
    expect(interactionView(s, 700, rules)).toMatchObject({ yawDeg: 0, x: 0.5, settling: false })
    s = reduceInteraction(s, packet(4, 400, { count: 1, x: 1, proximity: 0.8 }), rules)
    s = reduceInteraction(s, packet(5, 401, { count: 0 }, { control: 'reset' }), rules)
    expect(interactionView(s, 401, rules)).toMatchObject({ mode: 'idle', yawDeg: 0, x: 0.5, proximity: 0, settling: false })
    expect([s.swaps, s.variantIndex, s.leave]).toEqual([0, 0, null])
  })

  test('with a single product a swipe is rejected and nothing counts as a swap', () => {
    let s = initialInteraction('s', 1)
    s = reduceInteraction(s, packet(0, 0, { count: 1, proximity: 0.8 }), rules)
    s = reduceInteraction(s, packet(1, 100, { count: 1, proximity: 0.8 }), rules)
    s = reduceInteraction(s, packet(2, 900, { count: 1, proximity: 0.8 }, { gesture: 'swipeRight' }), rules)
    expect([s.variantIndex, s.swaps, s.changed, s.recent.at(-1)!.reason]).toEqual([0, 0, false, 'only one product'])
  })

  test('a non-zero default variant is the authored state that leaving and reset return to', () => {
    let s = initialInteraction('s', 2, 1)
    s = reduceInteraction(s, packet(0, 0, { count: 1, proximity: 0.8 }), rules)
    s = reduceInteraction(s, packet(1, 100, { count: 1, proximity: 0.8 }), rules)
    s = reduceInteraction(s, packet(2, 900, { count: 1, proximity: 0.8 }, { gesture: 'swipeRight' }), rules)
    expect(s.variantIndex).toBe(0)
    s = reduceInteraction(s, packet(3, 1000, { count: 0 }), rules)
    expect(s.variantIndex).toBe(1)
  })
})
