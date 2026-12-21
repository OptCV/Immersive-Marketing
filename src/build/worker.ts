// Build worker: one package build in a fresh, short-lived process.
// Protocol (newline-delimited JSON):
//   stdin  line 1: { source, options }        later: { "type": "cancel" }
//   stdout: { type: "progress", ... } … then { type: "result", result } or { type: "error", kind, message, detail }
// Running each build in its own process keeps the long-lived service free of
// accumulated browser and FFmpeg pipes, and contains crashes.
import { closeCaptureBrowser } from './capture.ts'
import { CancelledError, MediaError } from './ffmpeg.ts'
import { buildPackage, type BuildOptions, type BuildSource } from './pipeline.ts'
import { buildLiveEdition } from './live.ts'
import { ToolMissingError } from '../server/tools.ts'

const out = (msg: unknown) => process.stdout.write(`${JSON.stringify(msg)}\n`)
const controller = new AbortController()
let job: { source: BuildSource; options: Omit<BuildOptions, 'signal' | 'onProgress'> } | null = null
let buffer = ''
let started = false

process.stdin.on('data', (chunk: Buffer) => {
  buffer += chunk.toString('utf8')
  let nl: number
  while ((nl = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, nl).trim()
    buffer = buffer.slice(nl + 1)
    if (!line) continue
    const msg = JSON.parse(line) as { type?: string }
    if (msg.type === 'cancel') controller.abort()
    else if (!started) {
      started = true
      job = msg as typeof job
      void run()
    }
  }
})

async function run() {
  try {
    const build = job!.options.edition === 'live' ? buildLiveEdition : buildPackage
    const result = await build(job!.source, { ...job!.options, signal: controller.signal, onProgress: (p) => out({ type: 'progress', ...p }) })
    out({ type: 'result', result })
  } catch (error) {
    const kind = error instanceof CancelledError ? 'cancelled' : error instanceof ToolMissingError ? 'tool' : error instanceof MediaError ? 'media' : 'other'
    out({ type: 'error', kind, message: (error as Error).message, detail: error instanceof MediaError ? error.detail : kind === 'other' ? String((error as Error).stack ?? error) : '' })
  } finally {
    await closeCaptureBrowser()
    process.exit(0)
  }
}
