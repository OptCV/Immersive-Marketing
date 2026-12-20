// bun run play-ad [<package-directory>] --simulate [--profile <file>] [--player-root <dir>]
//                 [--port 4320] [--no-build] [--open] [--kiosk]
// Local player for a display computer. Installs and activates a verified package
// (or restarts with the last valid one), serves the built player page and the
// package over loopback, and drives the *simulated* light receiver.
// No campaign sources, Vite, FFmpeg or internet are needed to play.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PlayerError } from '../src/server/player-store.ts'
import { PLAYER_PORT, startPlayerServer } from '../src/server/player-server.ts'
import { resolveTool } from '../src/server/tools.ts'
import { BUN, ROOT, VITE, run } from './lib.ts'

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const valued = new Set(['--profile', '--player-root', '--port', '--parent-pid', '--ddp-host', '--ddp-port'])
const packageArg = args.find((a, i) => !a.startsWith('--') && !(i > 0 && valued.has(args[i - 1]!)))

if (!args.includes('--simulate')) {
  console.error('play-ad needs --simulate. Light output always starts in simulation; physical DDP output is armed later on the review page by an operator.')
  process.exit(2)
}

const playerRoot = resolve(ROOT, flag('--player-root') ?? process.env.IMMERSIVE_PLAYER_ROOT ?? 'workspace/player')
const port = Number(flag('--port') ?? process.env.IMMERSIVE_PLAYER_PORT ?? PLAYER_PORT)
const staticDir = resolve(ROOT, 'dist')

if (!args.includes('--no-build') || !existsSync(join(staticDir, 'player.html'))) {
  console.log('[play-ad] Building the player page…')
  if ((await run([BUN, VITE, 'build', '--logLevel', 'warn'])) !== 0) process.exit(1)
}

// FFmpeg is optional on a player: with ffprobe the video stream is also checked at activation.
const probe = await resolveTool('ffprobe')
const ffprobe = 'error' in probe ? undefined : probe.path

// Install the package and profiles before serving.
const { PlayerStore } = await import('../src/server/player-store.ts')
const store = new PlayerStore(playerRoot, ffprobe ? { ffprobe } : {})
const recovery = await store.init()
for (const note of recovery.notes) console.log(`[play-ad] ${note}`)

const profileArg = flag('--profile')
if (profileArg) {
  const p = await store.installProfile(JSON.parse(readFileSync(resolve(process.cwd(), profileArg), 'utf8')))
  await store.selectProfile(p.id)
  console.log(`[play-ad] Installation profile ${p.id} selected`)
} else if ((await store.profiles()).length === 0) {
  for (const f of readdirSync(join(ROOT, 'examples/profiles')).filter((n) => n.endsWith('.json'))) await store.installProfile(JSON.parse(readFileSync(join(ROOT, 'examples/profiles', f), 'utf8')))
  await store.selectProfile('virtual-100')
  console.log('[play-ad] Installed the reference simulation profiles (virtual-100 selected, reversed-200 available)')
}

// Physical destination: configuration only. Output stays unarmed until an operator arms it on the review page.
const ddpHost = flag('--ddp-host')
if (ddpHost) {
  try {
    const d = await store.setOutput({ host: ddpHost, ...(flag('--ddp-port') ? { port: Number(flag('--ddp-port')) } : {}) })
    console.log(`[play-ad] DDP destination ${d.host}:${d.port} saved (unarmed; arm it on the review page with a ddp profile)`)
  } catch (error) {
    console.error(`[play-ad] ✗ ${(error as Error).message}`)
    process.exit(2)
  }
}

if (packageArg) {
  try {
    const id = await store.install(resolve(process.cwd(), packageArg))
    await store.activate(id)
    console.log(`[play-ad] Installed and activated ${id}`)
  } catch (error) {
    const issues = error instanceof PlayerError ? error.issues : []
    console.error(`[play-ad] ✗ ${(error as Error).message}${issues.length ? `\n  ${issues.join('\n  ')}` : ''}`)
    console.error(store.active ? `[play-ad] Keeping the last valid package ${store.active}.` : '[play-ad] No valid package is active.')
  }
}

let server
try {
  server = await startPlayerServer({ playerRoot, staticDir, port, ...(ffprobe ? { ffprobe } : {}) })
} catch (error) {
  const code = (error as { code?: string }).code
  console.error(code === 'EADDRINUSE' ? `[play-ad] Port ${port} is in use. Is another player running? Use --port <n>.` : `[play-ad] ${(error as Error).message}`)
  process.exit(1)
}
const review = `${server.url}player.html`
const kiosk = `${server.url}player.html?kiosk=1`
console.log(`\n[play-ad] Active: ${server.store.active ?? 'none'} · output: simulation · player data: ${playerRoot}`)
console.log(`[play-ad] Review  ${review}`)
console.log(`[play-ad] Kiosk   ${kiosk}   (operator exit: Ctrl+Shift+X)`)
console.log('[play-ad] Ctrl+C stops the player and blacks out the simulated output.\n')
if (args.includes('--open') && process.platform === 'win32') Bun.spawn(['cmd', '/c', 'start', '', args.includes('--kiosk') ? kiosk : review], { stdio: ['ignore', 'ignore', 'ignore'] })

let stopping = false
const stop = async () => {
  if (stopping) return
  stopping = true
  await server.stop()
  process.exit(0)
}
process.on('SIGINT', () => void stop())
// Optional watchdog (tests and launchers): stop when the launching process disappears.
const parentPid = Number(flag('--parent-pid'))
if (Number.isInteger(parentPid) && parentPid > 0) {
  setInterval(() => {
    try {
      process.kill(parentPid, 0)
    } catch {
      void stop()
    }
  }, 1000)
}
process.on('SIGTERM', () => void stop())
process.on('SIGBREAK', () => void stop())
