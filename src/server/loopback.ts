// Open a loopback HTTP server on a free port and prove it is ours.
// Bun.serve({ port: 0 }) occasionally reported port 0 on Windows, and picking a
// random port inside the Windows ephemeral range (49152–65535) can collide with
// sockets of outgoing connections. So: try an OS-assigned port first, otherwise
// random ports in 20000–39999, and accept a port only after the server answers
// a per-launch token at /__alive.
import { randomBytes } from 'node:crypto'

export async function serveVerified<T = undefined>(
  make: (port: number) => ReturnType<typeof Bun.serve<T, never>>,
  token = randomBytes(8).toString('hex'),
): Promise<{ server: ReturnType<typeof Bun.serve<T, never>>; token: string }> {
  const candidates = [0, ...Array.from({ length: 24 }, () => 20000 + Math.floor(Math.random() * 20000))]
  let lastError: unknown
  for (const wanted of candidates) {
    let server: ReturnType<typeof Bun.serve<T, never>> | undefined
    try {
      server = make(wanted)
      const port = server.port
      if (!port || (wanted !== 0 && port !== wanted)) throw new Error(`bound port ${port}`)
      const res = await fetch(`http://127.0.0.1:${port}/__alive`, { signal: AbortSignal.timeout(1500) })
      if ((await res.text()) === token) return { server, token }
      throw new Error('another process answered on this port')
    } catch (error) {
      lastError = error
      server?.stop(true)
    }
  }
  throw new Error(`Could not open a verified local port: ${(lastError as Error)?.message ?? lastError}`)
}

/** Answer the liveness probe for `serveVerified`. Returns a Response, or undefined for other paths. */
export function aliveResponse(req: Request, token: string): Response | undefined {
  return new URL(req.url).pathname === '/__alive' ? new Response(token) : undefined
}
