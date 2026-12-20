// Shared helpers for the PowerShell-friendly bun scripts.
import { resolve } from 'node:path'

export const ROOT = resolve(import.meta.dir, '..')
export const BUN = process.execPath
export const VITE = resolve(ROOT, 'node_modules/vite/bin/vite.js')
export const TSC = resolve(ROOT, 'node_modules/typescript/bin/tsc')

export type Child = ReturnType<typeof Bun.spawn>

export async function run(cmd: string[], env: Record<string, string> = {}): Promise<number> {
  const proc = Bun.spawn(cmd, { cwd: ROOT, stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, ...env } })
  return proc.exited
}

export async function waitForHealth(url: string, timeoutMs = 20_000): Promise<unknown> {
  const deadline = Date.now() + timeoutMs
  let lastError = ''
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url)
      if (res.ok) return await res.json()
      lastError = `HTTP ${res.status}`
    } catch (error) {
      lastError = (error as Error).message
    }
    await Bun.sleep(200)
  }
  throw new Error(`Timed out waiting for ${url} (${lastError})`)
}

/** Installed Chromium-family browser usable by playwright-core without a download. */
export function findBrowser(): { channel: 'msedge' | 'chrome'; path: string } | undefined {
  const candidates: { channel: 'msedge' | 'chrome'; path: string }[] =
    process.platform === 'win32'
      ? [
          { channel: 'msedge', path: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
          { channel: 'msedge', path: 'C:/Program Files/Microsoft/Edge/Application/msedge.exe' },
          { channel: 'chrome', path: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
        ]
      : process.platform === 'darwin'
        ? [
            { channel: 'chrome', path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
            { channel: 'msedge', path: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' },
          ]
        : [
            { channel: 'chrome', path: '/usr/bin/google-chrome' },
            { channel: 'msedge', path: '/usr/bin/microsoft-edge' },
          ]
  return candidates.find((c) => Bun.file(c.path).size > 0)
}
