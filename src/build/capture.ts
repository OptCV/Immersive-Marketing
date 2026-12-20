// Drives the capture page in a controlled headless browser. A loopback-only
// server on an ephemeral port serves the capture bundle and a token-protected
// job API. Frames arrive one at a time; each POST is answered only after the
// caller (FFmpeg) has accepted the bytes, so memory stays bounded.
import { randomBytes } from 'node:crypto'
import { realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
import { chromium, type Browser } from 'playwright-core'
import { CAPTURE_BROWSER_ARGS, findBrowser } from './browser.ts'
import { CancelledError, MediaError } from './ffmpeg.ts'
import { aliveResponse, serveVerified } from '../server/loopback.ts'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.map': 'application/json',
}

async function contained(root: string, rel: string): Promise<string | undefined> {
  if (rel.includes('\0') || rel.includes('\\')) return undefined
  try {
    const base = await realpath(root)
    const real = await realpath(join(base, rel))
    const r = relative(base, real)
    if (r.startsWith('..') || isAbsolute(r) || r.split(sep).includes('..')) return undefined
    return (await stat(real)).isFile() ? real : undefined
  } catch {
    return undefined
  }
}

export type CaptureJob = Record<string, unknown> & { mode: 'frames' | 'proof' }

export type CaptureOptions = {
  bundleDir: string
  job: CaptureJob
  /** Directory that project-relative asset paths resolve against (read-only). */
  assetRoot?: string
  /** Stills for the proof sheet, served as /still/<index>. */
  stills?: string[]
  onFrame?: (frame: number, rgba: Uint8Array) => Promise<void>
  signal?: AbortSignal
  timeoutMs?: number
}

export type CaptureResult = { browserVersion: string; proofPng?: Uint8Array }

let sharedBrowser: { browser: Browser; version: string } | null = null

/** Browser version string used for provenance and the cache key (launches the browser once per process). */
export async function captureBrowser(): Promise<{ browser: Browser; version: string }> {
  if (sharedBrowser?.browser.isConnected()) return sharedBrowser
  const choice = findBrowser()
  if (!choice) throw new MediaError('No Microsoft Edge or Google Chrome was found for frame capture. Install one of them and retry.')
  const browser = await chromium.launch({ channel: choice.channel, headless: true, args: CAPTURE_BROWSER_ARGS })
  sharedBrowser = { browser, version: `${choice.channel} ${browser.version()}` }
  return sharedBrowser
}

export async function closeCaptureBrowser(): Promise<void> {
  const b = sharedBrowser
  sharedBrowser = null
  if (b) await b.browser.close().catch(() => undefined)
}

export async function runCapture(opts: CaptureOptions): Promise<CaptureResult> {
  if (opts.signal?.aborted) throw new CancelledError()
  const token = randomBytes(16).toString('hex')
  let settle!: { resolve: (v: Uint8Array | undefined) => void; reject: (e: Error) => void }
  const finished = new Promise<Uint8Array | undefined>((resolve, reject) => (settle = { resolve, reject }))
  let failed: Error | null = null
  const stop = (error: Error) => {
    if (!failed) {
      failed = error
      settle.reject(error)
    }
  }

  const handler = async (req: Request): Promise<Response> => {
      const url = new URL(req.url)
      const path = decodeURIComponent(url.pathname)
      const authed = req.headers.get('x-capture-token') === token
      if (req.method === 'GET' && !['/job'].includes(path) && !path.startsWith('/asset/') && !path.startsWith('/still/')) {
        const file = await contained(opts.bundleDir, path === '/' ? 'capture.html' : path.slice(1))
        if (!file) return new Response('Not found', { status: 404 })
        return new Response(Bun.file(file), { headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' } })
      }
      if (!authed) return new Response('Forbidden', { status: 403 })
      if (failed) return new Response('Stopped', { status: 409 })
      if (path === '/job') return Response.json(opts.job)
      if (path.startsWith('/asset/') && opts.assetRoot) {
        const file = await contained(opts.assetRoot, path.slice('/asset/'.length))
        return file ? new Response(Bun.file(file)) : new Response('Not found', { status: 404 })
      }
      if (path.startsWith('/still/') && opts.stills) {
        const file = opts.stills[Number(path.slice('/still/'.length))]
        return file ? new Response(Bun.file(file), { headers: { 'content-type': 'image/png' } }) : new Response('Not found', { status: 404 })
      }
      if (req.method === 'POST' && path.startsWith('/frame/') && opts.onFrame) {
        const frame = Number(path.slice('/frame/'.length))
        try {
          await opts.onFrame(frame, new Uint8Array(await req.arrayBuffer()))
          return new Response(null, { status: 204 })
        } catch (error) {
          stop(error as Error)
          return new Response('Stopped', { status: 409 })
        }
      }
      if (req.method === 'POST' && path === '/done') {
        settle.resolve(undefined)
        return new Response(null, { status: 204 })
      }
      if (req.method === 'POST' && path === '/proof') {
        settle.resolve(new Uint8Array(await req.arrayBuffer()))
        return new Response(null, { status: 204 })
      }
      if (req.method === 'POST' && path === '/fail') {
        stop(new MediaError('The capture page reported an error', (await req.text()).slice(0, 4000)))
        return new Response(null, { status: 204 })
      }
      return new Response('Not found', { status: 404 })
  }
  const aliveToken = randomBytes(8).toString('hex')
  const { server } = await serveVerified((port) => Bun.serve({ hostname: '127.0.0.1', port, fetch: (req) => aliveResponse(req, aliveToken) ?? handler(req) }), aliveToken)

  const onAbort = () => stop(new CancelledError())
  opts.signal?.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => stop(new MediaError('Frame capture timed out')), opts.timeoutMs ?? 30 * 60_000)
  const { browser, version } = await captureBrowser()
  const context = await browser.newContext({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 })
  try {
    const page = await context.newPage()
    page.on('crash', () => stop(new MediaError('The capture browser crashed')))
    page.on('pageerror', (e) => stop(new MediaError('The capture page failed', e.message)))
    await page.goto(`http://127.0.0.1:${server.port}/capture.html?token=${token}`)
    const proofPng = await finished
    return { browserVersion: version, ...(proofPng ? { proofPng } : {}) }
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onAbort)
    await context.close().catch(() => undefined)
    server.stop(true)
  }
}
