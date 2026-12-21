// T16: the live edition contract against real FFmpeg and the capture browser.
// One saved revision → an ordinary v1 package and a live edition whose fallback
// is that package byte for byte. Transfer, integrity and every refusal case.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { findBrowser } from '../../src/build/browser.ts'
import { closeCaptureBrowser } from '../../src/build/capture.ts'
import { buildLiveEdition } from '../../src/build/live.ts'
import type { BuildResult } from '../../src/build/pipeline.ts'
import { verifyPackage } from '../../src/build/verify.ts'
import { verifyLivePackage } from '../../src/build/verify-live.ts'
import { checkLiveManifest, type LiveManifest } from '../../src/core/live.ts'
import { resolveTool } from '../../src/server/tools.ts'
import { liveSource } from '../live-fixture.ts'

const ROOT = resolve(import.meta.dir, '../..')
const ffprobeR = await resolveTool('ffprobe')
const ready = !('error' in (await resolveTool('ffmpeg'))) && !('error' in ffprobeR) && !!findBrowser()
const ffprobe = 'error' in ffprobeR ? '' : ffprobeR.path
if (!ready) console.warn('live edition tests SKIPPED: FFmpeg/ffprobe or Edge/Chrome not available')

let dir = ''
let built: BuildResult
const T = 180_000
const sha = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex')
const files = (root: string, rel = ''): string[] =>
  readdirSync(join(root, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(root, rel ? `${rel}/${e.name}` : e.name) : [rel ? `${rel}/${e.name}` : e.name]))

/** A copy of the built edition to damage; returns its folder and a manifest re-writer that re-hashes nothing. */
function copy(name: string) {
  const to = join(dir, 'damaged', name)
  cpSync(built.live!.dir, to, { recursive: true })
  const manifestPath = join(to, 'live-manifest.json')
  const read = () => JSON.parse(readFileSync(manifestPath, 'utf8')) as LiveManifest
  const write = (m: unknown) => writeFileSync(manifestPath, JSON.stringify(m, null, 2))
  /** Re-declare a member after changing it, so only the deeper check can catch the problem. */
  const redeclare = (path: string) => {
    const m = read()
    const f = m.files.find((x) => x.path === path)!
    f.bytes = readFileSync(join(to, path)).byteLength
    f.sha256 = sha(join(to, path))
    if (path === 'fallback/manifest.json') m.fallback.manifestSha256 = f.sha256
    write(m)
  }
  return { to, read, write, redeclare }
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'immersive live test '))
  if (!ready) return
  built = await buildLiveEdition(await liveSource(), { appRoot: ROOT, workspaceRoot: join(dir, 'work space'), mode: 'hybrid', quality: 'draft' })
}, T)
afterAll(async () => {
  await closeCaptureBrowser()
  rmSync(dir, { recursive: true, force: true })
})

describe.skipIf(!ready)('T16 · two editions from one saved revision', () => {
  test('publishes a separate v1 package and a live edition around a byte copy of it', async () => {
    const live = built.live!
    expect(existsSync(built.packageDir)).toBe(true)
    expect(live.dir).toContain(join('work space', 'live'))
    const v1 = await verifyPackage(built.packageDir, { ffprobe })
    expect(v1.errors).toEqual([])
    expect(readdirSync(built.packageDir).sort()).toEqual(['lighting.rgb', 'manifest.json', 'poster.webp', 'video.mp4'])
    for (const f of ['manifest.json', 'video.mp4', 'lighting.rgb', 'poster.webp']) expect(sha(join(live.dir, 'fallback', f))).toBe(sha(join(built.packageDir, f)))
    const report = await verifyLivePackage(live.dir, { ffprobe })
    expect(report.errors).toEqual([])
    expect(report.ok).toBe(true)
  })

  test('the envelope cannot be mistaken for v1 and lists exactly its members', () => {
    const live = built.live!
    const m = JSON.parse(readFileSync(join(live.dir, 'live-manifest.json'), 'utf8')) as LiveManifest
    expect(m.format).toBe('immersive-live')
    expect(m.version).toBe('1.0.0')
    expect(m.edition).toBe('live')
    expect(m.sourceRevision).toBe(3)
    expect(m.fallback.packageId).toBe(built.packageId)
    expect(m.defaultVariant).toBe('gold')
    expect(m.requiredFeatures.sort()).toEqual(['interaction', 'lighting-accent', 'scene-v2'])
    expect(readdirSync(live.dir).sort()).toEqual(['fallback', 'live-manifest.json', 'runtime'])
    expect(files(live.dir).filter((f) => f !== 'live-manifest.json').sort()).toEqual(m.files.map((f) => f.path).sort())
    expect(m.files.map((f) => f.path).sort()).toEqual(
      ['fallback/lighting.rgb', 'fallback/manifest.json', 'fallback/poster.webp', 'fallback/video.mp4', 'runtime/behaviors.json', 'runtime/lighting/accent.json', 'runtime/lighting/blue.rgb', 'runtime/lighting/gold.rgb', 'runtime/scene.json'].sort(),
    )
    // No executable code, Studio state, originals or service files.
    for (const f of files(live.dir)) expect(f).not.toMatch(/\.(js|mjs|ts|html|exe|dll|ps1|bat)$|originals|revisions|current\.json/)
  })

  test('runtime documents are data: scene without behaviors, behaviors with bounded input, accent colours per variant', () => {
    const live = built.live!
    const scene = JSON.parse(readFileSync(join(live.dir, 'runtime/scene.json'), 'utf8'))
    const behaviors = JSON.parse(readFileSync(join(live.dir, 'runtime/behaviors.json'), 'utf8'))
    const accent = JSON.parse(readFileSync(join(live.dir, 'runtime/lighting/accent.json'), 'utf8'))
    expect(scene.campaign.interaction).toBeUndefined()
    expect(behaviors.interaction.variants.map((v: { key: string }) => v.key)).toEqual(['gold', 'blue'])
    expect(behaviors.input).toEqual({ staleMs: 1500, sensorLoss: 'neutral' })
    expect(accent.colors).toEqual({ gold: '#FFC276', blue: '#7FA8FF' })
    expect(accent.maxMix).toBeLessThanOrEqual(0.5)
  })

  test('per-variant base tracks: the default is the approved film track, the other differs and has the same length', () => {
    const live = built.live!
    const gold = readFileSync(join(live.dir, 'runtime/lighting/gold.rgb'))
    const blue = readFileSync(join(live.dir, 'runtime/lighting/blue.rgb'))
    expect(sha(join(live.dir, 'runtime/lighting/gold.rgb'))).toBe(sha(join(live.dir, 'fallback/lighting.rgb')))
    expect(blue.length).toBe(gold.length)
    expect(blue.equals(gold)).toBe(false)
    expect(live.trackSources.blue).toContain('hybrid')
  })

  test('transfers to a different folder and verifies with the workspace removed; no document names a local path', async () => {
    const moved = join(dir, 'transfer target', 'edition')
    cpSync(built.live!.dir, moved, { recursive: true })
    rmSync(join(dir, 'work space'), { recursive: true, force: true })
    const report = await verifyLivePackage(moved, { ffprobe })
    expect(report.errors).toEqual([])
    for (const f of ['live-manifest.json', 'runtime/scene.json', 'runtime/behaviors.json', 'runtime/lighting/accent.json']) {
      const text = readFileSync(join(moved, f), 'utf8')
      expect(text).not.toMatch(/[A-Za-z]:\\\\|[A-Za-z]:\/|\/Users\/|\/home\/|fixtures|work space/)
    }
    built.live!.dir = moved
    built.packageDir = join(moved, 'fallback')
  })

  test('the unchanged v1 reader refuses the outer folder and accepts the fallback on its own', async () => {
    const outer = await verifyPackage(built.live!.dir)
    expect(outer.ok).toBe(false)
    expect(outer.errors.join(' ')).toContain('missing files: manifest.json')
    expect((await verifyPackage(join(built.live!.dir, 'fallback'))).ok).toBe(true)
  })
})

describe.skipIf(!ready)('T16 · refused before activation', () => {
  const refused = async (to: string, pattern: RegExp) => {
    const r = await verifyLivePackage(to)
    expect(r.ok).toBe(false)
    expect(r.errors.join('\n')).toMatch(pattern)
  }

  test('an unsupported major version or an unknown required feature', async () => {
    const a = copy('version')
    a.write({ ...a.read(), version: '2.0.0' })
    await refused(a.to, /unsupported major version 2; this player reads 1\.x/)
    const b = copy('feature')
    b.write({ ...b.read(), requiredFeatures: ['scene-v2', 'gaussian-splats'] })
    await refused(b.to, /requires "gaussian-splats", which this player does not support/)
  })

  test('a missing asset or track', async () => {
    const a = copy('missing')
    rmSync(join(a.to, 'runtime/lighting/blue.rgb'))
    await refused(a.to, /missing files: runtime\/lighting\/blue\.rgb/)
  })

  test('an unexpected file, even one the manifest does not mention', async () => {
    const a = copy('unexpected')
    writeFileSync(join(a.to, 'runtime/assets/run.js'), 'alert(1)')
    await refused(a.to, /unexpected files: runtime\/assets\/run\.js/)
    const b = copy('unexpected-root')
    writeFileSync(join(b.to, 'manifest.json'), '{}')
    await refused(b.to, /unexpected entries in the live edition: manifest\.json/)
  })

  test('a path escape or a member in the wrong place', async () => {
    const a = copy('escape')
    const m = a.read()
    m.files.push({ path: 'runtime/../../evil.glb', type: 'model', bytes: 1, sha256: '0'.repeat(64) })
    a.write(m)
    await refused(a.to, /runtime\/\.\.\/\.\.\/evil\.glb escapes the project directory/)
    const b = copy('placement')
    const n = b.read()
    n.files.find((f) => f.path === 'runtime/scene.json')!.type = 'model'
    b.write(n)
    await refused(b.to, /is not an allowed location for a model member/)
  })

  test('damaged bytes', async () => {
    const a = copy('damaged')
    const p = join(a.to, 'runtime/lighting/blue.rgb')
    const bytes = readFileSync(p)
    bytes[0] = bytes[0]! ^ 0xff
    writeFileSync(p, bytes)
    await refused(a.to, /runtime\/lighting\/blue\.rgb does not match its SHA-256/)
  })

  test('an invalid fallback, even when the outer list is re-declared to match', async () => {
    const a = copy('fallback')
    const p = join(a.to, 'fallback/video.mp4')
    const bytes = readFileSync(p)
    writeFileSync(p, bytes.subarray(0, bytes.length - 100))
    a.redeclare('fallback/video.mp4')
    await refused(a.to, /fallback · video\.mp4 has \d+ bytes; the manifest declares/)
    const b = copy('fallback-light')
    const blue = readFileSync(join(b.to, 'runtime/lighting/blue.rgb'))
    // A self-consistent fallback whose light is not the default variant's approved track.
    const fm = JSON.parse(readFileSync(join(b.to, 'fallback/manifest.json'), 'utf8'))
    writeFileSync(join(b.to, 'fallback/lighting.rgb'), blue)
    fm.files.find((f: { path: string }) => f.path === 'lighting.rgb').sha256 = sha(join(b.to, 'fallback/lighting.rgb'))
    writeFileSync(join(b.to, 'fallback/manifest.json'), JSON.stringify(fm, null, 2))
    b.redeclare('fallback/lighting.rgb')
    b.redeclare('fallback/manifest.json')
    await refused(b.to, /the gold base track is not the fallback's approved track/)
  })

  test('runtime documents that reference unknown ids or carry behaviors in the scene', async () => {
    const a = copy('behaviors')
    const p = join(a.to, 'runtime/behaviors.json')
    const b = JSON.parse(readFileSync(p, 'utf8'))
    b.interaction.subjectId = 'nothing-here'
    writeFileSync(p, JSON.stringify(b))
    a.redeclare('runtime/behaviors.json')
    await refused(a.to, /interaction\.subjectId refers to missing element nothing-here/)
  })

  test('the manifest check alone refuses a mismatched track declaration', () => {
    const m = JSON.parse(readFileSync(join(built.live!.dir, 'live-manifest.json'), 'utf8')) as LiveManifest
    m.lighting.tracks = { gold: m.lighting.tracks.gold! }
    const r = checkLiveManifest(m)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.join(' ')).toMatch(/exactly one base track per variant/)
  })
})
