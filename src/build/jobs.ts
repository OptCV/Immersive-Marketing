// In-process job manager for the local service: one heavy media job at a time
// (bounded concurrency), progress, cancellation and readable failures. Job
// records live in memory; published packages are on disk and survive restarts.
import { randomBytes } from 'node:crypto'
import { ToolMissingError } from '../server/tools.ts'
import { CancelledError, MediaError } from './ffmpeg.ts'

export type JobStatus = 'running' | 'succeeded' | 'failed' | 'cancelled'

export type JobState = {
  id: string
  kind: 'build' | 'import'
  label: string
  projectId?: string
  status: JobStatus
  phase: string
  fraction: number
  message: string
  startedAt: string
  finishedAt?: string
  error?: { message: string; detail?: string }
  result?: Record<string, unknown>
}

export type JobContext = { signal: AbortSignal; progress: (phase: string, fraction: number, message: string) => void }

export class JobBusyError extends Error {
  constructor(readonly running: JobState) {
    super(`Another job is running: ${running.label}. Wait for it or cancel it.`)
  }
}

export class JobManager {
  private jobs = new Map<string, JobState>()
  private controllers = new Map<string, AbortController>()
  private active: string | null = null

  start(kind: JobState['kind'], label: string, projectId: string | undefined, fn: (ctx: JobContext) => Promise<Record<string, unknown>>): JobState {
    if (this.active) throw new JobBusyError(this.jobs.get(this.active)!)
    const id = `job-${randomBytes(6).toString('hex')}`
    const job: JobState = { id, kind, label, ...(projectId ? { projectId } : {}), status: 'running', phase: 'queued', fraction: 0, message: 'Starting', startedAt: new Date().toISOString() }
    const controller = new AbortController()
    this.jobs.set(id, job)
    this.controllers.set(id, controller)
    this.active = id
    const ctx: JobContext = {
      signal: controller.signal,
      progress: (phase, fraction, message) => Object.assign(job, { phase, fraction, message }),
    }
    void fn(ctx)
      .then((result) => Object.assign(job, { status: 'succeeded', fraction: 1, message: 'Done', result }))
      .catch((error: unknown) => {
        if (error instanceof CancelledError || controller.signal.aborted) Object.assign(job, { status: 'cancelled', message: 'Cancelled. Nothing was published; earlier output is untouched.' })
        else {
          const detail = error instanceof MediaError ? error.detail : error instanceof ToolMissingError ? '' : String((error as Error).stack ?? error)
          Object.assign(job, { status: 'failed', message: (error as Error).message, error: { message: (error as Error).message, ...(detail ? { detail: detail.split('\n').slice(-12).join('\n') } : {}) } })
        }
      })
      .finally(() => {
        job.finishedAt = new Date().toISOString()
        this.controllers.delete(id)
        if (this.active === id) this.active = null
        this.trim()
      })
    return job
  }

  get(id: string): JobState | undefined {
    return this.jobs.get(id)
  }

  list(): JobState[] {
    return [...this.jobs.values()].reverse()
  }

  cancel(id: string): JobState | undefined {
    const job = this.jobs.get(id)
    if (job?.status === 'running') {
      job.message = 'Cancelling…'
      this.controllers.get(id)?.abort()
    }
    return job
  }

  /** Wait for a job to finish (tests and CLI). */
  async wait(id: string, timeoutMs = 600_000): Promise<JobState> {
    const end = Date.now() + timeoutMs
    for (;;) {
      const job = this.jobs.get(id)
      if (!job) throw new Error(`No job ${id}`)
      if (job.status !== 'running') return job
      if (Date.now() > end) throw new Error(`Job ${id} timed out`)
      await Bun.sleep(50)
    }
  }

  private trim() {
    const done = [...this.jobs.values()].filter((j) => j.status !== 'running')
    for (const j of done.slice(0, Math.max(0, done.length - 50))) this.jobs.delete(j.id)
  }
}
