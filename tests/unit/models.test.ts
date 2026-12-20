// T14: GLB intake policy against the two kit models and crafted bad files.
import { describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MODEL_BUDGET, inspectModel } from '../../src/server/models.ts'

const KIT = resolve(import.meta.dir, '../../PostM5')
const inventory = JSON.parse(readFileSync(resolve(KIT, 'examples/model-inventory.json'), 'utf8')) as {
  path: string
  sha256: string
  bytes: number
  triangles: number
  primitives: number
  materials: number
  vertices: number
  boundsMm: { min: number[]; max: number[] }
}[]
const gold = new Uint8Array(readFileSync(resolve(KIT, 'models/aurel-gold.glb')))

/** Rebuild a GLB with an edited JSON chunk (binary chunk unchanged). */
function withJson(bytes: Uint8Array, edit: (j: Record<string, any>) => void): Uint8Array {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const jsonLen = dv.getUint32(12, true)
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen)))
  edit(json)
  let text = JSON.stringify(json)
  while (text.length % 4) text += ' '
  const jsonBytes = new TextEncoder().encode(text)
  const rest = bytes.subarray(20 + jsonLen)
  const out = new Uint8Array(20 + jsonBytes.length + rest.length)
  const o = new DataView(out.buffer)
  out.set(bytes.subarray(0, 12))
  o.setUint32(8, out.length, true)
  o.setUint32(12, jsonBytes.length, true)
  o.setUint32(16, 0x4e4f534a, true)
  out.set(jsonBytes, 20)
  out.set(rest, 20 + jsonBytes.length)
  return out
}

describe('kit models pass and are measured like the inventory says', () => {
  for (const entry of inventory) {
    test(entry.path, () => {
      const bytes = new Uint8Array(readFileSync(resolve(KIT, entry.path)))
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry.sha256)
      const report = inspectModel(bytes)
      if (!report.ok) throw new Error(report.errors.join('\n'))
      expect(report.stats).toMatchObject({ bytes: entry.bytes, triangles: entry.triangles, primitives: entry.primitives, materials: entry.materials, vertices: entry.vertices, textures: 0 })
      for (let k = 0; k < 3; k++) {
        expect(report.stats.bounds.min[k]! * 1000).toBeCloseTo(entry.boundsMm.min[k]!, 1)
        expect(report.stats.bounds.max[k]! * 1000).toBeCloseTo(entry.boundsMm.max[k]!, 1)
      }
      expect(report.warnings).toEqual([]) // base at y = 0, centred, metres
    })
  }
})

describe('unsafe or unsupported files are refused with the exact condition', () => {
  const refuse = (bytes: Uint8Array, status: number, match: RegExp) => {
    const report = inspectModel(bytes)
    expect(report.ok).toBe(false)
    if (report.ok) return
    expect(report.status as number).toBe(status)
    expect(report.errors.join('\n')).toMatch(match)
  }
  test('wrong header (a PNG renamed .glb)', () => refuse(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...new Array(40).fill(0)]), 415, /glTF binary magic/))
  test('container version 1', () => {
    const b = gold.slice()
    new DataView(b.buffer).setUint32(4, 1, true)
    refuse(b, 415, /version 1/)
  })
  test('truncated file', () => refuse(gold.slice(0, gold.length - 100), 422, /truncated/))
  test('oversized file', () => {
    const b = new Uint8Array(MODEL_BUDGET.bytes + 1)
    refuse(b, 413, /studio limit is 10 MiB/)
  })
  test('external buffer URI', () => refuse(withJson(gold, (j) => (j.buffers[0].uri = 'https://cdn.example.com/bottle.bin')), 422, /buffers\[0\]\.uri references an external/))
  test('external image URI', () => refuse(withJson(gold, (j) => (j.images = [{ uri: 'label.png' }])), 422, /images\[0\]\.uri/))
  test('required extension (decoder-dependent compression)', () =>
    refuse(withJson(gold, (j) => ((j.extensionsRequired = ['KHR_draco_mesh_compression']), (j.extensionsUsed = ['KHR_draco_mesh_compression']))), 422, /requires extension KHR_draco_mesh_compression/))
  test('unsupported used extension (transmission glass)', () => refuse(withJson(gold, (j) => (j.extensionsUsed = ['KHR_materials_transmission'])), 422, /KHR_materials_transmission is outside the supported profile/))
  test('transparent BLEND material', () => refuse(withJson(gold, (j) => (j.materials[0].alphaMode = 'BLEND')), 422, /alphaMode BLEND; transparent glass is deferred/))
  test('animation clips and skins', () => {
    refuse(withJson(gold, (j) => (j.animations = [{ channels: [], samplers: [] }])), 422, /animation clips/)
    refuse(withJson(gold, (j) => (j.skins = [{ joints: [0] }])), 422, /skins/)
  })
  test('script or URL in extras', () => refuse(withJson(gold, (j) => (j.nodes[0].extras = { onload: 'javascript:alert(1)' })), 422, /script reference/))
  test('accessor reading past its buffer view', () => refuse(withJson(gold, (j) => (j.accessors[0].count = j.accessors[0].count * 50)), 422, /reads past the end/))
  test('node cycle', () => refuse(withJson(gold, (j) => ((j.nodes[0].children = [1]), (j.nodes[1].children = [0]))), 422, /cycle/))
  test('triangle budget', () => {
    const report = inspectModel(withJson(gold, (j) => (j.accessors[j.meshes[0].primitives[0].indices].count = 300_003)))
    expect(report.ok).toBe(false)
  })
  test('descriptive metadata may cite a URL (never resolved)', () => {
    expect(inspectModel(withJson(gold, (j) => (j.asset.copyright = 'See https://example.com/license'))).ok).toBe(true)
  })
})
