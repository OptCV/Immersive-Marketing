// bun run dev — one command for the development system:
//   • Vite UI (in this process) on http://127.0.0.1:5173 with /api proxied
//   • local service (child process) on http://127.0.0.1:4317, restarted when
//     src/server, src/core or src/lighting change
// Ctrl+C stops both. If this launcher is killed abruptly, the service notices
// through its parent watchdog and exits within about a second.
import { watch } from 'node:fs'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { DEFAULT_PORT, DEV_UI_PORT, LOOPBACK_HOST } from '../src/server/config.ts'
import { BUN, ROOT, waitForHealth, type Child } from './lib.ts'

const port = Number(process.env.IMMERSIVE_PORT ?? DEFAULT_PORT)
let service: Child | null = null
let restarting = false
let stopping = false

function startService(): Child {
  const child = Bun.spawn([BUN, 'src/server/main.ts', '--mode', 'development', '--port', String(port), '--parent-pid', String(process.pid)], {
    cwd: ROOT,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, IMMERSIVE_PORT: String(port) },
  })
  child.exited.then((code) => {
    if (!stopping && !restarting && child === service) console.error(`[dev] Local service exited (code ${code}). Save a file in src/ to restart it, or press Ctrl+C.`)
  })
  return child
}

async function restartService(reason: string) {
  if (stopping || restarting) return
  restarting = true
  console.log(`[dev] ${reason}; restarting the local service…`)
  if (service && service.exitCode === null) {
    service.kill()
    await service.exited
  }
  service = startService()
  restarting = false
}

service = startService()
try {
  await waitForHealth(`http://${LOOPBACK_HOST}:${port}/api/health`, 15_000)
} catch (error) {
  console.error(`[dev] The local service did not become healthy: ${(error as Error).message}`)
  service.kill()
  process.exit(1)
}

const vite = await createServer({ configFile: resolve(ROOT, 'vite.config.ts'), clearScreen: false })
try {
  await vite.listen()
} catch (error) {
  console.error(`[dev] Vite could not start on ${LOOPBACK_HOST}:${DEV_UI_PORT}: ${(error as Error).message}`)
  service.kill()
  process.exit(1)
}

let debounce: ReturnType<typeof setTimeout> | undefined
const watcher = watch(resolve(ROOT, 'src'), { recursive: true }, (_event, file) => {
  const name = String(file ?? '').replaceAll('\\', '/')
  if (!/^(server|core|lighting)\//.test(name)) return
  clearTimeout(debounce)
  debounce = setTimeout(() => void restartService(`${name} changed`), 250)
})

async function stopAll(code: number) {
  if (stopping) return
  stopping = true
  watcher.close()
  const waits: Promise<unknown>[] = [vite.close()]
  if (service && service.exitCode === null) {
    service.kill()
    waits.push(service.exited)
  }
  await Promise.race([Promise.all(waits), Bun.sleep(3000)])
  console.log('[dev] Stopped the UI and the local service.')
  process.exit(code)
}
process.on('SIGINT', () => void stopAll(0))
process.on('SIGTERM', () => void stopAll(0))
process.on('SIGBREAK', () => void stopAll(0))

console.log(`\n[dev] Studio  http://${LOOPBACK_HOST}:${DEV_UI_PORT}/`)
console.log(`[dev] Health  http://${LOOPBACK_HOST}:${port}/api/health`)
console.log('[dev] Press Ctrl+C to stop both.\n')
