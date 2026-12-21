// Shared glue between the behavior reducer and the scene evaluator, used by the
// Studio simulator and the live player alike (T17): the evaluator's viewer
// input for an interaction view, one replayed trace row, and input expiry.
// Pure: explicit times, no clocks.
import { NEUTRAL_VIEWER, type ViewerInput } from './evaluate.ts'
import { interactionView, reduceInteraction, type InteractionRules, type InteractionState, type InteractionView } from './interaction.ts'
import { traceRowToPacket, type TraceRow } from './interaction-trace.ts'

export function viewerFromView(view: InteractionView): ViewerInput {
  if (view.mode === 'idle' && !view.settling) return NEUTRAL_VIEWER
  return {
    present: true,
    x: view.x,
    y: view.y,
    proximity: view.proximity,
    yawDeg: view.yawDeg,
    near: view.mode === 'near',
    single: view.single,
    flare: view.flareAmount,
    flarePhase: view.flarePhase,
  }
}

/** One logical record per replayed row (the reference trace contract). */
export type ReplayRow = { seq: number; tMs: number; state: string; variant: string; yawDeg: number; changed: boolean; flare: boolean; swaps: number }

/** Feed one trace row at its explicit time and describe the result. */
export function replayRow(state: InteractionState, row: TraceRow, session: string, rules: InteractionRules, keys: readonly string[]): { state: InteractionState; view: InteractionView; record: ReplayRow } {
  const next = reduceInteraction(state, traceRowToPacket(row, session), rules)
  const view = interactionView(next, row.tMs, rules)
  return {
    state: next,
    view,
    record: { seq: row.seq, tMs: row.tMs, state: next.mode, variant: keys[next.variantIndex] ?? '?', yawDeg: view.yawDeg, changed: next.changed, flare: view.flare, swaps: next.swaps },
  }
}

/**
 * Sensor loss (D42): when the input source has sent nothing for `staleMs` while
 * someone was present, the next packet is a neutral departure, so the scene
 * eases back to the authored behavior instead of freezing on stale input.
 */
export function isInputStale(state: InteractionState, nowMs: number, staleMs: number): boolean {
  return state.viewer.present && state.lastTMs !== -Infinity && nowMs - state.lastTMs >= staleMs
}
