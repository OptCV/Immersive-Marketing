// T12 compatibility fixture: a v1 package built by the unchanged M5 code
// (tests/fixtures/v1-package-m5, byte-exact) must keep verifying and must
// install and activate in the current player. M6 adds no package members.
import { afterAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { verifyPackage } from '../../src/build/verify.ts'
import { PlayerStore } from '../../src/server/player-store.ts'

const FIXTURE = resolve(import.meta.dir, '../fixtures/v1-package-m5')
const dir = mkdtempSync(join(tmpdir(), 'compat v1 '))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('M5 v1 package fixture', () => {
  test('has exactly the four v1 members and verifies with the current reader', async () => {
    expect(readdirSync(FIXTURE).sort()).toEqual(['lighting.rgb', 'manifest.json', 'poster.webp', 'video.mp4'])
    const report = await verifyPackage(FIXTURE)
    expect(report.errors).toEqual([])
    expect(report.ok).toBe(true)
    expect(report.manifest?.version).toBe('1.0.0')
  })

  test('installs and activates in the current player from a moved copy', async () => {
    const moved = join(dir, 'transfer', 'pkg')
    cpSync(FIXTURE, moved, { recursive: true })
    const store = new PlayerStore(join(dir, 'player'))
    await store.init()
    const id = await store.install(moved)
    const manifest = await store.activate(id)
    expect(manifest.sourceId).toBe('mini-aurel')
    expect(manifest.video.frameCount).toBe(30)
  })
})
