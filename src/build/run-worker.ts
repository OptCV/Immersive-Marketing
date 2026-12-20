// Supervisor side of the build worker (src/build/worker.ts).
import { rm } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { join, resolve } from 'node:path'
import { ToolMissingError } from '../server/tools.ts'
import { CancelledError, MediaError } from './ffmpeg.ts'
import type { BuildOptions, BuildProgress, BuildResult, BuildSource } from './pipeline.ts'

const WORKER = resolve(import.meta.dir, 'worker.ts')

type WorkerFinal = { type: 'result'; result: BuildResult } | { type: 'error'; kind: string; message: string; detail: string }

export async function buildInWorker(source: BuildSource, opts: BuildOptions): Promise<BuildResult> {
  if (opts.signal?.aborted) throw new CancelledError()
  const { signal, onProgress, ...options } = opts
  const stagingName = options.stagingName ?? `build-${source.sourceId}-${randomBytes(4).toString('hex')}`
  const proc = Bun.spawn([process.execPath, WORKER], { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe', windowsHide: true })
  const stdin = proc.stdin as import('bun').FileSink
  stdin.write(`${JSON.stringify({ source, options: { ...options, stagingName } })}\n`)
  await stdin.flush()

  let hardKill: ReturnType<typeof setTimeout> | undefined
  const onAbort = () => {
    // Ask for a clean stop (the worker removes its staging); kill if it does not exit soon.
    try {
      stdin.write('{"type":"cancel"}\n')
      void stdin.flush()
    } catch {
      // already gone
    }
    hardKill = setTimeout(() => proc.kill(9), 8000)
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  let final = null as WorkerFinal | null
  let stderr = ''
  const readErr = (async () => {
    const d = new TextDecoder()
    for await (const c of proc.stderr as ReadableStream<Uint8Array>) stderr = (stderr + d.decode(c)).slice(-4000)
  })()
  const d = new TextDecoder()
  let buf = ''
  for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
    buf += d.decode(chunk, { stream: true })
    let nl: number
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim()
      buf = buf.slice(nl + 1)
      if (!line) continue
      try {
        const msg = JSON.parse(line) as { type: string } & Record<string, unknown>
        if (msg.type === 'progress') onProgress?.(msg as unknown as BuildProgress)
        else if (msg.type === 'result' || msg.type === 'error') final = msg as unknown as WorkerFinal
      } catch {
        // ignore non-protocol output
      }
    }
  }
  const code = await proc.exited
  await readErr
  clearTimeout(hardKill)
  signal?.removeEventListener('abort', onAbort)
  if (signal?.aborted) {
    await rm(join(options.workspaceRoot, 'staging', stagingName), { recursive: true, force: true }).catch(() => undefined)
    throw new CancelledError()
  }
  if (!final) throw new MediaError(`The build worker exited without a result (code ${code})`, stderr.trim())
  if (final.type === 'result') return final.result
  if (final.kind === 'cancelled') throw new CancelledError()
  if (final.kind === 'tool') throw new ToolMissingError(final.message)
  throw new MediaError(final.message, final.detail)
}
