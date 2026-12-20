// Service configuration. Loopback only; one documented port.
export const SERVICE_NAME = 'immersive-studio'
export const SERVICE_VERSION = '0.1.0'
export const DEFAULT_PORT = 4317
export const DEV_UI_PORT = 5173
export const LOOPBACK_HOST = '127.0.0.1'

export function resolvePort(argv: readonly string[], env: Record<string, string | undefined>): number {
  const flag = argv.indexOf('--port')
  const raw = flag >= 0 ? argv[flag + 1] : env.IMMERSIVE_PORT
  if (raw === undefined) return DEFAULT_PORT
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`Invalid port ${JSON.stringify(raw)}; use 1024–65535.`)
  return port
}
