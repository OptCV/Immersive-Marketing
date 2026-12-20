// Local player service (display computer): serves the built player page,
// installed packages (with byte ranges), activation, profiles and the light
// output session over a same-origin WebSocket. Loopback only. No campaign
// sources, Vite, FFmpeg or internet are required for playback.
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { Hono, type Context } from 'hono'
import type { InstallationProfile } from '../core/profile.ts'
import { DeviceHub } from '../devices/hub.ts'
import { SimulatedReceiver } from '../devices/simulator.ts'
import { DdpSink } from '../devices/ddp.ts'
import { installLocalGuards, isLoopbackHost, isLoopbackOrigin } from './app.ts'
import { SERVICE_VERSION } from './config.ts'
import { PlayerError, PlayerStore, type Recovery } from './player-store.ts'
import { fileResponse } from './range.ts'
import { serveStaticFile } from './static.ts'
import { aliveResponse, serveVerified } from './loopback.ts'

export const PLAYER_PORT = 4320
/** An armed physical session ends if no frame reaches it for this long (connection loss, frozen page). */
export const ARM_EXPIRY_MS = 10_000

type Socket = { send(data: string): void; data: { id: string } }

export type PlayerServer = {
  port: number
  url: string
  store: PlayerStore
  hub: DeviceHub
  receiver: SimulatedReceiver
  recovery: Recovery
  stop(): Promise<void>
}

export async function startPlayerServer(opts: { playerRoot: string; staticDir?: string; port?: number; mode?: 'production' | 'test'; ffprobe?: string; armExpiryMs?: number }): Promise<PlayerServer> {
  const store = new PlayerStore(opts.playerRoot, opts.ffprobe ? { ffprobe: opts.ffprobe } : {})
  const recovery = await store.init()
  const profiles = await store.profiles()
  if (profiles.length === 0) throw new Error('No installation profile is installed. Start with --profile <file> or let play-ad install the reference profiles.')
  let profile: InstallationProfile = profiles.find((p) => p.id === store.profileId) ?? profiles[0]!
  const receiver = new SimulatedReceiver()
  const hub = new DeviceHub(receiver, profile)
  let lastWarning: string | null = recovery.notes.at(-1) ?? null

  const loadTrack = async (id: string | null) => {
    if (!id) return hub.setTrack(null)
    const m = await store.manifest(id)
    const path = store.filePath(id, 'lighting.rgb')
    if (!m || !path) return hub.setTrack(null)
    try {
      hub.setTrack({ packageId: id, bytes: new Uint8Array(await readFile(path)), layout: m.lighting.edges, frames: m.lighting.frames })
    } catch (error) {
      hub.setTrack(null)
      lastWarning = `Lighting for ${id} is unavailable: ${(error as Error).message}. The video continues without light.`
    }
  }
  await loadTrack(store.active)

  const sockets = new Set<Socket>()
  const broadcast = (msg: unknown) => {
    const text = JSON.stringify(msg)
    for (const s of sockets) s.send(text)
  }
  // Simulator view: newest received frame, at most ~15 per second.
  let lastSim = 0
  receiver.onFrame((bytes, meta) => {
    const now = Date.now()
    if (now - lastSim < 66) return
    lastSim = now
    broadcast({ type: 'sim', leds: Buffer.from(bytes).toString('base64'), frame: meta.frame, epoch: meta.epoch, status: hub.status() })
  })

  // Push device status twice a second even when no frame gets through, so a failed
  // or stopped transport is visible to the operator immediately.
  let lastStatus = ''
  const expiryMs = opts.armExpiryMs ?? ARM_EXPIRY_MS
  const statusTimer = setInterval(() => {
    // Physical session expiry: no frames (or no owner) for too long → disarm with blackout.
    const last = hub.physicalLastFrameAt
    if (last !== null && (hub.status().owner === null || Date.now() - last > expiryMs)) void hub.disarm('the session expired (no frames)')
    const status = hub.status()
    const text = JSON.stringify({ output: status.output, state: status.sender.state, failed: status.sender.failed, owner: status.owner, mode: status.mode, physical: status.physical })
    if (text !== lastStatus || status.output !== 'running') broadcast({ type: 'status', status })
    lastStatus = text
  }, 500)

  const app = new Hono()
  installLocalGuards(app, opts.mode ?? 'production')
  const fail = (c: Context, error: unknown) =>
    error instanceof PlayerError ? c.json({ error: error.message, issues: error.issues }, error.status) : c.json({ error: (error as Error).message }, 500)

  app.get('/api/health', (c) => c.json({ ok: true, service: 'immersive-player', version: SERVICE_VERSION, outputMode: 'simulation' }))

  app.get('/api/player/state', async (c) => {
    const active = store.active
    return c.json({
      active,
      manifest: active ? await store.manifest(active) : null,
      packages: await store.list(),
      profiles: await store.profiles(),
      profile,
      device: hub.status(),
      injection: receiver.injection,
      warning: lastWarning,
      recovery,
    })
  })

  app.post('/api/player/activate', async (c) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as { packageId?: unknown }
      if (typeof body.packageId !== 'string') return c.json({ error: 'packageId is required' }, 400)
      const manifest = await store.activate(body.packageId)
      await loadTrack(body.packageId)
      lastWarning = null
      broadcast({ type: 'activated', packageId: body.packageId })
      return c.json({ active: body.packageId, manifest })
    } catch (error) {
      return fail(c, error)
    }
  })

  app.post('/api/player/profile', async (c) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as { id?: unknown }
      if (typeof body.id !== 'string') return c.json({ error: 'id is required' }, 400)
      profile = await store.selectProfile(body.id)
      hub.setProfile(profile)
      broadcast({ type: 'profile', profile })
      return c.json({ profile })
    } catch (error) {
      return fail(c, error)
    }
  })

  /** Controlled failure injection for the simulated receiver only. */
  app.post('/api/player/inject', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { delayMs?: unknown; fail?: unknown }
    const delayMs = Number(body.delayMs ?? 0)
    if (!Number.isFinite(delayMs) || delayMs < 0 || delayMs > 5000) return c.json({ error: 'delayMs must be 0–5000' }, 400)
    receiver.injection = { delayMs, fail: body.fail === true }
    return c.json({ injection: receiver.injection })
  })

  // ---- Physical output (DDP). Unarmed at startup; arming is an explicit operator action.
  app.get('/api/player/output', async (c) => c.json({ destination: await store.output(), profileTransport: profile.transport, physical: hub.status().physical, expiryMs }))

  app.post('/api/player/output', async (c) => {
    try {
      if (hub.armed) return c.json({ error: 'Disarm before changing the destination' }, 409)
      return c.json({ destination: await store.setOutput(await c.req.json().catch(() => ({}))) })
    } catch (error) {
      return fail(c, error)
    }
  })

  app.post('/api/player/output/arm', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { confirm?: unknown }
    if (body.confirm !== true) return c.json({ error: 'Arming needs explicit confirmation that power and brightness were checked' }, 400)
    if (profile.transport !== 'ddp') return c.json({ error: `Profile ${profile.id} is a simulation profile; select a profile with transport "ddp"` }, 409)
    const destination = await store.output()
    if (!destination) return c.json({ error: 'No destination is configured' }, 409)
    if (hub.armed) return c.json({ error: 'Already armed' }, 409)
    if (!hub.status().owner) return c.json({ error: 'No player window controls the light; open the review page first' }, 409)
    try {
      hub.arm(await DdpSink.open(destination))
      broadcast({ type: 'status', status: hub.status() })
      return c.json({ physical: hub.status().physical })
    } catch (error) {
      return c.json({ error: (error as Error).message }, 409)
    }
  })

  app.post('/api/player/output/disarm', async (c) => {
    await hub.disarm('disarmed by the operator')
    broadcast({ type: 'status', status: hub.status() })
    return c.json({ physical: hub.status().physical })
  })

  app.get('/api/player/simulator', (c) =>
    c.json({ status: hub.status(), received: receiver.received, last: receiver.last ? { leds: Buffer.from(receiver.last.bytes).toString('base64'), meta: receiver.last.meta, at: receiver.last.at } : null }),
  )

  app.get('/api/player/packages/:id/files/:file', async (c) => {
    const { id, file } = c.req.param()
    const path = store.filePath(id, file)
    if (!path) return c.json({ error: 'Not found' }, 404)
    const type = file.endsWith('.mp4') ? 'video/mp4' : file.endsWith('.webp') ? 'image/webp' : file.endsWith('.json') ? 'application/json' : 'application/octet-stream'
    try {
      return await fileResponse(path, c.req.raw, type)
    } catch {
      return c.json({ error: 'Not found' }, 404)
    }
  })

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))
  if (opts.staticDir) {
    const dir = opts.staticDir
    app.get('*', async (c) => {
      const path = new URL(c.req.url).pathname
      return (await serveStaticFile(dir, path === '/' ? '/player.html' : path)) ?? c.text('Not found', 404)
    })
  }

  // Port 0 = pick a random free high port ourselves (Bun can report 0 for OS-assigned ports on Windows).
  const wanted = opts.port ?? PLAYER_PORT
  const aliveToken = randomBytes(8).toString('hex')
  const server = wanted === 0 ? (await serveVerified<{ id: string }>((port) => serve(port), aliveToken)).server : serve(wanted)

  function serve(port: number) {
    return Bun.serve<{ id: string }, never>({
    hostname: '127.0.0.1',
    port,
    fetch(req, srv) {
      const alive = aliveResponse(req, aliveToken)
      if (alive) return alive
      const url = new URL(req.url)
      if (url.pathname === '/api/player/ws') {
        // Same-origin only: a foreign page can never drive the lights.
        if (!isLoopbackHost(req.headers.get('host') ?? undefined) || !isLoopbackOrigin(req.headers.get('origin') ?? undefined) || !req.headers.get('origin')) {
          return new Response('Forbidden', { status: 403 })
        }
        if (srv.upgrade(req, { data: { id: randomBytes(6).toString('hex') } })) return undefined
        return new Response('Upgrade required', { status: 426 })
      }
      return app.fetch(req)
    },
    websocket: {
      maxPayloadLength: 16 * 1024,
      open(ws) {
        sockets.add(ws)
        ws.send(JSON.stringify({ type: 'hello', id: ws.data.id, profile, status: hub.status() }))
      },
      async message(ws, raw) {
        let msg: unknown
        try {
          msg = JSON.parse(String(raw))
        } catch {
          return
        }
        const reply = await hub.handle(ws.data.id, msg)
        if (reply) ws.send(JSON.stringify({ ...reply, status: hub.status() }))
        if (reply?.type === 'owner') broadcast({ type: 'owner-changed', owner: ws.data.id })
      },
      async close(ws) {
        sockets.delete(ws)
        await hub.release(ws.data.id)
      },
    },
  })
  }
  const listening = server

  return {
    port: listening.port!,
    url: `http://127.0.0.1:${listening.port}/`,
    store,
    hub,
    receiver,
    recovery,
    async stop() {
      clearInterval(statusTimer)
      await hub.blackout()
      await hub.disarm('the player stopped')
      listening.stop(true)
    },
  }
}
