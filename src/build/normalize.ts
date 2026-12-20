// Flattened video import. A finished MP4 is inspected (local file protocol,
// allowlisted container and codecs, bounded size and duration) and normalized
// to the canvas with an explicit policy: `contain` (letterbox, padding recorded
// so it is never sampled) or `crop` (fill, edges cut). Output: silent CFR H.264
// yuv420p BT.709, like a rendered ad. The decoded output defines the frame count.
import { BT709_TAGS, CancelledError, h264OutputArgs, MediaError, probeVideo, type Quality } from './ffmpeg.ts'

export const MAX_VIDEO_BYTES = 500 * 1024 * 1024
export const MAX_VIDEO_SECONDS = 120
export const MAX_VIDEO_SIDE = 4096
export const ALLOWED_CONTAINERS = ['mov', 'mp4', 'm4a', '3gp', 'mj2']
export const ALLOWED_CODECS = ['h264', 'hevc', 'vp9', 'av1', 'mpeg4', 'prores']

export type Fit = 'contain' | 'crop'
export type Canvas = { width: number; height: number }

export type NormalizeResult = {
  canvas: Canvas
  fps: number
  frameCount: number
  seconds: number
  /** Normalized [x, y, w, h] of the real picture inside the canvas. */
  activeRect: [number, number, number, number]
  original: { width: number; height: number; seconds: number; codec: string }
}

export function canvasFor(width: number, height: number): Canvas {
  return height >= width ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 }
}

/** The picture area after a contain fit, matching FFmpeg's even-dimension rounding. */
export function containRect(src: { width: number; height: number }, canvas: Canvas): [number, number, number, number] {
  const scale = Math.min(canvas.width / src.width, canvas.height / src.height)
  const w = Math.min(canvas.width, 2 * Math.round((src.width * scale) / 2))
  const h = Math.min(canvas.height, 2 * Math.round((src.height * scale) / 2))
  const x = Math.floor((canvas.width - w) / 2)
  const y = Math.floor((canvas.height - h) / 2)
  // Shrink by one pixel on padded sides so resampling never leaks padding into a sample.
  const insetX = w < canvas.width ? 1 : 0
  const insetY = h < canvas.height ? 1 : 0
  return [(x + insetX) / canvas.width, (y + insetY) / canvas.height, (w - 2 * insetX) / canvas.width, (h - 2 * insetY) / canvas.height]
}

export async function normalizeVideo(
  tools: { ffmpeg: string; ffprobe: string },
  input: string,
  output: string,
  opts: { fit: Fit; canvas?: Canvas; fps?: number; quality?: Quality; signal?: AbortSignal; onProgress?: (fraction: number) => void },
): Promise<NormalizeResult> {
  let src
  try {
    src = await probeVideo(tools.ffprobe, input, opts.signal ? { signal: opts.signal } : {})
  } catch (error) {
    throw new MediaError('The file is damaged or is not a video ffprobe can read', error instanceof MediaError ? error.detail : String(error))
  }
  if (!src.format.split(',').some((f) => ALLOWED_CONTAINERS.includes(f))) throw new MediaError(`Unsupported container ${src.format}; import an MP4 or MOV file`)
  if (!ALLOWED_CODECS.includes(src.codec)) throw new MediaError(`Unsupported video codec ${src.codec}`)
  if (!(src.width > 0 && src.height > 0) || src.width > MAX_VIDEO_SIDE || src.height > MAX_VIDEO_SIDE) throw new MediaError(`Video size ${src.width}×${src.height} is outside 1–${MAX_VIDEO_SIDE} px`)
  if (!(src.seconds > 0) || src.seconds > MAX_VIDEO_SECONDS) throw new MediaError(`Video duration ${src.seconds.toFixed(2)} s is outside 0–${MAX_VIDEO_SECONDS} s`)

  const canvas = opts.canvas ?? canvasFor(src.width, src.height)
  const fps = opts.fps ?? 30
  const { width: W, height: H } = canvas
  const scale = 'flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv'
  const fit =
    opts.fit === 'contain'
      ? `scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2:${scale},pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`
      : `scale=${W}:${H}:force_original_aspect_ratio=increase:${scale},crop=${W}:${H}`
  const filter = `fps=${fps},${fit},setsar=1,format=yuv420p,${BT709_TAGS}`
  const expectedFrames = Math.max(1, Math.round(src.seconds * fps))
  const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file', '-i', input, '-map', '0:v:0', '-vf', filter, ...h264OutputArgs(opts.quality ?? 'final', fps), '-progress', 'pipe:1', '-y', output]
  try {
    // Progress is reported on stdout; parse it as it streams.
    const { spawn } = await import('node:child_process')
    await new Promise<void>((resolve, reject) => {
      const child = spawn(tools.ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      const onAbort = () => child.kill('SIGKILL')
      opts.signal?.addEventListener('abort', onAbort, { once: true })
      let err = ''
      child.stderr.on('data', (c: Buffer) => (err = (err + c.toString()).slice(-4000)))
      child.stdout.on('data', (c: Buffer) => {
        const m = c.toString().match(/frame=(\d+)/g)
        if (m) opts.onProgress?.(Math.min(1, Number(m.at(-1)!.slice(6)) / expectedFrames))
      })
      child.once('error', reject)
      child.once('close', (code) => {
        opts.signal?.removeEventListener('abort', onAbort)
        if (opts.signal?.aborted) reject(new CancelledError())
        else if (code === 0) resolve()
        else reject(new MediaError('The video could not be decoded and normalized', err.trim()))
      })
    })
  } catch (error) {
    if (opts.signal?.aborted) throw error
    throw error instanceof MediaError ? error : new MediaError('Normalization failed', String(error))
  }
  const out = await probeVideo(tools.ffprobe, output, { countFrames: true, ...(opts.signal ? { signal: opts.signal } : {}) })
  if (!out.frames || out.width !== W || out.height !== H || out.audioStreams !== 0 || Math.abs(out.startTime) > 1e-6) {
    throw new MediaError(`Normalized output is not as expected (${out.width}×${out.height}, ${out.frames} frames, start ${out.startTime})`)
  }

  return {
    canvas,
    fps,
    frameCount: out.frames,
    seconds: out.frames / fps,
    activeRect: opts.fit === 'contain' ? containRect(src, canvas) : [0, 0, 1, 1],
    original: { width: src.width, height: src.height, seconds: src.seconds, codec: src.codec },
  }
}

/** Source documents for a new flattened project around a normalized video asset. */
export function flattenedDocuments(o: {
  id: string
  title: string
  assetId: string
  path: string
  credit: string
  fit: Fit
  originalName: string
  result: NormalizeResult
}) {
  const { canvas, fps, frameCount, activeRect, original } = o.result
  const portrait = canvas.height >= canvas.width
  return {
    campaign: {
      format: 'immersive-source',
      version: '1.0.0',
      id: o.id,
      revision: 1,
      title: o.title,
      kind: 'flattened',
      canvas: { ...canvas, colorSpace: 'srgb' },
      fps,
      frameCount,
      loop: true,
      seed: 0,
      markers: {},
      scene: 'scene.json',
      lighting: 'cues.json',
      palette: {},
      assets: [{ id: o.assetId, path: o.path, mediaType: 'video/mp4', credit: o.credit, width: canvas.width, height: canvas.height }],
      video: { assetId: o.assetId, fit: o.fit, activeRect, original: { name: o.originalName.slice(0, 200), width: original.width, height: original.height, seconds: original.seconds } },
    },
    scene: { elements: [] },
    cues: { role: 'environmentalLighting', mode: 'hybrid', layout: portrait ? [18, 32, 18, 32] : [32, 18, 32, 18], baseColor: '#000000', sampleDepth: 0.04, cues: [] },
  }
}
