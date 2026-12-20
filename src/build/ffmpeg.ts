// FFmpeg / ffprobe process helpers for the trusted local builder. Arguments are
// passed as arrays (no shell), inputs are restricted to the local file protocol,
// and every process is killed when its AbortSignal fires.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'

export type Quality = 'final' | 'draft'

/** Encoder settings are part of the video cache key and the build provenance. */
export function encoderSettings(quality: Quality) {
  return {
    codec: 'libx264',
    preset: quality === 'final' ? 'medium' : 'veryfast',
    crf: quality === 'final' ? 18 : 23,
    gop: 30,
    bframes: 0,
    pixelFormat: 'yuv420p',
    color: 'bt709/limited',
  }
}

/** Output options shared by capture encoding and flattened normalization: silent CFR H.264, BT.709 limited, bit-exact muxing. */
export function h264OutputArgs(quality: Quality, fps: number): string[] {
  const s = encoderSettings(quality)
  return [
    '-an',
    '-sn',
    '-dn',
    '-c:v', s.codec,
    '-preset', s.preset,
    '-crf', String(s.crf),
    '-pix_fmt', 'yuv420p',
    '-bf', String(s.bframes),
    '-g', String(s.gop),
    '-keyint_min', String(s.gop),
    '-sc_threshold', '0',
    '-colorspace', 'bt709',
    '-color_primaries', 'bt709',
    '-color_trc', 'bt709',
    '-color_range', 'tv',
    '-r', String(fps),
    '-fps_mode', 'cfr',
    '-movflags', '+faststart',
    '-map_metadata', '-1',
    '-fflags', '+bitexact',
    '-flags:v', '+bitexact',
  ]
}

/** Frame color properties, so the encoder writes complete BT.709 VUI (matrix, primaries, transfer, limited range). */
export const BT709_TAGS = 'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv'

export class MediaError extends Error {
  constructor(
    message: string,
    readonly detail = '',
  ) {
    super(message)
  }
}

export class CancelledError extends Error {
  constructor() {
    super('The job was cancelled.')
  }
}

function launch(path: string, args: string[], signal?: AbortSignal): ChildProcessWithoutNullStreams {
  if (signal?.aborted) throw new CancelledError()
  const child = spawn(path, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  const onAbort = () => child.kill('SIGKILL')
  signal?.addEventListener('abort', onAbort, { once: true })
  child.once('exit', () => signal?.removeEventListener('abort', onAbort))
  return child
}

function collectTail(child: ChildProcessWithoutNullStreams, limit = 4000): () => string {
  let tail = ''
  child.stderr.on('data', (chunk: Buffer) => {
    tail = (tail + chunk.toString('utf8')).slice(-limit)
  })
  return () => tail.trim()
}

function exitPromise(child: ChildProcessWithoutNullStreams): Promise<number> {
  return new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) => resolve(code ?? -1))
  })
}

/** Run to completion; resolves stdout. Throws MediaError with the stderr tail on failure. */
export async function run(path: string, args: string[], opts: { signal?: AbortSignal; what: string }): Promise<Buffer> {
  const child = launch(path, args, opts.signal)
  child.stdin.end()
  const tail = collectTail(child)
  const chunks: Buffer[] = []
  child.stdout.on('data', (c: Buffer) => chunks.push(c))
  const code = await exitPromise(child)
  if (opts.signal?.aborted) throw new CancelledError()
  if (code !== 0) throw new MediaError(`${opts.what} failed`, tail())
  return Buffer.concat(chunks)
}

// ---------------------------------------------------------------- encode

/**
 * Streams raw RGBA frames into FFmpeg with backpressure: each frame is flushed
 * to the pipe before the next is accepted, so at most one frame is buffered.
 * Uses Bun's native process API: under Bun on Windows the Node-compatible stdin
 * pipe was observed to end or stall mid-stream after many child processes.
 */
export class RawVideoEncoder {
  private proc: ReturnType<typeof Bun.spawn>
  private stdin: import('bun').FileSink
  private stderrTail = ''
  private stderrDone: Promise<void>
  private onAbort = () => this.kill()
  readonly frameBytes: number
  written = 0

  constructor(
    ffmpeg: string,
    readonly opts: { width: number; height: number; fps: number; quality: Quality; outPath: string; signal?: AbortSignal },
  ) {
    if (opts.signal?.aborted) throw new CancelledError()
    this.frameBytes = opts.width * opts.height * 4
    const args = [
      '-hide_banner',
      '-loglevel', 'error',
      '-f', 'rawvideo',
      '-pix_fmt', 'rgba',
      '-s', `${opts.width}x${opts.height}`,
      '-framerate', String(opts.fps),
      '-i', 'pipe:0',
      '-vf', `scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p,${BT709_TAGS}`,
      ...h264OutputArgs(opts.quality, opts.fps),
      '-y', opts.outPath,
    ]
    const proc = Bun.spawn([ffmpeg, ...args], { stdin: 'pipe', stdout: 'ignore', stderr: 'pipe', windowsHide: true })
    this.proc = proc
    this.stdin = proc.stdin as import('bun').FileSink
    this.stderrDone = (async () => {
      const decoder = new TextDecoder()
      for await (const chunk of proc.stderr as ReadableStream<Uint8Array>) this.stderrTail = (this.stderrTail + decoder.decode(chunk)).slice(-4000)
    })().catch(() => undefined)
    opts.signal?.addEventListener('abort', this.onAbort, { once: true })
  }

  async write(frame: Uint8Array): Promise<void> {
    if (frame.byteLength !== this.frameBytes) throw new MediaError(`frame ${this.written} has ${frame.byteLength} bytes; expected ${this.frameBytes}`)
    if (this.opts.signal?.aborted) throw new CancelledError()
    if (this.proc.exitCode !== null) {
      await this.stderrDone
      throw new MediaError(`The encoder stopped while receiving frames (exit ${this.proc.exitCode}, after ${this.written} frames)`, this.stderrTail.trim())
    }
    try {
      this.stdin.write(frame)
      await this.stdin.flush()
    } catch (error) {
      await this.stderrDone
      throw new MediaError(`The encoder stopped while receiving frames (after ${this.written} frames): ${(error as Error).message}`, this.stderrTail.trim())
    }
    this.written++
  }

  async finish(): Promise<void> {
    await this.stdin.end()
    const code = await this.proc.exited
    await this.stderrDone
    this.opts.signal?.removeEventListener('abort', this.onAbort)
    if (this.opts.signal?.aborted) throw new CancelledError()
    if (code !== 0) throw new MediaError('Encoding failed', this.stderrTail.trim())
  }

  kill(): void {
    this.proc.kill(9)
  }
}

// ---------------------------------------------------------------- decode

/** Decode a video to RGB24 frames (BT.709 limited → full-range sRGB), one at a time. */
export async function* decodeFrames(ffmpeg: string, input: string, opts: { width: number; height: number; signal?: AbortSignal }): AsyncGenerator<Uint8Array> {
  const frameBytes = opts.width * opts.height * 3
  const child = launch(
    ffmpeg,
    [
      '-nostdin',
      '-hide_banner',
      '-loglevel', 'error',
      '-protocol_whitelist', 'file',
      '-i', input,
      '-map', '0:v:0',
      '-vf', 'scale=in_color_matrix=bt709:in_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=rgb24',
      '-f', 'rawvideo',
      '-pix_fmt', 'rgb24',
      'pipe:1',
    ],
    opts.signal,
  )
  child.stdin.end()
  const tail = collectTail(child)
  const exit = exitPromise(child)
  let frame = Buffer.allocUnsafe(frameBytes)
  let filled = 0
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      let offset = 0
      while (offset < chunk.length) {
        const n = Math.min(frameBytes - filled, chunk.length - offset)
        chunk.copy(frame, filled, offset, offset + n)
        filled += n
        offset += n
        if (filled === frameBytes) {
          yield new Uint8Array(frame.buffer, frame.byteOffset, frameBytes)
          frame = Buffer.allocUnsafe(frameBytes)
          filled = 0
        }
      }
    }
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL')
  }
  const code = await exit
  if (opts.signal?.aborted) throw new CancelledError()
  if (code !== 0) throw new MediaError('Decoding failed', tail())
  if (filled !== 0) throw new MediaError('The decoded video ended with a partial frame')
}

// ---------------------------------------------------------------- probe

export type VideoProbe = {
  format: string
  codec: string
  width: number
  height: number
  pixelFormat: string
  fps: number
  avgFps: number
  timeBase: string
  startTime: number
  frames: number | null
  seconds: number
  audioStreams: number
  color: { matrix?: string; primaries?: string; transfer?: string; range?: string }
}

const ratio = (r: string | undefined) => {
  const [a, b] = (r ?? '0/1').split('/').map(Number)
  return b ? a! / b : 0
}

export async function probeVideo(ffprobe: string, file: string, opts: { countFrames?: boolean; signal?: AbortSignal } = {}): Promise<VideoProbe> {
  const out = await run(
    ffprobe,
    ['-v', 'error', '-protocol_whitelist', 'file', ...(opts.countFrames ? ['-count_frames'] : []), '-show_streams', '-show_format', '-of', 'json', file],
    { what: 'Inspecting the video with ffprobe', ...(opts.signal ? { signal: opts.signal } : {}) },
  )
  const json = JSON.parse(out.toString('utf8')) as { streams?: Record<string, string>[]; format?: Record<string, string> }
  const streams = json.streams ?? []
  const v = streams.find((s) => s.codec_type === 'video')
  if (!v) throw new MediaError('The file contains no video stream')
  return {
    format: json.format?.format_name ?? '',
    codec: v.codec_name ?? '',
    width: Number(v.width),
    height: Number(v.height),
    pixelFormat: v.pix_fmt ?? '',
    fps: ratio(v.r_frame_rate),
    avgFps: ratio(v.avg_frame_rate),
    timeBase: v.time_base ?? '',
    startTime: Number(v.start_time ?? json.format?.start_time ?? 0),
    frames: opts.countFrames ? Number(v.nb_read_frames) : v.nb_frames ? Number(v.nb_frames) : null,
    seconds: Number(json.format?.duration ?? v.duration ?? 0),
    audioStreams: streams.filter((s) => s.codec_type === 'audio').length,
    color: { matrix: v.color_space, primaries: v.color_primaries, transfer: v.color_transfer, range: v.color_range },
  }
}

// ---------------------------------------------------------------- stills

const frameSelect = (frame: number) => `select=eq(n\\,${frame}),scale=in_color_matrix=bt709:in_range=tv:flags=bicubic+accurate_rnd+full_chroma_int`

/** One clean still from the encoded video (as shown in playback), as PNG or WebP. */
export async function extractStill(ffmpeg: string, video: string, frame: number, outPath: string, format: 'png' | 'webp', signal?: AbortSignal): Promise<void> {
  const codec = format === 'png' ? ['-c:v', 'png', '-pix_fmt', 'rgb24'] : ['-c:v', 'libwebp', '-quality', '90', '-compression_level', '6', '-pix_fmt', 'yuv420p']
  await run(
    ffmpeg,
    ['-nostdin', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file', '-i', video, '-vf', frameSelect(frame), '-frames:v', '1', ...codec, '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-y', outPath],
    { what: `Extracting frame ${frame}`, ...(signal ? { signal } : {}) },
  )
}
