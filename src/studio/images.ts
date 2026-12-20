// Decoded project images for the renderer. Loading happens here, outside the
// renderer; a finished load bumps `assetsVersion` so the canvases redraw.
import type { ImageRef } from '../core/evaluate.ts'
import type { ImageSource } from '../render/renderer.ts'
import { store } from './store.ts'

type Entry = { state: 'loading' } | { state: 'ready'; bitmap: ImageBitmap } | { state: 'error' }

class ImageCache implements ImageSource {
  private projectId: string | null = null
  private entries = new Map<string, Entry>()

  reset(projectId: string | null) {
    if (projectId === this.projectId) return
    for (const e of this.entries.values()) if (e.state === 'ready') e.bitmap.close()
    this.entries.clear()
    this.projectId = projectId
  }

  get(ref: ImageRef) {
    const hit = this.entries.get(ref.path)
    if (hit?.state === 'ready') return hit.bitmap
    if (!hit && this.projectId) void this.load(this.projectId, ref)
    return undefined
  }

  private async load(projectId: string, ref: ImageRef) {
    this.entries.set(ref.path, { state: 'loading' })
    const fail = (message: string) => {
      this.entries.set(ref.path, { state: 'error' })
      store.set((s) => ({ assetErrors: { ...s.assetErrors, [ref.path]: message } }))
    }
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/${ref.path.split('/').map(encodeURIComponent).join('/')}`)
      if (!res.ok) return fail(res.status === 404 ? 'file not found in the project' : `HTTP ${res.status}`)
      const bitmap = await createImageBitmap(await res.blob())
      if (projectId !== this.projectId) return bitmap.close()
      this.entries.set(ref.path, { state: 'ready', bitmap })
      store.set((s) => ({ assetsVersion: s.assetsVersion + 1 }))
    } catch {
      fail('could not be decoded')
    }
  }
}

export const imageCache = new ImageCache()
