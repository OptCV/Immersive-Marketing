// Minimal static file server for the built bundle. Serves only regular files
// inside `dir`; unknown routes fall back to index.html for the single-page app.
import { realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, sep } from 'node:path'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}

async function containedFile(dir: string, urlPath: string): Promise<string | undefined> {
  let decoded: string
  try {
    decoded = decodeURIComponent(urlPath)
  } catch {
    return undefined
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return undefined
  const root = await realpath(dir)
  const candidate = join(root, decoded)
  try {
    const real = await realpath(candidate)
    const rel = relative(root, real)
    if (rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) return undefined
    const info = await stat(real)
    return info.isFile() ? real : undefined
  } catch {
    return undefined
  }
}

export async function serveStaticFile(dir: string, urlPath: string): Promise<Response | undefined> {
  const path = (urlPath !== '/' && (await containedFile(dir, urlPath))) || (extname(urlPath) ? undefined : await containedFile(dir, '/index.html'))
  if (!path) return undefined
  const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
  const immutable = path.includes(`${sep}assets${sep}`)
  return new Response(Bun.file(path), {
    headers: { 'Content-Type': type, 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' },
  })
}
