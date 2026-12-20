import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createApp } from '../../src/server/app.ts'
import { Workspace } from '../../src/server/workspace.ts'
import { readExample } from '../fixtures.ts'

const ROOT = resolve(import.meta.dir, '../..')
const tools: never[] = []
let dir = ''

import { makePng } from '../png.ts'

// ---------- helpers ----------
const H = { host: '127.0.0.1:4317', 'x-immersive-client': 'studio' }
async function makeApp() {
  const workspace = new Workspace(join(dir, 'work space'))
  const removed = await workspace.init()
  return { app: createApp({ root: ROOT, mode: 'test', tools, workspace }), workspace, removed }
}
const json = (method: string, body: unknown) => ({ method, headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify(body) })

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'immersive projects test '))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('project lifecycle', () => {
  let id = ''

  test('duplicate the reference into the workspace without touching the example', async () => {
    const before = readFileSync(join(ROOT, 'examples/aurel/campaign.json'), 'utf8')
    const { app } = await makeApp()
    const res = await app.request('/api/projects', json('POST', { fromReference: 'aurel' }))
    expect(res.status).toBe(201)
    const body = (await res.json()) as any
    id = body.id
    expect(id).toBe('aurel-golden-copy')
    expect(body.revision).toBe(1)
    expect(body.documents.campaign.id).toBe(id)
    expect(body.documents.campaign.title).toBe('AUREL · Golden Hour (copy)')
    expect(readFileSync(join(ROOT, 'examples/aurel/campaign.json'), 'utf8')).toBe(before)
    const list = (await (await app.request('/api/projects', { headers: H })).json()) as any
    expect(list.references[0]).toMatchObject({ id: 'aurel', readOnly: true })
    expect(list.projects.map((p: any) => p.id)).toContain(id)
  })

  test('save increments the revision; a stale save is refused with 409', async () => {
    const { app } = await makeApp()
    const opened = (await (await app.request(`/api/projects/${id}`, { headers: H })).json()) as any
    const docs = opened.documents
    docs.scene.elements.find((e: any) => e.id === 'headline').content = 'Late Light'
    const saved = await app.request(`/api/projects/${id}`, json('PUT', { expectedRevision: 1, documents: docs }))
    expect(saved.status).toBe(200)
    expect(((await saved.json()) as any).revision).toBe(2)
    // A second tab still holding revision 1:
    docs.scene.elements.find((e: any) => e.id === 'headline').content = 'Stale tab'
    const stale = await app.request(`/api/projects/${id}`, json('PUT', { expectedRevision: 1, documents: docs }))
    expect(stale.status).toBe(409)
    expect(((await stale.json()) as any).currentRevision).toBe(2)
  })

  test('reopen after a service restart keeps the saved revision', async () => {
    const { app } = await makeApp() // fresh Workspace + app on the same directory
    const reopened = (await (await app.request(`/api/projects/${id}`, { headers: H })).json()) as any
    expect(reopened.revision).toBe(2)
    expect(reopened.documents.scene.elements.find((e: any) => e.id === 'headline').content).toBe('Late Light')
    expect(reopened.documents.campaign.revision).toBe(2)
    // Revisions are kept immutably on disk.
    expect(readdirSync(join(dir, 'work space', 'projects', id, 'revisions')).sort()).toEqual(['1', '2'])
  })

  test('concurrent saves from the same base: exactly one wins', async () => {
    const { app } = await makeApp()
    const opened = (await (await app.request(`/api/projects/${id}`, { headers: H })).json()) as any
    const results = await Promise.all(
      ['A', 'B'].map((tag) => {
        const docs = structuredClone(opened.documents)
        docs.scene.elements.find((e: any) => e.id === 'cta').content = `Tab ${tag}`
        return app.request(`/api/projects/${id}`, json('PUT', { expectedRevision: opened.revision, documents: docs }))
      }),
    )
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
  })

  test('a duplicate is independent of its source', async () => {
    const { app } = await makeApp()
    const source = (await (await app.request(`/api/projects/${id}`, { headers: H })).json()) as any
    const dupRes = await app.request(`/api/projects/${id}/duplicate`, json('POST', {}))
    expect(dupRes.status).toBe(201)
    const dup = (await dupRes.json()) as any
    expect(dup.id).not.toBe(id)
    expect(dup.revision).toBe(1)
    dup.documents.scene.elements.find((e: any) => e.id === 'headline').content = 'Only in the copy'
    expect((await app.request(`/api/projects/${dup.id}`, json('PUT', { expectedRevision: 1, documents: dup.documents }))).status).toBe(200)
    const after = (await (await app.request(`/api/projects/${id}`, { headers: H })).json()) as any
    expect(after.revision).toBe(source.revision)
    expect(after.documents).toEqual(source.documents)
  })

  test('an interrupted write leaves the last revision intact and is cleaned up at restart', async () => {
    const { app, workspace } = await makeApp()
    const opened = (await (await app.request(`/api/projects/${id}`, { headers: H })).json()) as any
    const docs = structuredClone(opened.documents)
    docs.scene.elements.find((e: any) => e.id === 'cta').content = 'Never published'
    for (const step of ['after-stage', 'after-revision'] as const) {
      workspace.failpoint = (s) => {
        if (s === step) throw new Error(`simulated crash ${step}`)
      }
      const res = await app.request(`/api/projects/${id}`, json('PUT', { expectedRevision: opened.revision, documents: docs }))
      expect(res.status).toBe(500)
      const now = (await (await app.request(`/api/projects/${id}`, { headers: H })).json()) as any
      expect(now.revision).toBe(opened.revision)
      expect(now.documents).toEqual(opened.documents)
    }
    // Simulate a crash that left an unpublished revision and a staging folder behind.
    mkdirSync(join(dir, 'work space', 'projects', id, 'revisions', String(opened.revision + 1)), { recursive: true })
    mkdirSync(join(dir, 'work space', 'staging', 'leftover'), { recursive: true })
    const restarted = await makeApp()
    expect(restarted.removed.removed).toContain('staging/leftover')
    expect(restarted.removed.removed).toContain(`projects/${id}/revisions/${opened.revision + 1}`)
    const ok = await restarted.app.request(`/api/projects/${id}`, json('PUT', { expectedRevision: opened.revision, documents: docs }))
    expect(ok.status).toBe(200)
    expect(((await ok.json()) as any).revision).toBe(opened.revision + 1)
  })

  test('invalid documents are refused with precise issues', async () => {
    const { app } = await makeApp()
    const opened = (await (await app.request(`/api/projects/${id}`, { headers: H })).json()) as any
    const docs = structuredClone(opened.documents)
    docs.scene.elements.find((e: any) => e.id === 'hero').role = 'foreground'
    const res = await app.request(`/api/projects/${id}`, json('PUT', { expectedRevision: opened.revision, documents: docs }))
    expect(res.status).toBe(422)
    expect(((await res.json()) as any).issues[0]).toContain('scene.json · hero · role')
  })

  test('create from a brief, with unique ids', async () => {
    const { app } = await makeApp()
    const a = await app.request('/api/projects', json('POST', { brief: readExample('examples/briefs/blue-hour.json') }))
    const b = await app.request('/api/projects', json('POST', { brief: readExample('examples/briefs/blue-hour.json') }))
    expect([a.status, b.status]).toEqual([201, 201])
    expect([((await a.json()) as any).id, ((await b.json()) as any).id]).toEqual(['aurel-blue', 'aurel-blue-2'])
    const bad = await app.request('/api/projects', json('POST', { brief: { ...(readExample('examples/briefs/blue-hour.json') as object), glintExit: 20 } }))
    expect(bad.status).toBe(422)
    expect(((await bad.json()) as any).issues[0]).toContain('glintExit')
    const briefs = (await (await app.request('/api/briefs', { headers: H })).json()) as any
    expect(briefs.briefs.map((b: any) => `${b.name}:${b.valid}`)).toEqual(['blue-hour.json:true', 'golden-hour.json:true'])
  })
})

describe('asset import', () => {
  const upload = (app: ReturnType<typeof createApp>, projectId: string, bytes: Uint8Array, type = 'image/png', credit = 'Studio photo, licensed') =>
    app.request(`/api/projects/${projectId}/assets`, {
      method: 'POST',
      headers: { ...H, 'content-type': type, 'x-asset-credit': encodeURIComponent(credit), 'x-file-name': encodeURIComponent('Blue bottle.png') },
      body: bytes as unknown as BodyInit,
    })

  test('a transparent PNG becomes a working copy, keeps its original and replaces the product', async () => {
    const { app } = await makeApp()
    const created = (await (await app.request('/api/projects', json('POST', { fromReference: 'aurel', title: 'Replacement test' }))).json()) as any
    const res = await upload(app, created.id, makePng(120, 200))
    expect(res.status).toBe(201)
    const { asset, info } = (await res.json()) as any
    expect(asset).toMatchObject({ mediaType: 'image/png', width: 120, height: 200, credit: 'Studio photo, licensed' })
    expect(info.hasAlpha).toBe(true)
    const projectDir = join(dir, 'work space', 'projects', created.id)
    expect(existsSync(join(projectDir, asset.path))).toBe(true)
    expect(existsSync(join(projectDir, 'originals', asset.path.split('/')[1]))).toBe(true)
    const note = JSON.parse(readFileSync(join(projectDir, 'originals', `${asset.id}.json`), 'utf8'))
    expect(note.originalName).toBe('Blue bottle.png')
    expect(note.sha256).toHaveLength(64)
    const served = await app.request(`/api/projects/${created.id}/${asset.path}`, { headers: H })
    expect(served.headers.get('content-type')).toBe('image/png')
    // Use it as the product and save: no code change involved.
    const docs = created.documents
    docs.campaign.assets.push(asset)
    docs.scene.elements.find((e: any) => e.id === 'hero').assetId = asset.id
    const saved = await app.request(`/api/projects/${created.id}`, json('PUT', { expectedRevision: 1, documents: docs }))
    expect(saved.status).toBe(200)
    // Duplicating copies the artwork so the copy stays openable on its own.
    const dup = (await (await app.request(`/api/projects/${created.id}/duplicate`, json('POST', {}))).json()) as any
    expect(dup.warnings).toEqual([])
    expect(existsSync(join(dir, 'work space', 'projects', dup.id, asset.path))).toBe(true)
    // A missing file is reported when opening and refused when saving.
    rmSync(join(projectDir, asset.path))
    const reopened = (await (await app.request(`/api/projects/${created.id}`, { headers: H })).json()) as any
    expect(reopened.warnings[0]).toContain(`campaign.json · ${asset.id} · path refers to a missing file`)
    const refused = await app.request(`/api/projects/${created.id}`, json('PUT', { expectedRevision: 2, documents: reopened.documents }))
    expect(refused.status).toBe(422)
  })

  test('invalid uploads are refused', async () => {
    const { app } = await makeApp()
    const p = (await (await app.request('/api/projects', json('POST', { fromReference: 'aurel', title: 'Upload rules' }))).json()) as any
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    expect((await upload(app, p.id, svg, 'image/svg+xml')).status).toBe(415)
    expect((await upload(app, p.id, makePng(10, 10), 'image/jpeg')).status).toBe(415) // spoofed type
    const truncated = makePng(40, 40).subarray(0, 60)
    expect((await upload(app, p.id, truncated)).status).toBe(422)
    expect((await upload(app, p.id, new Uint8Array())).status).toBe(422)
    expect((await upload(app, p.id, makePng(10, 10), 'image/png', '  ')).status).toBe(422) // credit required
    const big = await app.request(`/api/projects/${p.id}/assets`, {
      method: 'POST',
      headers: { ...H, 'content-type': 'image/png', 'content-length': String(25 * 1024 * 1024), 'x-asset-credit': 'x' },
      body: makePng(4, 4) as unknown as BodyInit,
    })
    expect(big.status).toBe(413)
    const opaque = (await (await upload(app, p.id, makePng(10, 10, false))).json()) as any
    expect(opaque.info.hasAlpha).toBe(false)
    expect((await app.request(`/api/projects/${p.id}/assets/..%2Fcurrent.json`, { headers: H })).status).toBe(404)
    expect((await app.request(`/api/projects/${p.id}/assets/missing.png`, { headers: H })).status).toBe(404)
    expect((await upload(app, 'no-such-project', makePng(4, 4))).status).toBe(404)
  })
})

describe('write protection', () => {
  test('writes need the Studio header and a local origin', async () => {
    const { app } = await makeApp()
    const noHeader = await app.request('/api/projects', { method: 'POST', headers: { host: '127.0.0.1:4317', 'content-type': 'application/json' }, body: '{"fromReference":"aurel"}' })
    expect(noHeader.status).toBe(403)
    const foreign = await app.request('/api/projects', { method: 'POST', headers: { ...H, origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{"fromReference":"aurel"}' })
    expect(foreign.status).toBe(403)
    const notJson = await app.request('/api/projects', { method: 'POST', headers: { ...H, 'content-type': 'text/plain' }, body: '{}' })
    expect(notJson.status).toBe(415)
    expect((await app.request('/api/projects/..%2F..%2Fsecret', { headers: H })).status).toBe(404)
    expect((await app.request('/api/projects/con', { headers: H })).status).toBe(404)
  })

  test('workspace files never land in tracked examples', () => {
    const exampleFiles = readdirSync(join(ROOT, 'examples'), { recursive: true }) as string[]
    expect(exampleFiles.some((f) => f.includes('revisions') || f.includes('current.json'))).toBe(false)
    expect(statSync(join(dir, 'work space')).isDirectory()).toBe(true)
    writeFileSync(join(dir, 'probe.txt'), 'ok')
  })
})
