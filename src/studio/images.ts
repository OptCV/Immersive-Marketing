// Decoded project media for the renderer. Loading happens here, outside the
// renderer; a finished load bumps `assetsVersion` so the canvases redraw.
// Video frames (flattened sources) are seeked to the exact frame time and
// copied into a buffer; until a seek lands the previous frame is shown.
import type { ImageRef } from '../core/evaluate.ts'
import type { ImageSource } from '../render/renderer.ts'
import { store } from './store.ts'

type Entry = { state: 'loading' } | { state: 'ready'; bitmap: ImageBitmap } | { state: 'error' }

type VideoEntry = { video: HTMLVideoElement; buffer: HTMLCanvasElement; shown: number; pending: number | null; wanted: number | null; ready: boolean }

class MediaCache implements ImageSource {
  private projectId: string | null = null
  private fps = 30
  private entries = new Map<string, Entry>()
  private videos = new Map<string, VideoEntry>()

  reset(projectId: string | null, fps = 30) {
    this.fps = fps
    if (projectId === this.projectId) return
    for (const e of this.entries.values()) if (e.state === 'ready') e.bitmap.close()
    for (const v of this.videos.values()) v.video.removeAttribute('src')
    this.entries.clear()
    this.videos.clear()
    this.projectId = projectId
  }

  private url(projectId: string, path: string) {
    return `/api/projects/${encodeURIComponent(projectId)}/${path.split('/').map(encodeURIComponent).join('/')}`
  }

  get(ref: ImageRef, frame?: number) {
    if (ref.path.endsWith('.mp4')) return this.videoFrame(ref, frame ?? 0)
    const hit = this.entries.get(ref.path)
    if (hit?.state === 'ready') return hit.bitmap
    if (!hit && this.projectId) void this.load(this.projectId, ref)
    return undefined
  }

  private fail(path: string, message: string) {
    store.set((s) => ({ assetErrors: { ...s.assetErrors, [path]: message } }))
  }

  private videoFrame(ref: ImageRef, frame: number) {
    if (!this.projectId) return undefined
    let v = this.videos.get(ref.path)
    if (!v) {
      const video = document.createElement('video')
      video.muted = true
      video.preload = 'auto'
      video.playsInline = true
      const buffer = document.createElement('canvas')
      buffer.width = ref.width
      buffer.height = ref.height
      const entry: VideoEntry = { video, buffer, shown: -1, pending: null, wanted: frame, ready: false }
      video.addEventListener('loadeddata', () => {
        entry.ready = true
        this.seek(entry)
      })
      video.addEventListener('seeked', () => {
        buffer.getContext('2d')!.drawImage(video, 0, 0, buffer.width, buffer.height)
        entry.shown = entry.pending ?? entry.shown
        entry.pending = null
        store.set((s) => ({ assetsVersion: s.assetsVersion + 1 }))
        if (entry.wanted !== null && entry.wanted !== entry.shown) this.seek(entry)
      })
      video.addEventListener('error', () => this.fail(ref.path, 'the video could not be loaded'))
      video.src = this.url(this.projectId, ref.path)
      this.videos.set(ref.path, entry)
      v = entry
    }
    v.wanted = frame
    if (v.ready && v.pending === null && v.shown !== frame) this.seek(v)
    return v.shown >= 0 ? v.buffer : undefined
  }

  private seek(v: VideoEntry) {
    if (v.wanted === null || v.pending !== null || !v.ready) return
    v.pending = v.wanted
    // Middle of the frame interval: robust to timestamp rounding.
    v.video.currentTime = (v.wanted + 0.5) / this.fps
  }

  private async load(projectId: string, ref: ImageRef) {
    this.entries.set(ref.path, { state: 'loading' })
    try {
      const res = await fetch(this.url(projectId, ref.path))
      if (!res.ok) {
        this.entries.set(ref.path, { state: 'error' })
        return this.fail(ref.path, res.status === 404 ? 'file not found in the project' : `HTTP ${res.status}`)
      }
      const bitmap = await createImageBitmap(await res.blob())
      if (projectId !== this.projectId) return bitmap.close()
      this.entries.set(ref.path, { state: 'ready', bitmap })
      store.set((s) => ({ assetsVersion: s.assetsVersion + 1 }))
    } catch {
      this.entries.set(ref.path, { state: 'error' })
      this.fail(ref.path, 'could not be decoded')
    }
  }
}

export const imageCache = new MediaCache()
