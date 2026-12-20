// T14: GLB import through the real local service (HTTP), the model registry
// and safe refusal. The kit models are read here only; once imported, the
// project serves its own copies.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createApp } from '../../src/server/app.ts'
import { Workspace } from '../../src/server/workspace.ts'

const ROOT = resolve(import.meta.dir, '../..')
const H = { host: '127.0.0.1:4317', 'x-immersive-client': 'studio' }
const tools = { ffmpeg: null, ffprobe: null } as never
let dir = ''
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'immersive models test '))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

async function setup() {
  const workspace = new Workspace(join(dir, 'work space'))
  await workspace.init()
  const app = createApp({ root: ROOT, mode: 'test', tools, workspace })
  const res = await app.request('/api/projects', { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ fromReference: 'aurel' }) })
  return { app, workspace, id: String(((await res.json()) as { id: string }).id) }
}
const upload = (app: ReturnType<typeof createApp>, id: string, bytes: Uint8Array, type = 'model/gltf-binary', headers: Record<string, string> = {}) =>
  app.request(`/api/projects/${id}/assets`, { method: 'POST', headers: { ...H, 'content-type': type, 'x-asset-credit': 'kit fixture', 'x-file-name': 'aurel-gold.glb', ...headers }, body: bytes as unknown as BodyInit })

describe('model import through the local service', () => {
  test('both kit models import with hash, measurements and the original kept', async () => {
    const { app, workspace, id } = await setup()
    for (const key of ['gold', 'blue']) {
      const bytes = new Uint8Array(readFileSync(join(ROOT, `PostM5/models/aurel-${key}.glb`)))
      const res = await upload(app, id, bytes)
      expect(res.status).toBe(201)
      const body = (await res.json()) as { asset: { id: string; path: string; sha256: string; triangles: number; bounds: unknown } }
      expect(body.asset.sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
      expect(body.asset.path).toMatch(/^assets\/model-[0-9a-f]{8}-[0-9a-f]{4}\.glb$/)
      const projectDir = await workspace.projectPath(id)
      const name = body.asset.path.split('/')[1]!
      expect(readFileSync(join(projectDir, 'originals', name))).toEqual(Buffer.from(bytes))
      const note = JSON.parse(readFileSync(join(projectDir, 'originals', name.replace('.glb', '.json')), 'utf8'))
      expect(note.originalName).toBe('aurel-gold.glb') // a file name only, never a path
      const served = await app.request(`/api/projects/${id}/${body.asset.path}`, { headers: { host: H.host } })
      expect(served.headers.get('content-type')).toBe('model/gltf-binary')
      expect(new Uint8Array(await served.arrayBuffer())).toEqual(bytes)
    }
  })

  test('unsafe files are refused before anything is stored', async () => {
    const { app, workspace, id } = await setup()
    const gold = new Uint8Array(readFileSync(join(ROOT, 'PostM5/models/aurel-gold.glb')))
    const truncated = await upload(app, id, gold.subarray(0, gold.length - 64))
    expect(truncated.status).toBe(422)
    expect(((await truncated.json()) as { error: string }).error).toMatch(/truncated/)
    const renamed = await upload(app, id, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...new Array(24).fill(0)]))
    expect(renamed.status).toBe(415)
    const noCredit = await upload(app, id, gold, 'model/gltf-binary', { 'x-asset-credit': '' })
    expect(noCredit.status).toBe(422)
    const noHeader = await app.request(`/api/projects/${id}/assets`, { method: 'POST', headers: { host: H.host, 'content-type': 'model/gltf-binary' }, body: gold })
    expect(noHeader.status).toBe(403)
    const assets = join(await workspace.projectPath(id), 'assets')
    expect(existsSync(assets) ? readdirSync(assets).filter((n) => n.endsWith('.glb')) : []).toEqual([])
  })
})
