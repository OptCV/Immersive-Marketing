import { describe, expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { CONTENT_SECURITY_POLICY, createApp, isLoopbackHost, isLoopbackOrigin } from '../../src/server/app.ts'
import { readSourceDirectory } from '../../src/server/examples.ts'
import { serveStaticFile } from '../../src/server/static.ts'

const ROOT = resolve(import.meta.dir, '../..')
const tools = [
  { name: 'ffmpeg', available: false, neededBy: 'M3 rendering (T06)' },
  { name: 'ffprobe', available: false, neededBy: 'M3 inspection (T06)' },
]
const app = createApp({ root: ROOT, mode: 'test', tools })
const local = { headers: { host: '127.0.0.1:4317' } }

describe('health', () => {
  test('reports versions, capabilities and missing optional tools without paths', async () => {
    const res = await app.request('/api/health', local)
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body).toMatchObject({
      ok: true,
      service: 'immersive-studio',
      formats: { source: '1.0.0', package: '1.0.0' },
      outputMode: 'simulation',
      capabilities: { sourcePreview: true, physicalOutput: false },
    })
    expect(body.missingOptional.map((t: any) => t.name)).toEqual(['ffmpeg', 'ffprobe'])
    const text = JSON.stringify(body)
    expect(text).not.toContain(ROOT)
    expect(text).not.toMatch(/[A-Za-z]:\\\\/)
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })

  test('rejects non-loopback hosts and foreign origins', async () => {
    expect((await app.request('/api/health', { headers: { host: 'evil.example' } })).status).toBe(403)
    expect((await app.request('/api/health', { headers: { host: '192.168.1.5:4317' } })).status).toBe(403)
    expect((await app.request('/api/health', { headers: { host: '127.0.0.1:4317', origin: 'https://evil.example' } })).status).toBe(403)
    expect((await app.request('/api/health', { headers: { host: 'localhost:5173', origin: 'http://localhost:5173' } })).status).toBe(200)
    expect(isLoopbackHost('[::1]:4317')).toBe(true)
    expect(isLoopbackHost('127.0.0.1.evil.example')).toBe(false)
    expect(isLoopbackOrigin('null')).toBe(false)
  })
})

describe('reference project', () => {
  test('serves validated AUREL documents read-only', async () => {
    const res = await app.request('/api/reference/aurel', local)
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.readOnly).toBe(true)
    expect(body.documents.campaign.id).toBe('aurel-golden')
    expect(body.documents.scene.elements).toHaveLength(10)
    expect(body.warnings).toEqual([])
  })

  test('unknown project and unknown API routes are 404', async () => {
    expect((await app.request('/api/reference/other', local)).status).toBe(404)
    expect((await app.request('/api/reference/..%2F..%2Fpackage.json', local)).status).toBe(404)
    expect((await app.request('/api/anything', local)).status).toBe(404)
  })

  test('a member path escaping the source directory is refused', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immersive studio test '))
    try {
      writeFileSync(join(dir, 'campaign.json'), JSON.stringify({ scene: '../outside.json', lighting: 'cues.json' }))
      await expect(readSourceDirectory(dir)).rejects.toThrow('../outside.json · escapes the project directory')
      writeFileSync(join(dir, 'campaign.json'), '{ not json')
      await expect(readSourceDirectory(dir)).rejects.toThrow('campaign.json · is not valid JSON')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('static bundle', () => {
  test('serves contained files, falls back to index.html and refuses traversal', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immersive-static-'))
    try {
      mkdirSync(join(dir, 'assets'))
      writeFileSync(join(dir, 'index.html'), '<!doctype html><title>x</title>')
      writeFileSync(join(dir, 'assets', 'a.js'), 'console.log(1)')
      const js = await serveStaticFile(dir, '/assets/a.js')
      expect(js?.headers.get('content-type')).toContain('text/javascript')
      expect(await (await serveStaticFile(dir, '/studio/route'))!.text()).toContain('<title>x</title>')
      // A real file just outside the web root must never be served.
      mkdirSync(join(dir, 'web'))
      writeFileSync(join(dir, 'web', 'index.html'), 'inner')
      writeFileSync(join(dir, 'secret.txt'), 'secret')
      const web = join(dir, 'web')
      expect(await serveStaticFile(web, '/../secret.txt')).toBeUndefined()
      expect(await serveStaticFile(web, '/%2e%2e/secret.txt')).toBeUndefined()
      expect(await serveStaticFile(web, '/..%5csecret.txt')).toBeUndefined()
      expect(await serveStaticFile(dir, '/missing.js')).toBeUndefined()
      const prod = createApp({ root: ROOT, mode: 'production', tools, staticDir: dir })
      const res = await prod.request('/', local)
      expect(res.status).toBe(200)
      expect(res.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
