// Studio input adapter for the viewer simulator (T13). It turns explicit mouse,
// wheel, drag, keyboard and button input into normalized packets for the pure
// behavior reducer (core/interaction.ts), keeps the interaction clock, and
// derives the evaluator's ViewerInput. Nothing here touches the saved source:
// the simulation lives in transient Studio state and never reaches an export.
import { NEUTRAL_VIEWER, type ViewerInput } from '../core/evaluate.ts'
import {
  DEFAULT_RULES,
  initialInteraction,
  interactionView,
  reduceInteraction,
  type Gesture,
  type InteractionRules,
  type InteractionState,
  type InteractionView,
  type ViewerState,
} from '../core/interaction.ts'
import { parseTrace, traceRowToPacket, type ViewerTrace } from '../core/interaction-trace.ts'
import { defaultVariantIndex, variantKeys } from '../core/variants.ts'
import type { ValidatedProject } from '../core/validate.ts'
import { store } from './store.ts'

/** Step sizes and the drag-swipe rule (initial tuning, PostM5/guides/INTERACTION.md). */
export const STEP = 0.05
export const SWIPE = { minTravel: 0.25, maxMs: 600, dominance: 2 } as const

export type ReplayRow = { seq: number; tMs: number; state: string; variant: string; yawDeg: number; changed: boolean; flare: boolean; swaps: number }
export type ReplayState = { name: string; trace: ViewerTrace; next: number; rows: ReplayRow[] }

export type SimulationState = {
  session: string
  /** performance.now() at session start; interaction time = now − t0. */
  t0: number
  /** Interaction time used for the current view (frozen to row times during replay). */
  tMs: number
  rules: InteractionRules
  keys: string[]
  /** Raw (pre-reducer) input the controls edit. */
  input: ViewerState
  state: InteractionState
  replay: ReplayState | null
}

let sessionCounter = 0
let seq = 0
let raf = 0

function rulesOf(project: ValidatedProject | null): InteractionRules {
  return project?.campaign.interaction?.rules ?? DEFAULT_RULES
}

/** Variant keys for a project; a plain project has one implicit variant. */
function keysOf(project: ValidatedProject | null): string[] {
  const keys = project ? variantKeys(project) : []
  return keys.length ? keys : ['authored']
}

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

function now(sim: SimulationState): number {
  // Strictly increasing session-relative milliseconds (the reducer rejects non-advancing time).
  return Math.max(sim.state.lastTMs === -Infinity ? 0 : sim.state.lastTMs + 0.001, performance.now() - sim.t0)
}

function publish(sim: SimulationState): void {
  const view = interactionView(sim.state, sim.tMs, sim.rules)
  store.set({ simulation: sim, viewer: viewerFromView(view) })
  if (!sim.replay && (view.flare || view.settling)) animate()
}

/** One rAF loop at most, only while a shimmer or a departure is easing. */
function animate(): void {
  if (raf) return
  const tick = () => {
    raf = 0
    const sim = store.get().simulation
    if (!sim || sim.replay) return
    const next = { ...sim, tMs: performance.now() - sim.t0 }
    const view = interactionView(next.state, next.tMs, next.rules)
    store.set({ simulation: next, viewer: viewerFromView(view) })
    if (view.flare || view.settling) raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
}

function begin(project: ValidatedProject | null, input: ViewerState): SimulationState {
  const keys = keysOf(project)
  const session = `sim-${++sessionCounter}`
  seq = 0
  return {
    session,
    t0: performance.now(),
    tMs: 0,
    rules: rulesOf(project),
    keys,
    input,
    state: initialInteraction(session, keys.length, project ? defaultVariantIndex(project) : 0),
    replay: null,
  }
}

function send(patch: Partial<ViewerState>, extra: { gesture?: Gesture; control?: 'reset' } = {}): void {
  const sim = store.get().simulation
  if (!sim || sim.replay) return
  const input: ViewerState = { ...sim.input, ...patch }
  input.present = input.count > 0
  const t = now(sim)
  const state = reduceInteraction(sim.state, { session: sim.session, seq: ++seq, tMs: t, state: input, ...extra }, sim.rules)
  publish({ ...sim, input: extra.control === 'reset' ? { ...input, count: 0, present: false, x: 0.5, y: 0.5, proximity: 0 } : input, state, tMs: t })
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, Math.round(v * 1000) / 1000))

export const simulator = {
  /** Start with one visitor, centred and not yet near (the mouse then moves them). */
  start() {
    const s = store.get()
    if (s.simulation) return
    const sim = begin(s.project, { present: true, count: 1, x: 0.5, y: 0.5, proximity: 0.3 })
    store.set({ simulation: sim })
    send({})
  },
  /** Turn the simulator off: the preview returns to the authored state immediately. */
  stop() {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    store.set({ simulation: null, viewer: NEUTRAL_VIEWER })
  },
  /** A new project or source: any running simulation ends neutral (a new owner starts neutral). */
  projectChanged() {
    if (store.get().simulation) simulator.stop()
  },
  move(x: number, y?: number) {
    send({ x: clamp01(x), ...(y !== undefined ? { y: clamp01(y) } : {}) })
  },
  nudge(dx: number, dy: number) {
    const sim = store.get().simulation
    if (sim) send({ x: clamp01(sim.input.x + dx), y: clamp01(sim.input.y + dy) })
  },
  approach(delta: number) {
    const sim = store.get().simulation
    if (sim) send({ proximity: clamp01(sim.input.proximity + delta) })
  },
  setProximity(p: number) {
    send({ proximity: clamp01(p) })
  },
  togglePresence() {
    const sim = store.get().simulation
    if (sim) send({ count: sim.input.count > 0 ? 0 : 1 })
  },
  setPresent(present: boolean) {
    send({ count: present ? 1 : 0 })
  },
  toggleGroup() {
    const sim = store.get().simulation
    if (sim) send({ count: sim.input.count >= 2 ? 1 : 2 })
  },
  gesture(g: Gesture) {
    send({}, { gesture: g })
  },
  /** Hard reset: clear history immediately; same scene frame, neutral appearance. */
  reset() {
    const sim = store.get().simulation
    if (!sim) return
    if (sim.replay) {
      const fresh = begin(store.get().project, { present: false, count: 0, x: 0.5, y: 0.5, proximity: 0 })
      store.set({ simulation: fresh, viewer: NEUTRAL_VIEWER })
      return
    }
    send({}, { control: 'reset' })
  },

  /** Load a recorded trace (data only). Returns an error message or null. The scene frame stays fixed. */
  loadTrace(raw: unknown, name: string): string | null {
    const parsed = parseTrace(raw)
    if (!parsed.ok) return `This trace is not valid: ${parsed.errors.join('; ')}`
    const s = store.get()
    const sim = begin(s.project, { present: false, count: 0, x: 0.5, y: 0.5, proximity: 0 })
    store.set({ simulation: { ...sim, replay: { name: name.slice(0, 80), trace: parsed.trace, next: 0, rows: [] } }, viewer: NEUTRAL_VIEWER })
    return null
  },
  /** Feed the next trace row at its explicit time; the view is evaluated at that time (no live clock). */
  replayStep(): boolean {
    const sim = store.get().simulation
    const replay = sim?.replay
    if (!sim || !replay || replay.next >= replay.trace.rows.length) return false
    const row = replay.trace.rows[replay.next]!
    const state = reduceInteraction(sim.state, traceRowToPacket(row, sim.session), sim.rules)
    const view = interactionView(state, row.tMs, sim.rules)
    const out: ReplayRow = { seq: row.seq, tMs: row.tMs, state: state.mode, variant: sim.keys[state.variantIndex] ?? '?', yawDeg: view.yawDeg, changed: state.changed, flare: view.flare, swaps: state.swaps }
    const input: ViewerState = { present: row.count > 0, count: row.count, x: row.x, y: row.y ?? 0.5, proximity: row.proximity }
    const next: SimulationState = { ...sim, state, tMs: row.tMs, input, replay: { ...replay, next: replay.next + 1, rows: [...replay.rows, out] } }
    store.set({ simulation: next, viewer: viewerFromView(view) })
    return true
  },
  replayAll() {
    while (simulator.replayStep()) {
      // explicit times: no waiting
    }
  },
  /** Leave replay and continue live from a neutral session. */
  endReplay() {
    const s = store.get()
    if (!s.simulation?.replay) return
    store.set({ simulation: begin(s.project, { present: true, count: 1, x: 0.5, y: 0.5, proximity: 0.3 }), viewer: NEUTRAL_VIEWER })
    send({})
  },
}

/** The variant key the preview should draw: the simulated selection, else the saved default. */
export function previewVariantKey(project: ValidatedProject | null, sim: SimulationState | null): string | undefined {
  const ia = project?.campaign.interaction
  if (!ia) return undefined
  if (sim) return ia.variants[sim.state.variantIndex]?.key ?? ia.defaultVariant
  return ia.defaultVariant
}

/**
 * Keyboard map for the focused simulator. Letters only, never modifiers,
 * transport keys (Space, arrows, Home) or text entry. Discrete commands ignore
 * autorepeat; movement keys may repeat.
 */
export function handleSimulatorKey(e: KeyboardEvent): boolean {
  if (!store.get().simulation || e.ctrlKey || e.metaKey || e.altKey) return false
  const t = e.target as HTMLElement | null
  if (t && (t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement)) return false
  const k = e.key.toLowerCase()
  const discrete: Record<string, () => void> = {
    p: () => simulator.togglePresence(),
    g: () => simulator.toggleGroup(),
    q: () => simulator.gesture('swipeLeft'),
    e: () => simulator.gesture('swipeRight'),
    h: () => simulator.gesture('raise'),
    r: () => simulator.reset(),
  }
  const continuous: Record<string, () => void> = {
    a: () => simulator.nudge(-STEP, 0),
    d: () => simulator.nudge(STEP, 0),
    w: () => simulator.nudge(0, -STEP),
    s: () => simulator.nudge(0, STEP),
    '+': () => simulator.approach(STEP),
    '=': () => simulator.approach(STEP),
    '-': () => simulator.approach(-STEP),
  }
  if (discrete[k]) {
    if (!e.repeat) discrete[k]()
    return true
  }
  if (continuous[k]) {
    continuous[k]()
    return true
  }
  return false
}

/** Classify a drag in fitted-screen coordinates (0–1) as a swipe, or nothing. */
export function classifySwipe(start: { x: number; y: number; t: number }, end: { x: number; y: number; t: number }): Gesture | null {
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (end.t - start.t > SWIPE.maxMs || Math.abs(dx) < SWIPE.minTravel || Math.abs(dx) < SWIPE.dominance * Math.abs(dy)) return null
  return dx > 0 ? 'swipeRight' : 'swipeLeft'
}
