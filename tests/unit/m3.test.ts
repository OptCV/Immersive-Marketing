import { describe, expect, test } from 'bun:test'
import { checkManifest } from '../../src/core/package.ts'
import { evaluateScene } from '../../src/core/evaluate.ts'
import { loadProjectOrThrow } from '../../src/core/validate.ts'
import { sampleAmbient, smoothAmbient, zoneRects } from '../../src/lighting/ambient.ts'
import { compileTrack, evaluateCinematicLinear } from '../../src/lighting/cues.ts'
import { containRect, flattenedDocuments } from '../../src/build/normalize.ts'
import { defaultPosterFrame, proofFrames } from '../../src/build/pipeline.ts'
import { aurel } from '../fixtures.ts'

const layout = [2, 3, 2, 3] as const

function image(w: number, h: number, fill: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8Array(w * h * 3)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(fill(x, y), (y * w + x) * 3)
  return { width: w, height: h, channels: 3 as const, data }
}

describe('ambient sampling', () => {
  test('zone rectangles follow the clockwise traversal from the upper left', () => {
    const r = zoneRects(100, 200, { layout, depth: 0.1 })
    expect(r[0]).toEqual({ x0: 0, x1: 50, y0: 0, y1: 20 }) // top, left half
    expect(r[1]!.x0).toBe(50) // top runs left → right
    expect(r[2]).toMatchObject({ x0: 90, x1: 100, y0: 0 }) // right edge starts at the top
    expect(r[5]).toMatchObject({ x0: 50, x1: 100, y0: 180 }) // bottom starts at the right
    expect(r[7]!.y0).toBeGreaterThan(r[9]!.y0) // left runs bottom → top
  })

  test('black stays black, a single hot pixel is ignored, colors average in linear light', () => {
    expect([...sampleAmbient(image(60, 60, () => [0, 0, 0]), { layout, depth: 0.1, step: 1 })].every((v) => v === 0)).toBe(true)
    const hot = sampleAmbient(image(60, 60, (x, y) => (x === 5 && y === 2 ? [255, 255, 255] : [20, 20, 20])), { layout, depth: 0.1, step: 1 })
    const flat = sampleAmbient(image(60, 60, () => [20, 20, 20]), { layout, depth: 0.1, step: 1 })
    expect(hot[0]).toBeCloseTo(flat[0]!, 6)
    // Half black, half white in linear light is 0.5, not the sRGB midpoint.
    const half = sampleAmbient(image(60, 60, (_x, y) => (y % 2 ? [255, 255, 255] : [0, 0, 0])), { layout, depth: 0.5, step: 1, trim: 0 })
    expect(half[0]).toBeCloseTo(0.5, 2)
  })

  test('padding outside the active image is never sampled', () => {
    // Letterboxed: black bars top and bottom, red picture in the middle.
    const img = image(60, 120, (_x, y) => (y < 30 || y >= 90 ? [0, 0, 0] : [220, 20, 20]))
    const withRect = sampleAmbient(img, { layout, depth: 0.04, step: 1, activeRect: [0, 0.25, 1, 0.5] })
    const without = sampleAmbient(img, { layout, depth: 0.04, step: 1 })
    expect(withRect[0]).toBeGreaterThan(0.5) // top zone is red
    expect(without[0]).toBe(0) // would have sampled the black bar
  })

  test('smoothing is (1,2,1)/4, wraps at the loop, clamps otherwise, and is seek-independent', () => {
    const frames = [0, 4, 8, 4].map((v) => Float32Array.of(v))
    expect(smoothAmbient(frames, true).map((f) => f[0])).toEqual([2, 4, 6, 4])
    expect(smoothAmbient(frames, false).map((f) => f[0])).toEqual([1, 4, 6, 5])
    expect(smoothAmbient(frames, true)).toEqual(smoothAmbient(frames, true))
  })
})

describe('lighting modes', () => {
  const p = aurel()
  const ctx = { markers: p.markers, frameCount: 360, loop: true }
  const ambient = Array.from({ length: 360 }, (_, f) => new Float32Array(300).fill(f === 180 ? 0.2 : 0.01))

  test('hybrid starts from ambient, cinematic from the base color; the same cue math applies', () => {
    const hybrid = compileTrack(p.lighting, ctx, 'hybrid', ambient)
    const cine = compileTrack(p.lighting, ctx, 'cinematic')
    const amb = compileTrack(p.lighting, ctx, 'ambient', ambient)
    expect(hybrid.byteLength).toBe(108_000)
    expect(cine).toEqual(compileTrack(p.lighting, ctx, 'cinematic'))
    // A zone with no active cue shows ambient in hybrid and the base color in cinematic.
    const left = (68 + 10) * 3
    expect(hybrid[180 * 300 + left]).toBe(amb[180 * 300 + left])
    expect(cine[180 * 300 + left]).not.toBe(hybrid[180 * 300 + left])
    // At the peak the bloom still dominates the right edge in hybrid.
    const right = (18 + 16) * 3
    expect(evaluateCinematicLinear(p.lighting, 180, ctx, p.lighting.layout, ambient[180])[right / 1]!).toBeGreaterThan(0.5)
    expect(() => compileTrack(p.lighting, ctx, 'hybrid')).toThrow('hybrid lighting needs 360 ambient samples')
  })

  test('proof frames and poster default match the AUREL review moments', () => {
    expect(proofFrames(360)).toEqual([0, 120, 180, 255, 359])
    expect(defaultPosterFrame(360)).toBe(255)
    expect(proofFrames(30)).toEqual([0, 10, 15, 21, 29])
  })
})

describe('package manifest contract', () => {
  const sha = 'a'.repeat(64)
  const valid = {
    format: 'immersive-ad',
    version: '1.0.0',
    mode: 'prerendered',
    packageId: 'aurel-golden-r1-hybrid-x',
    sourceId: 'aurel-golden',
    sourceRevision: 1,
    sourceKind: 'layered',
    title: 'AUREL · Golden Hour',
    builderVersion: 'test',
    builtAt: '2026-12-20T00:00:00.000Z',
    video: { path: 'video.mp4', codec: 'h264', width: 1080, height: 1920, fps: 30, frameCount: 360, loop: true, firstPts: 0, pixelFormat: 'yuv420p', audio: 'none', color: { matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', range: 'limited' } },
    lighting: { path: 'lighting.rgb', mode: 'hybrid', encoding: 'rgb8', order: 'frame-major', traversal: 'clockwise-from-top-left', edges: [18, 32, 18, 32], frames: 360, zonesPerFrame: 100 },
    poster: { path: 'poster.webp', frame: 255 },
    files: [
      { path: 'video.mp4', bytes: 1000, sha256: sha },
      { path: 'lighting.rgb', bytes: 108_000, sha256: sha },
      { path: 'poster.webp', bytes: 10, sha256: sha },
    ],
  }
  test('the reference shape is accepted: 360 frames, 108,000 lighting bytes, three payloads', () => {
    expect(checkManifest(valid).ok).toBe(true)
  })
  test('inconsistent or unknown manifests are rejected', () => {
    const bad = (patch: object) => {
      const r = checkManifest({ ...valid, ...patch })
      return r.ok ? [] : r.errors
    }
    expect(bad({ files: valid.files.map((f) => (f.path === 'lighting.rgb' ? { ...f, bytes: 107_999 } : f)) })[0]).toContain('360 frames × 100 zones × 3 = 108000')
    expect(bad({ lighting: { ...valid.lighting, frames: 359 } })[0]).toContain('must equal video.frameCount')
    expect(bad({ version: '2.0.0' })[0]).toContain('unsupported major version 2')
    expect(bad({ mode: 'realtime' })[0]).toContain('not supported')
    expect(bad({ files: valid.files.slice(0, 2) })[0]).toContain('files')
    expect(bad({ controller: '192.168.1.10' })[0]).toContain('controller')
  })
})

describe('flattened sources', () => {
  test('contain fit records the letterboxed picture area', () => {
    const [x, y, w, h] = containRect({ width: 640, height: 360 }, { width: 1080, height: 1920 })
    expect(x).toBe(0)
    expect(w).toBe(1)
    expect(y * 1920).toBeCloseTo((1920 - 608) / 2 + 1, 0)
    expect(h * 1920).toBeCloseTo(608 - 2, 0)
  })

  test('a flattened project validates and evaluates to one video op, with no layers', () => {
    const docs = flattenedDocuments({
      id: 'clip',
      title: 'Clip',
      assetId: 'video-1',
      path: 'assets/video-1.mp4',
      credit: 'test',
      fit: 'contain',
      originalName: 'clip.mp4',
      result: { canvas: { width: 1080, height: 1920 }, fps: 30, frameCount: 60, seconds: 2, activeRect: [0, 0.34, 1, 0.32], original: { width: 640, height: 360, seconds: 2, codec: 'h264' } },
    })
    const p = loadProjectOrThrow(docs)
    expect(p.elements).toEqual([])
    const scene = evaluateScene(p, 70)
    expect(scene.frame).toBe(10) // loops at the decoded frame count
    expect(scene.ops).toHaveLength(1)
    expect(scene.ops[0]).toMatchObject({ type: 'video', frame: 10, rect: { x: 0, y: 0, w: 1080, h: 1920 } })
  })
})
