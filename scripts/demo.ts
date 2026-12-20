// bun run demo — build the Studio and serve it with the local API from one
// loopback origin. No Vite, FFmpeg, hardware or internet is used at runtime.
//   bun run demo                 build, then serve on http://127.0.0.1:4317/
//   bun run demo -- --no-build   reuse an existing dist/ build
//   bun run demo -- --open       also open the default browser (Windows)
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { DEFAULT_PORT, LOOPBACK_HOST } from '../src/server/config.ts'
import { BUN, ROOT, VITE, run, waitForHealth } from './lib.ts'

const args = process.argv.slice(2)
const port = Number(process.env.IMMERSIVE_PORT ?? DEFAULT_PORT)

if (!args.includes('--no-build') || !existsSync(resolve(ROOT, 'dist/index.html'))) {
  console.log('[demo] Building the Studio bundle…')
  const code = await run([BUN, VITE, 'build', '--logLevel', 'warn'])
  if (code !== 0) {
    console.error('[demo] Build failed. Fix the errors above, then retry.')
    process.exit(code)
  }
}

const service = Bun.spawn([BUN, 'src/server/main.ts', '--static', 'dist', '--port', String(port), '--parent-pid', String(process.pid)], {
  cwd: ROOT,
  stdio: ['ignore', 'inherit', 'inherit'],
})
let stopping = false
const stop = async () => {
  if (stopping) return
  stopping = true
  if (service.exitCode === null) service.kill()
  await Promise.race([service.exited, Bun.sleep(3000)])
  process.exit(0)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())
process.on('SIGBREAK', () => void stop())
service.exited.then((code) => {
  if (!stopping) process.exit(code ?? 1)
})

const url = `http://${LOOPBACK_HOST}:${port}/`
try {
  await waitForHealth(`${url}api/health`, 15_000)
} catch (error) {
  console.error(`[demo] The service did not start: ${(error as Error).message}`)
  await stop()
}
console.log(`\n[demo] AUREL · Golden Hour is ready at ${url}`)
console.log('[demo] Clean screen: press Escape to return to the Studio. Ctrl+C stops the demo.\n')
if (args.includes('--open') && process.platform === 'win32') Bun.spawn(['cmd', '/c', 'start', '', url], { stdio: ['ignore', 'ignore', 'ignore'] })
