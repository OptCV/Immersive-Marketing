// Live player state sequence (T17, D42). Pure and explicit:
//
//   idle ─start→ preflight ─ok→ live ─failure→ (fading →) fallback ─operator retry→ preflight
//                   └─failed────────────────────────────────→ fallback
//
// Nothing here retries on its own: after a failure the approved film plays
// until an operator asks for another attempt, so a broken GPU, model or driver
// can never cause a restart loop. A start that the service marks as blocked
// (too many unfinished attempts across restarts) goes straight to the film.
export type LivePhase = 'idle' | 'preflight' | 'live' | 'fading' | 'fallback'

export type FailureCause = 'preflight' | 'gpu' | 'model' | 'render' | 'performance' | 'blocked'

export type LiveMachine = {
  phase: LivePhase
  /** Why the film is showing (null while live). Operator-facing only. */
  reason: string | null
  cause: FailureCause | null
  /** Preflight attempts in this page session (the first start included). */
  attempts: number
}

export type LiveEvent =
  | { type: 'start'; blocked?: string }
  | { type: 'preflight-ok' }
  | { type: 'preflight-failed'; reason: string }
  | { type: 'failure'; cause: Exclude<FailureCause, 'preflight' | 'blocked'>; reason: string; fade: boolean }
  | { type: 'fade-done' }
  | { type: 'retry' }

export const INITIAL_LIVE: LiveMachine = Object.freeze({ phase: 'idle', reason: null, cause: null, attempts: 0 })

export function liveTransition(m: LiveMachine, e: LiveEvent): LiveMachine {
  switch (e.type) {
    case 'start':
      if (m.phase !== 'idle') return m
      return e.blocked ? { ...m, phase: 'fallback', reason: e.blocked, cause: 'blocked' } : { ...m, phase: 'preflight', attempts: m.attempts + 1 }
    case 'preflight-ok':
      return m.phase === 'preflight' ? { ...m, phase: 'live', reason: null, cause: null } : m
    case 'preflight-failed':
      return m.phase === 'preflight' ? { ...m, phase: 'fallback', reason: e.reason, cause: 'preflight' } : m
    case 'failure':
      if (m.phase !== 'live') return m
      return { ...m, phase: e.fade ? 'fading' : 'fallback', reason: e.reason, cause: e.cause }
    case 'fade-done':
      return m.phase === 'fading' ? { ...m, phase: 'fallback' } : m
    case 'retry':
      return m.phase === 'fallback' ? { ...m, phase: 'preflight', attempts: m.attempts + 1 } : m
  }
}

/** Sustained-overload detector: p95 of the recent render times against the budget, with one degrade step before failing. */
export type PerfVerdict = 'ok' | 'degrade' | 'fallback'

export class RenderBudget {
  private samples: number[] = []
  private overFor = 0
  /** 1 = full internal resolution; lowered once before falling back. */
  scale = 1

  constructor(
    private budgetMs: number,
    private window = 90,
    /** Consecutive over-budget checks (one per second) before acting. */
    private patience = 3,
    private minScale = 0.5,
  ) {}

  add(ms: number): void {
    this.samples.push(ms)
    if (this.samples.length > this.window) this.samples.shift()
  }

  p95(): number {
    if (!this.samples.length) return 0
    const sorted = [...this.samples].sort((a, b) => a - b)
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]!
  }

  /** Call about once a second. */
  check(): PerfVerdict {
    if (this.samples.length < Math.min(this.window, 20)) return 'ok'
    if (this.p95() <= this.budgetMs) {
      this.overFor = 0
      return 'ok'
    }
    if (++this.overFor < this.patience) return 'ok'
    this.overFor = 0
    this.samples = []
    if (this.scale > this.minScale) {
      this.scale = Math.max(this.minScale, this.scale * 0.7)
      return 'degrade'
    }
    return 'fallback'
  }
}
