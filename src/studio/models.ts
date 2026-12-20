// Lazy 3D source for the Studio preview. Three.js is loaded only when a 3D
// subject is first drawn, so pure 2D projects never pay for it. `?webgl=off`
// forces the unavailable path for fallback testing.
import type { ModelRef } from '../core/evaluate.ts'
import type { ModelSource } from '../render/renderer.ts'
import type { ThreeModelSource } from '../render3d/three-models.ts'
import { store } from './store.ts'

let real: ThreeModelSource | null = null
let loading: Promise<void> | null = null
let failure: string | null = null
let projectId: string | null = null

const disabledReason =
  typeof location !== 'undefined' && new URLSearchParams(location.search).get('webgl') === 'off' ? 'WebGL is turned off for this test (?webgl=off)' : undefined

const bump = () => store.set((s) => ({ assetsVersion: s.assetsVersion + 1 }))

async function fetchBytes(path: string): Promise<ArrayBuffer> {
  const id = projectId
  if (!id) throw new Error('no workspace project is open')
  const res = await fetch(`/api/projects/${encodeURIComponent(id)}/${path.split('/').map(encodeURIComponent).join('/')}`)
  if (!res.ok) throw new Error(res.status === 404 ? 'file not found in the project' : `HTTP ${res.status}`)
  return res.arrayBuffer()
}

function ensure(): void {
  loading ??= import('../render3d/three-models.ts')
    .then((m) => {
      real = new m.ThreeModelSource(fetchBytes, bump, disabledReason ? { disabledReason } : {})
      store.set({ modelStatus: { available: !real.unavailableReason, reason: real.unavailableReason, backend: real.stats.backend } })
      bump()
    })
    .catch((error: unknown) => {
      failure = `the 3D renderer could not be loaded (${(error as Error).message})`
      store.set({ modelStatus: { available: false, reason: failure, backend: 'none' } })
      bump()
    })
}

export const modelSource: ModelSource & {
  reset(id: string | null): void
  preload(models: Pick<ModelRef, 'path'>[]): void
  stats(): ThreeModelSource['stats'] | null
} = {
  get(model, w, h) {
    if (failure) return { state: 'unavailable', reason: failure }
    if (!real) {
      ensure()
      return { state: 'loading' }
    }
    const r = real.get(model, w, h)
    if (r.state === 'unavailable' && store.get().modelStatus?.available !== false) store.set({ modelStatus: { available: false, reason: r.reason, backend: real.stats.backend } })
    return r
  },
  /** A different project: release every model; late loads of the old one are ignored. */
  reset(id) {
    if (id === projectId) return
    projectId = id
    real?.reset()
  },
  /** Start loading (e.g. the next variant) without drawing. */
  preload(models) {
    if (!models.length) return
    if (!real) {
      ensure()
      void loading?.then(() => real && void real.preload(models.map((m) => m.path)))
      return
    }
    void real.preload(models.map((m) => m.path))
  },
  stats() {
    return real?.stats ?? null
  },
}
