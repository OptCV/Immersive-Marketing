// Live edition runtime for the player page (T17). It interprets a verified
// live edition with the Studio's own pure evaluator, the shared Canvas
// renderer, the same lazily loaded Three.js subject pass and the same behavior
// reducer. The authored frame advances from a monotonic start; input carries
// its own timestamps. Light goes to the local service as a versioned command
// computed from the same evaluated viewer state that is drawn (T18).
//
// Failures never retry here: the page decides (live-state.ts). Nothing in the
// package is executed; documents are validated data.
import { evaluateScene, type ImageRef } from '../core/evaluate.ts'
import { DEFAULT_RULES, initialInteraction, interactionView, reduceInteraction, type Gesture, type InteractionRules, type InteractionState, type InteractionView } from '../core/interaction.ts'
import { parseTrace, type ViewerTrace } from '../core/interaction-trace.ts'
import { checkLiveRuntime, liveAccentSchema, liveBehaviorsSchema, type LiveAccent, type LiveManifest } from '../core/live.ts'
import { isModelAsset } from '../core/schema.ts'
import type { ValidatedProject } from '../core/validate.ts'
import { defaultVariantIndex, variantProject } from '../core/variants.ts'
import { isInputStale, replayRow, viewerFromView, type ReplayRow } from '../core/viewer.ts'
import { accentMix, applyAccent } from '../lighting/accent.ts'
import { ensureFonts } from '../render/fonts.ts'
import { SceneRenderer, type ModelSource } from '../render/renderer.ts'
import type { ThreeModelSource } from '../render3d/three-models.ts'
import { RenderBudget } from './live-state.ts'

export type LiveCommand = {
  type: 'live'
  v: 1
  packageId: string
  epoch: number
  seq: number
  frame: number
  variant: string
  accent: { x: number; mix: number }
  level: number
  state: 'playing' | 'paused' | 'stalled'
}

export type LiveDeps = {
  packageId: string
  manifest: LiveManifest
  canvas: HTMLCanvasElement
  /** Fetch a runtime member by its package path (e.g. runtime/scene.json). */
  fetchRuntime(rel: string): Promise<Response>
  sendLight(cmd: LiveCommand): void
  /** Sustained failure while live; the page switches to the film. */
  onFailure(cause: 'gpu' | 'model' | 'render' | 'performance', reason: string): void
  /** Readouts changed (cheap; called at most a few times a second). */
  onUpdate(): void
  /** Why the approved film could not take over, or null when it is ready. */
  fallbackProblem(): string | null
  webglDisabled?: string
  /** Lower (never raise) the package's preflight time budget, for tests. */
  warmupMs?: number
}

export type PreflightCheck = { name: string; ok: boolean; detail: string }
export type PreflightResult = { ok: true; ms: number; checks: PreflightCheck[] } | { ok: false; reason: string; checks: PreflightCheck[] }

export type LiveStats = {
  renders: number
  p50: number
  p95: number
  maxMs: number
  missed: number
  frames: number
  scale: number
  degraded: number
  backend: string
  warmupMs: number
  intervalP95: number
}

type Replay = { name: string; trace: ViewerTrace; next: number; rows: ReplayRow[]; frame: number; tMs: number }
type Playback = { trace: ViewerTrace; next: number; startedAt: number }

const LIGHT_HEARTBEAT_MS = 500
const HEALTHY_AFTER_MS = 20_000

function timeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(message)), ms))])
}

const percentile = (xs: number[], q: number) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(s.length * q))]!
}

export class LivePlayer {
  project: ValidatedProject | null = null
  keys: string[] = []
  rules: InteractionRules = DEFAULT_RULES
  staleMs = 1500
  accent: LiveAccent | null = null
  input: InteractionState
  replay: Replay | null = null
  playback: Playback | null = null
  events: string[] = []
  stats: LiveStats = { renders: 0, p50: 0, p95: 0, maxMs: 0, missed: 0, frames: 0, scale: 1, degraded: 0, backend: '2d', warmupMs: 0, intervalP95: 0 }
  /** Whole-run histograms (0.1 ms buckets up to 100 ms, last bucket = overflow) for the performance sample. */
  readonly renderHist = new Uint32Array(1001)
  readonly intervalHist = new Uint32Array(1001)
  /** Operator test: extra busy time per render (simulated inadequate device). */
  slowMs = 0

  private images = new Map<string, ImageBitmap>()
  private models: ThreeModelSource | null = null
  private renderer: SceneRenderer | null = null
  private tracks = new Map<string, Uint8Array>()
  private ctx: CanvasRenderingContext2D | null = null
  private session = ''
  private sessionCount = 0
  private seq = 0
  private inputT0 = 0
  private t0 = 0
  private raf = 0
  private running = false
  private epoch = 0
  private lightSeq = 0
  private lastSig = ''
  private lastLight = ''
  private lastLightAt = 0
  private lastFrame = -1
  private lastTick = 0
  private intervals: number[] = []
  private renderTimes: number[] = []
  private budget: RenderBudget
  private lastCheck = 0
  private failures = 0
  private missingFor = 0
  private fade: { start: number; ms: number; done: () => void } | null = null
  private fadeLevel = 1
  private startedAt = 0
  private failed = false
  /** Variant and accent most recently drawn (what the strip should show). */
  current: { frame: number; variant: string; view: InteractionView; x: number; mix: number } | null = null

  constructor(private deps: LiveDeps) {
    this.budget = new RenderBudget(deps.manifest.budgets.renderMsP95)
    this.input = initialInteraction('live-0')
  }

  get defaultVariant(): string {
    return this.deps.manifest.defaultVariant
  }

  // ------------------------------------------------------------------ preflight

  async preflight(): Promise<PreflightResult> {
    const checks: PreflightCheck[] = []
    const budget = Math.min(this.deps.manifest.budgets.warmupMs, this.deps.warmupMs ?? Infinity)
    const t0 = performance.now()
    try {
      await timeout(this.runPreflight(checks), budget, `preflight did not finish within ${budget} ms (slow or stuck asset load)`)
      const ms = performance.now() - t0
      this.stats.warmupMs = Math.round(ms)
      return { ok: true, ms, checks }
    } catch (error) {
      return { ok: false, reason: (error as Error).message, checks }
    }
  }

  private async json(rel: string): Promise<unknown> {
    const res = await this.deps.fetchRuntime(rel)
    if (!res.ok) throw new Error(`${rel} → HTTP ${res.status}`)
    return res.json()
  }

  private async runPreflight(checks: PreflightCheck[]): Promise<void> {
    const m = this.deps.manifest
    const pass = (name: string, detail: string) => checks.push({ name, ok: true, detail })
    const fail = (name: string, detail: string): never => {
      checks.push({ name, ok: false, detail })
      throw new Error(`${name}: ${detail}`)
    }
    // 1. runtime documents, through the same validator as the Studio
    const [scene, behaviors, accent] = await Promise.all([this.json(m.runtime.scene), this.json(m.runtime.behaviors), this.json(m.runtime.accent)])
    const runtime = checkLiveRuntime(m, scene, behaviors, accent)
    if (!runtime.ok) fail('scene', runtime.errors[0] ?? 'invalid')
    const project = (runtime as { project: ValidatedProject }).project
    this.project = project
    this.keys = m.variants.map((v) => v.key)
    this.rules = project.campaign.interaction?.rules ?? DEFAULT_RULES
    this.staleMs = liveBehaviorsSchema.parse(behaviors).input.staleMs
    this.accent = liveAccentSchema.parse(accent)
    for (const k of this.keys) if (project.campaign.interaction && !variantProject(project, k)) fail('variants', `variant ${k} does not validate`)
    pass('scene', `${project.elements.length} elements · variants ${this.keys.join(', ')}`)
    // 2. fonts (bundled with the player)
    if (!(await ensureFonts(5000))) fail('fonts', 'the bundled typefaces did not load')
    pass('fonts', 'bundled typefaces ready')
    // 3. raster artwork
    for (const a of Object.values(project.assets)) {
      if (!('path' in a) || isModelAsset(a)) continue
      const res = await this.deps.fetchRuntime(`runtime/${a.path}`)
      if (!res.ok) fail('artwork', `${a.path} → HTTP ${res.status}`)
      this.images.set(a.path, await createImageBitmap(await res.blob()))
    }
    pass('artwork', `${this.images.size} images decoded`)
    // 4. 3D capability and models
    const models = Object.values(project.assets).filter(isModelAsset)
    if (models.length) {
      if (this.deps.webglDisabled) fail('webgl', this.deps.webglDisabled)
      const { ThreeModelSource } = await import('../render3d/three-models.ts')
      const source = new ThreeModelSource(
        async (path) => {
          const res = await this.deps.fetchRuntime(`runtime/${path}`)
          if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`)
          return res.arrayBuffer()
        },
        () => undefined,
      )
      if (source.unavailableReason) fail('webgl', source.unavailableReason)
      if (source.maxTextureSize < m.budgets.minTextureSize) fail('webgl', `MAX_TEXTURE_SIZE ${source.maxTextureSize} is below the required ${m.budgets.minTextureSize}`)
      this.models = source
      this.stats.backend = source.stats.backend
      pass('webgl', `WebGL 2 · ${source.stats.backend} · max texture ${source.maxTextureSize}`)
      const loaded = await source.preload(models.map((a) => a.path))
      const broken = loaded.filter((l) => l.error)
      if (broken.length) fail('models', broken.map((b) => `${b.path} (${b.error})`).join(', '))
      pass('models', `${models.length} model(s) loaded`)
    }
    // 5. light: per-variant base tracks (for the operator wall; the service holds its own verified copy)
    const stride = m.lighting.zonesPerFrame * 3
    for (const [k, rel] of Object.entries(m.lighting.tracks)) {
      const res = await this.deps.fetchRuntime(rel)
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (!res.ok || bytes.length !== m.lighting.frames * stride) fail('light', `${rel} is unavailable or has the wrong length`)
      this.tracks.set(k, bytes)
    }
    pass('light', `${this.tracks.size} base track(s)`)
    // 6. fallback readiness: the approved film must be able to take over
    const problem = this.deps.fallbackProblem()
    if (problem) fail('fallback', problem)
    pass('fallback', 'approved film ready')
    // 7. warm-up: shader compilation and real frames for every variant at the display resolution
    this.renderer = new SceneRenderer({ get: (ref: ImageRef) => this.images.get(ref.path) }, (this.models ?? undefined) as ModelSource | undefined)
    this.resize()
    const ctx = this.context()
    const mid = Math.floor(m.timebase.frameCount / 3)
    let worst = 0
    for (const k of this.keys) {
      const vp = variantProject(project, project.campaign.interaction ? k : undefined) ?? project
      for (const pass2 of [0, 1]) {
        for (const f of [0, mid]) {
          const t = performance.now()
          const report = this.renderer.render(ctx, evaluateScene(vp, f), this.deps.canvas.width)
          const ms = performance.now() - t
          if (report.modelFallbacks.length) fail('warm-up', report.modelFallbacks.map((x) => x.reason).join(', '))
          if (report.missingImages.length || report.missingModels.length) fail('warm-up', `not ready: ${[...report.missingImages, ...report.missingModels].join(', ')}`)
          if (pass2 === 1) worst = Math.max(worst, ms)
        }
      }
    }
    // A warm frame far beyond the budget means the device cannot hold the live scene.
    if (worst + this.slowMs > m.budgets.renderMsP95 * 4) fail('warm-up', `inadequate device: a warm frame took ${Math.round(worst + this.slowMs)} ms (budget ${m.budgets.renderMsP95} ms)`)
    pass('warm-up', `worst warm frame ${worst.toFixed(1)} ms at ${this.deps.canvas.width}×${this.deps.canvas.height}`)
  }

  private context(): CanvasRenderingContext2D {
    this.ctx ??= this.deps.canvas.getContext('2d', { alpha: false })
    if (!this.ctx) throw new Error('Canvas 2D is not available')
    return this.ctx
  }

  /** Internal resolution: the displayed size × device pixels, at most the campaign size, × the degrade scale. */
  resize(): void {
    const m = this.deps.manifest
    const c = this.deps.canvas
    const rect = c.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    const shown = rect.width > 0 ? Math.min(rect.width * dpr, (rect.height * dpr * m.canvas.width) / m.canvas.height) : m.canvas.width
    const w = Math.max(64, Math.round(Math.min(m.canvas.width, shown) * this.budget.scale))
    const h = Math.round((w * m.canvas.height) / m.canvas.width)
    if (c.width !== w || c.height !== h) {
      c.width = w
      c.height = h
      this.ctx = null
      this.lastSig = ''
    }
    this.stats.scale = Math.round(this.budget.scale * 100) / 100
  }

  // ------------------------------------------------------------------ clock and loop

  private frameAt(now: number): number {
    const tb = this.deps.manifest.timebase
    // rAF timestamps can precede the start instant by a fraction of a frame: never before the start.
    const f = Math.floor((Math.max(0, now - this.t0) * tb.fps) / 1000)
    return tb.loop ? ((f % tb.frameCount) + tb.frameCount) % tb.frameCount : Math.min(tb.frameCount - 1, Math.max(0, f))
  }

  /** Start (or resume) at `fromFrame` with a new light epoch. */
  start(epoch: number, fromFrame = 0): void {
    this.epoch = epoch
    this.lightSeq = 0
    this.lastSig = ''
    this.lastLight = ''
    this.failed = false
    this.t0 = performance.now() - (fromFrame * 1000) / this.deps.manifest.timebase.fps
    this.startedAt = performance.now()
    if (!this.session) this.newSession()
    this.running = true
    const tick = (now: number) => {
      if (!this.running) return
      this.tick(now)
      this.raf = requestAnimationFrame(tick)
    }
    this.raf = requestAnimationFrame(tick)
  }

  /** Stop drawing and sending; returns the authored frame to continue the film from. */
  stop(): number {
    this.running = false
    cancelAnimationFrame(this.raf)
    return this.current?.frame ?? this.frameAt(performance.now())
  }

  get healthy(): boolean {
    return this.running && !this.failed && performance.now() - this.startedAt > HEALTHY_AFTER_MS
  }

  dispose(): void {
    this.stop()
    this.models?.dispose()
    this.models = null
    for (const b of this.images.values()) b.close()
    this.images.clear()
  }

  currentFrame(): number {
    return this.current?.frame ?? 0
  }

  currentVariant(): string {
    return this.current?.variant ?? this.defaultVariant
  }

  /** Fade the picture and the accent to a dim neutral before the film takes over (a variant change). */
  fadeOut(ms = 400): Promise<void> {
    return new Promise((resolve) => {
      this.fade = { start: performance.now(), ms, done: resolve }
    })
  }

  private tick(now: number): void {
    const project = this.project
    const renderer = this.renderer
    if (!project || !renderer) return
    // A lost GPU context is a failure even when nothing needs redrawing (a frozen operator step).
    const lost = !!this.models?.stats.contextLost
    if (lost) this.fail('gpu', 'the WebGL context was lost')
    if (this.lastTick) {
      this.intervals.push(now - this.lastTick)
      this.intervalHist[Math.min(1000, Math.round((now - this.lastTick) * 10))]!++
      if (this.intervals.length > 600) this.intervals.shift()
    }
    this.lastTick = now
    // Input time and the frame: frozen during a stepped replay, live otherwise.
    const frame = this.replay ? this.replay.frame : this.frameAt(now)
    let tMs = this.replay ? this.replay.tMs : now - this.inputT0
    if (!this.replay) {
      this.pumpPlayback(tMs)
      if (isInputStale(this.input, tMs, this.staleMs)) {
        // Sensor loss: a neutral departure, then the authored behavior.
        this.feed({ present: false, count: 0, x: this.input.viewer.x, y: this.input.viewer.y, proximity: 0 }, undefined, tMs)
        this.log(`input expired after ${this.staleMs} ms without data → neutral`)
      }
      tMs = Math.max(tMs, this.input.lastTMs === -Infinity ? 0 : this.input.lastTMs)
    }
    const view = interactionView(this.input, tMs, this.rules)
    const ia = project.campaign.interaction
    const key = ia ? (this.keys[view.variantIndex] ?? this.defaultVariant) : this.defaultVariant
    const vp = (ia ? variantProject(project, key) : project) ?? project
    const viewer = viewerFromView(view)
    // Fade (fallback with a different variant): picture and accent go to a dim neutral together.
    let k = 0
    if (this.fade) {
      k = Math.min(1, (now - this.fade.start) / this.fade.ms)
      if (k >= 1) {
        const done = this.fade.done
        this.fade = null
        this.fadeLevel = 0.3
        done()
      }
    }
    if (this.lastFrame >= 0 && frame !== this.lastFrame && !this.replay) {
      const tb = this.deps.manifest.timebase
      const step = (frame - this.lastFrame + tb.frameCount) % tb.frameCount
      if (step > 1) this.stats.missed += step - 1
    }
    const sig = `${frame}|${key}|${JSON.stringify(viewer)}|${this.deps.canvas.width}|${k.toFixed(2)}|${this.fadeLevel}`
    if (sig !== this.lastSig) {
      this.lastSig = sig
      // Without a GPU the last good picture stays and only darkens with the fade.
      if (lost) this.overlay(k)
      else this.draw(vp, frame, viewer, k)
      if (frame !== this.lastFrame) this.stats.frames++
    }
    this.lastFrame = frame
    const x = Math.min(1, Math.max(0, viewer.x))
    const mix = this.fade || this.fadeLevel < 1 ? 0 : accentMix(viewer, this.rules.peakLedMix)
    this.current = { frame, variant: key, view, x, mix }
    this.sendLight(frame, key, x, mix, this.fade ? 1 - 0.7 * k : this.fadeLevel, now)
    if (now - this.lastCheck > 1000) {
      this.lastCheck = now
      this.checkBudget()
      this.deps.onUpdate()
    }
  }

  private overlay(k: number): void {
    const ctx = this.context()
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = `rgba(0,0,0,${Math.min(1, k * 0.35)})`
    ctx.fillRect(0, 0, this.deps.canvas.width, this.deps.canvas.height)
    ctx.restore()
  }

  private draw(vp: ValidatedProject, frame: number, viewer: ReturnType<typeof viewerFromView>, fade: number): void {
    const ctx = this.context()
    const t = performance.now()
    let report
    try {
      report = this.renderer!.render(ctx, evaluateScene(vp, frame, viewer), this.deps.canvas.width)
      if (fade > 0 || this.fadeLevel < 1) {
        ctx.save()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.fillStyle = `rgba(0,0,0,${Math.max(fade, 1 - this.fadeLevel)})`
        ctx.fillRect(0, 0, this.deps.canvas.width, this.deps.canvas.height)
        ctx.restore()
      }
      this.failures = 0
    } catch (error) {
      if (++this.failures >= 3) this.fail('render', `rendering failed three times in a row (${(error as Error).message})`)
      return
    }
    if (this.slowMs > 0) {
      const until = performance.now() + this.slowMs
      while (performance.now() < until) {
        // simulated slow device (operator test)
      }
    }
    const ms = performance.now() - t
    this.budget.add(ms)
    this.renderHist[Math.min(1000, Math.round(ms * 10))]!++
    this.renderTimes.push(ms)
    if (this.renderTimes.length > 600) this.renderTimes.shift()
    this.stats.renders++
    this.stats.maxMs = Math.max(this.stats.maxMs, ms)
    if (report.modelFallbacks.length) {
      const lost = this.models?.stats.contextLost
      this.fail(lost ? 'gpu' : 'model', lost ? 'the WebGL context was lost' : `3D rendering failed: ${report.modelFallbacks.map((f) => f.reason).join(', ')}`)
      return
    }
    if (report.missingImages.length || report.missingModels.length) {
      if (++this.missingFor > 30) this.fail('render', `artwork stayed unavailable: ${[...report.missingImages, ...report.missingModels].join(', ')}`)
    } else this.missingFor = 0
  }

  private checkBudget(): void {
    this.stats.p50 = Math.round(percentile(this.renderTimes, 0.5) * 10) / 10
    this.stats.p95 = Math.round(percentile(this.renderTimes, 0.95) * 10) / 10
    this.stats.intervalP95 = Math.round(percentile(this.intervals, 0.95) * 10) / 10
    if (this.replay) return // a frozen operator step renders rarely; nothing to judge
    const verdict = this.budget.check()
    if (verdict === 'degrade') {
      this.stats.degraded++
      this.log(`render p95 over ${this.deps.manifest.budgets.renderMsP95} ms: internal resolution lowered to ${Math.round(this.budget.scale * 100)} %`)
      this.resize()
    } else if (verdict === 'fallback') this.fail('performance', `rendering stayed above the ${this.deps.manifest.budgets.renderMsP95} ms budget at reduced resolution (p95 ${this.stats.p95} ms)`)
  }

  private fail(cause: 'gpu' | 'model' | 'render' | 'performance', reason: string): void {
    if (this.failed) return
    this.failed = true
    this.log(`failure: ${reason}`)
    this.deps.onFailure(cause, reason)
  }

  /** Logical light the strip should show now (canonical slots, before the device mapping): for the operator wall. */
  logicalLight(): Uint8Array | null {
    const cur = this.current
    const base = cur && this.tracks.get(cur.variant)
    if (!cur || !base || !this.accent) return null
    const m = this.deps.manifest
    const stride = m.lighting.zonesPerFrame * 3
    const out = base.slice(cur.frame * stride, (cur.frame + 1) * stride)
    return applyAccent(out, m.lighting.edges, cur.x, Math.min(cur.mix, this.accent.maxMix), this.accent.colors[cur.variant] ?? '#FFFFFF', this.accent.falloff)
  }

  private sendLight(frame: number, variant: string, x: number, mix: number, level: number, now: number): void {
    const sig = `${frame}|${variant}|${x.toFixed(3)}|${mix.toFixed(3)}|${level.toFixed(2)}`
    if (sig === this.lastLight && now - this.lastLightAt < LIGHT_HEARTBEAT_MS) return
    this.lastLight = sig
    this.lastLightAt = now
    this.deps.sendLight({ type: 'live', v: 1, packageId: this.deps.packageId, epoch: this.epoch, seq: ++this.lightSeq, frame, variant, accent: { x, mix }, level, state: 'playing' })
  }

  // ------------------------------------------------------------------ input (operator test mode; a camera provider comes in M8)

  private newSession(): void {
    this.session = `live-${++this.sessionCount}`
    this.seq = 0
    this.inputT0 = performance.now()
    const p = this.project
    this.input = initialInteraction(this.session, Math.max(1, this.keys.length), p ? defaultVariantIndex(p) : 0)
  }

  private feed(state: { present: boolean; count: number; x: number; y: number; proximity: number }, gesture: Gesture | undefined, tMs: number): void {
    const t = Math.max(tMs, this.input.lastTMs === -Infinity ? 0 : this.input.lastTMs + 0.001)
    this.input = reduceInteraction(this.input, { session: this.session, seq: ++this.seq, tMs: t, state, ...(gesture ? { gesture } : {}) }, this.rules)
  }

  private log(text: string): void {
    this.events = [...this.events, text].slice(-12)
  }

  /** Autonomous ad: no input source, neutral session (also the operator's "Reset input"). */
  resetInput(): void {
    this.replay = null
    this.playback = null
    this.newSession()
    this.lastSig = ''
    this.log('input reset: autonomous')
  }

  /** Load a recorded trace (data). Stepped replay freezes the authored frame at the trace's frame, like the Studio. */
  loadTrace(raw: unknown, name: string): string | null {
    const parsed = parseTrace(raw)
    if (!parsed.ok) return `This trace is not valid: ${parsed.errors.join('; ')}`
    this.playback = null
    this.newSession()
    this.replay = { name: name.slice(0, 80), trace: parsed.trace, next: 0, rows: [], frame: Math.min(parsed.trace.frame, this.deps.manifest.timebase.frameCount - 1), tMs: 0 }
    this.lastSig = ''
    this.log(`trace ${name.slice(0, 40)} loaded (${parsed.trace.rows.length} rows, frame ${parsed.trace.frame})`)
    return null
  }

  replayStep(): boolean {
    const r = this.replay
    if (!r || r.next >= r.trace.rows.length) return false
    const row = r.trace.rows[r.next]!
    const out = replayRow(this.input, row, this.session, this.rules, this.keys.length ? this.keys : ['authored'])
    this.input = out.state
    this.replay = { ...r, next: r.next + 1, rows: [...r.rows, out.record], tMs: row.tMs }
    return true
  }

  replayAll(): void {
    while (this.replayStep()) {
      // explicit times: no waiting
    }
  }

  /** Leave the stepped replay; the authored clock continues from the frozen frame. */
  endReplay(): void {
    if (!this.replay) return
    const frame = this.replay.frame
    this.replay = null
    this.t0 = performance.now() - (frame * 1000) / this.deps.manifest.timebase.fps
    this.resetInput()
  }

  /** Feed the trace in real time against the running timeline (stale input expires after the last row). */
  playTrace(raw: unknown): string | null {
    const parsed = parseTrace(raw)
    if (!parsed.ok) return `This trace is not valid: ${parsed.errors.join('; ')}`
    this.replay = null
    this.newSession()
    this.playback = { trace: parsed.trace, next: 0, startedAt: 0 }
    this.log(`playing trace in real time (${parsed.trace.rows.length} rows)`)
    return null
  }

  private pumpPlayback(tMs: number): void {
    const p = this.playback
    if (!p) return
    while (p.next < p.trace.rows.length && p.trace.rows[p.next]!.tMs <= tMs) {
      const row = p.trace.rows[p.next++]!
      if (row.event === 'reset') {
        this.input = reduceInteraction(this.input, { session: this.session, seq: ++this.seq, tMs: Math.max(row.tMs, this.input.lastTMs + 0.001), state: { present: false, count: 0, x: 0.5, y: 0.5, proximity: 0 }, control: 'reset' }, this.rules)
        continue
      }
      const gesture = row.event === 'none' ? undefined : (row.event as Gesture)
      this.feed({ present: row.count > 0, count: row.count, x: row.x, y: row.y ?? 0.5, proximity: row.proximity }, gesture, row.tMs)
    }
    if (p.next >= p.trace.rows.length) this.playback = null
  }

  // ------------------------------------------------------------------ test hooks (operator review page only)

  /** Render the current scene at an exact pixel size into a fresh canvas and hash it (FNV-1a), for Studio comparison. */
  probe(width: number, height: number): string {
    const d = this.probePixels(width, height)
    if (!d) return ''
    let h = 0x811c9dc5
    for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i]!, 0x01000193) >>> 0
    return h.toString(16)
  }

  probePixels(width: number, height: number): Uint8ClampedArray | null {
    const cur = this.current
    const project = this.project
    if (!cur || !project || !this.renderer) return null
    const vp = (project.campaign.interaction ? variantProject(project, cur.variant) : project) ?? project
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    const ctx = c.getContext('2d', { alpha: false })! // opaque, like the Studio and the live canvas (same text antialiasing)
    this.renderer.render(ctx, evaluateScene(vp, cur.frame, viewerFromView(cur.view)), width)
    return ctx.getImageData(0, 0, width, height).data
  }

  /** Whole-run summary: percentiles from the histograms, missed authored frames, resolution. */
  perfSummary() {
    const pct = (h: Uint32Array, q: number) => {
      const n = h.reduce((a, b) => a + b, 0)
      let acc = 0
      for (let i = 0; i < h.length; i++) {
        acc += h[i]!
        if (acc >= n * q) return i / 10
      }
      return h.length / 10
    }
    const renders = this.renderHist.reduce((a, b) => a + b, 0)
    return {
      renders,
      renderP50: pct(this.renderHist, 0.5),
      renderP95: pct(this.renderHist, 0.95),
      renderP99: pct(this.renderHist, 0.99),
      renderMax: Math.round(this.stats.maxMs * 10) / 10,
      overBudget: this.renderHist.slice(Math.round(this.deps.manifest.budgets.renderMsP95 * 10)).reduce((a, b) => a + b, 0),
      tickP50: pct(this.intervalHist, 0.5),
      tickP95: pct(this.intervalHist, 0.95),
      authoredFrames: this.stats.frames,
      missedFrames: this.stats.missed,
      width: this.deps.canvas.width,
      height: this.deps.canvas.height,
      scale: this.stats.scale,
      degraded: this.stats.degraded,
      warmupMs: this.stats.warmupMs,
      backend: this.stats.backend,
    }
  }

  loseContext(): boolean {
    return this.models?.loseContextForTest() ?? false
  }
}
