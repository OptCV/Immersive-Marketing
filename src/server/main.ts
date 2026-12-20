// Entry point for the local service. Usage:
//   bun src/server/main.ts [--port 4317] [--static dist] [--mode production]
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createApp } from './app.ts'
import { LOOPBACK_HOST, resolvePort } from './config.ts'
import { probeOptionalTools } from './tools.ts'
import { Workspace } from './workspace.ts'
import { JobManager } from '../build/jobs.ts'
import { closeCaptureBrowser } from '../build/capture.ts'

const argv = process.argv.slice(2)
const arg = (name: string) => {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}

const root = resolve(import.meta.dir, '../..')
const port = resolvePort(argv, process.env)
const staticArg = arg('--static')
const staticDir = staticArg ? resolve(root, staticArg) : undefined
const mode = (arg('--mode') ?? (staticDir ? 'production' : 'development')) as 'development' | 'production'

if (staticDir && !existsSync(resolve(staticDir, 'index.html'))) {
  console.error(`No built Studio found in ${staticArg}. Run "bun run build" first.`)
  process.exit(1)
}

const tools = await probeOptionalTools()

// App-owned working directory for campaigns: outside examples/ and the web root.
const workspaceDir = resolve(root, arg('--workspace') ?? process.env.IMMERSIVE_WORKSPACE ?? 'workspace')
const workspace = new Workspace(workspaceDir)
try {
  const { removed } = await workspace.init()
  if (removed.length) console.log(`[service] Removed ${removed.length} leftover(s) of interrupted writes: ${removed.join(', ')}`)
} catch (error) {
  console.error(`Could not prepare the workspace at ${workspaceDir}: ${(error as Error).message}`)
  process.exit(1)
}

const jobs = new JobManager()
const app = createApp({ root, mode, tools, workspace, jobs, ...(staticDir ? { staticDir } : {}) })

let server: ReturnType<typeof Bun.serve>
try {
  server = Bun.serve({ hostname: LOOPBACK_HOST, port, fetch: app.fetch })
} catch (error) {
  const code = (error as { code?: string }).code
  if (code === 'EADDRINUSE') {
    console.error(`Port ${port} on ${LOOPBACK_HOST} is already in use. Another Immersive Studio may be running.`)
    console.error(`Stop it, or choose another port: $env:IMMERSIVE_PORT=4318; bun run dev`)
  } else {
    console.error(`Could not start the local service: ${(error as Error).message}`)
  }
  process.exit(1)
}

const missing = tools.filter((t) => !t.available).map((t) => t.name)
console.log(`[service] Immersive Studio ${mode} service on http://${LOOPBACK_HOST}:${server.port} (loopback only)`)
console.log(`[service] Workspace: ${workspaceDir}`)
if (missing.length) console.log(`[service] Optional tools not found: ${missing.join(', ')} (needed from M3; preview is unaffected)`)

let stopping = false
// Watchdog: when started by a launcher (dev/demo), exit if that launcher disappears
// so an abruptly closed terminal never leaves an orphaned service on the port.
const parentPid = Number(arg('--parent-pid'))
if (Number.isInteger(parentPid) && parentPid > 0) {
  setInterval(() => {
    try {
      process.kill(parentPid, 0)
    } catch {
      shutdown('launcher exited')
    }
  }, 1000)
}
function shutdown(signal: string) {
  if (stopping) return
  stopping = true
  console.log(`[service] ${signal} received, stopping.`)
  server.stop(true)
  void closeCaptureBrowser().finally(() => process.exit(0))
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
