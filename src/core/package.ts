// Compiled playback package v1 (docs/AD_FORMAT.md). A published directory holds
// exactly manifest.json, video.mp4, lighting.rgb and poster.webp. Pure: callers
// supply the parsed manifest and observed file facts.
import { z } from 'zod'

export const PACKAGE_FORMAT = 'immersive-ad'
export const PACKAGE_FORMAT_VERSION = '1.0.0'
export const SUPPORTED_PACKAGE_MAJOR = 1
export const PACKAGE_MEMBERS = ['video.mp4', 'lighting.rgb', 'poster.webp'] as const
export type PackageMember = (typeof PACKAGE_MEMBERS)[number]
export const PACKAGE_FILES = ['manifest.json', ...PACKAGE_MEMBERS] as const

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,127}$/)
const positiveInt = z.number().int().positive()

export const manifestSchema = z.strictObject({
  format: z.literal(PACKAGE_FORMAT),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  mode: z.literal('prerendered'),
  packageId: id,
  sourceId: id,
  sourceRevision: positiveInt,
  sourceKind: z.enum(['layered', 'flattened']),
  title: z.string().min(1).max(120),
  builderVersion: z.string().min(1).max(300),
  builtAt: z.string().datetime(),
  video: z.strictObject({
    path: z.literal('video.mp4'),
    codec: z.literal('h264'),
    width: positiveInt,
    height: positiveInt,
    fps: positiveInt,
    frameCount: positiveInt,
    loop: z.boolean(),
    firstPts: z.literal(0),
    pixelFormat: z.literal('yuv420p'),
    audio: z.literal('none'),
    color: z.strictObject({ matrix: z.literal('bt709'), primaries: z.literal('bt709'), transfer: z.literal('bt709'), range: z.literal('limited') }),
  }),
  lighting: z.strictObject({
    path: z.literal('lighting.rgb'),
    mode: z.enum(['ambient', 'cinematic', 'hybrid']),
    encoding: z.literal('rgb8'),
    order: z.literal('frame-major'),
    traversal: z.literal('clockwise-from-top-left'),
    edges: z.tuple([positiveInt, positiveInt, positiveInt, positiveInt]),
    frames: positiveInt,
    zonesPerFrame: positiveInt,
  }),
  poster: z.strictObject({ path: z.literal('poster.webp'), frame: z.number().int().min(0) }),
  files: z.array(z.strictObject({ path: z.enum(PACKAGE_MEMBERS), bytes: z.number().int().min(0), sha256: z.string().regex(/^[0-9a-f]{64}$/) })).length(3),
})
export type Manifest = z.infer<typeof manifestSchema>

export type ManifestCheck = { ok: true; manifest: Manifest } | { ok: false; errors: string[] }

/** Structural and internal-consistency checks. File bytes, hashes and media are verified by the caller. */
export function checkManifest(raw: unknown): ManifestCheck {
  const errors: string[] = []
  if (raw && typeof raw === 'object' && 'version' in raw && typeof (raw as { version: unknown }).version === 'string') {
    const major = Number((raw as { version: string }).version.split('.')[0])
    if (major !== SUPPORTED_PACKAGE_MAJOR) return { ok: false, errors: [`manifest.json · version has unsupported major version ${major}; this player reads ${SUPPORTED_PACKAGE_MAJOR}.x`] }
  }
  if (raw && typeof raw === 'object' && (raw as { mode?: unknown }).mode !== undefined && (raw as { mode?: unknown }).mode !== 'prerendered') {
    return { ok: false, errors: [`manifest.json · mode ${JSON.stringify((raw as { mode: unknown }).mode)} is not supported by this player (only prerendered)`] }
  }
  const parsed = manifestSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `manifest.json · ${i.path.join('.') || '(document)'} ${i.message.charAt(0).toLowerCase()}${i.message.slice(1)}`) }
  const m = parsed.data
  const zones = m.lighting.edges.reduce((a, b) => a + b, 0)
  if (m.lighting.zonesPerFrame !== zones) errors.push(`manifest.json · lighting.zonesPerFrame is ${m.lighting.zonesPerFrame}, but the edges sum to ${zones}`)
  if (m.lighting.frames !== m.video.frameCount) errors.push(`manifest.json · lighting.frames (${m.lighting.frames}) must equal video.frameCount (${m.video.frameCount})`)
  if (m.poster.frame >= m.video.frameCount) errors.push('manifest.json · poster.frame is outside the video')
  const paths = m.files.map((f) => f.path).sort()
  if (paths.join() !== [...PACKAGE_MEMBERS].sort().join()) errors.push(`manifest.json · files must list ${PACKAGE_MEMBERS.join(', ')} exactly once each`)
  const light = m.files.find((f) => f.path === 'lighting.rgb')
  const expected = m.lighting.frames * zones * 3
  if (light && light.bytes !== expected) errors.push(`manifest.json · lighting.rgb is declared as ${light.bytes} bytes; ${m.lighting.frames} frames × ${zones} zones × 3 = ${expected}`)
  return errors.length ? { ok: false, errors } : { ok: true, manifest: m }
}
