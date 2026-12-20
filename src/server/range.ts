// Single-range HTTP responses for local media (seeking in <video>).
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'

export async function fileResponse(path: string, request: Request, contentType: string, cache = 'no-cache'): Promise<Response> {
  const size = (await stat(path)).size
  const base = { 'Content-Type': contentType, 'Accept-Ranges': 'bytes', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' }
  const range = request.headers.get('range')
  if (!range) return new Response(Bun.file(path), { headers: { ...base, 'Content-Length': String(size) } })
  const m = range.match(/^bytes=(\d*)-(\d*)$/)
  if (!m || (m[1] === '' && m[2] === '')) return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } })
  let start: number
  let end: number
  if (m[1] === '') {
    const suffix = Number(m[2])
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2]))
  }
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } })
  // Stream exactly the requested bytes (bounded memory, correct length).
  const body = Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream
  return new Response(body, {
    status: 206,
    headers: { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
  })
}
