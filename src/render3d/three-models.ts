// The 3D subject pass (D38): Three.js renders a GLB product into a transparent
// image that the shared Canvas renderer composites at the subject slot, in the
// existing drawing order. One WebGL context per page, a fixed orthographic
// product camera framed to the model's turn envelope (never refitted per
// frame), and a soft key/rim/fill rig with a locally generated room
// environment for reflections. No network: subresource URLs are blocked and
// the importer has already refused any file that would need one.
//
// Loaded lazily (dynamic import) only for projects with 3D subjects, by the
// Studio preview and the capture page alike.
import {
  Box3,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  LoadingManager,
  Mesh,
  NeutralToneMapping,
  OrthographicCamera,
  PMREMGenerator,
  SRGBColorSpace,
  Scene,
  WebGLRenderer,
  type Material,
  type Object3D,
  type Texture,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { ModelRef } from '../core/evaluate.ts'
import type { ModelImage, ModelSource } from '../render/renderer.ts'

export type FetchModelBytes = (path: string) => Promise<ArrayBuffer>

type Entry = { state: 'loading' } | { state: 'ready'; pivot: Group } | { state: 'error'; reason: string }

export const THREE_REVISION = '0.187.0'
const MAX_MODELS = 4
const MAX_SPRITES = 24

/** Rendering statistics for the measurement report. */
export type ModelStats = { renders: number; spriteHits: number; loaded: number; lastRenderMs: number; contextLost: boolean; backend: string }

export class ThreeModelSource implements ModelSource {
  private renderer: WebGLRenderer | null = null
  private failure: string | null = null
  private readonly scene = new Scene()
  private readonly camera = new OrthographicCamera(-1, 1, 1, 0, 0.01, 20)
  private readonly rim = new DirectionalLight(0xffffff, 2.4)
  private readonly models = new Map<string, Entry>()
  private readonly sprites = new Map<string, HTMLCanvasElement>()
  private generation = 0
  private envTexture: Texture | null = null
  readonly stats: ModelStats = { renders: 0, spriteHits: 0, loaded: 0, lastRenderMs: 0, contextLost: false, backend: 'none' }

  constructor(
    private fetchBytes: FetchModelBytes,
    private onChange: () => void,
    options: { disabledReason?: string } = {},
  ) {
    if (options.disabledReason) {
      this.failure = options.disabledReason
      return
    }
    try {
      const canvas = document.createElement('canvas')
      const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' })
      if (!gl) {
        this.failure = 'WebGL 2 is not available in this browser'
        return
      }
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      this.stats.backend = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER))
      const renderer = new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
      renderer.setPixelRatio(1)
      renderer.setClearColor(0x000000, 0)
      renderer.outputColorSpace = SRGBColorSpace
      renderer.toneMapping = NeutralToneMapping
      renderer.toneMappingExposure = 1
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault()
        this.failure = 'the WebGL context was lost'
        this.stats.contextLost = true
        this.sprites.clear()
        this.onChange()
      })
      this.renderer = renderer
      const pmrem = new PMREMGenerator(renderer)
      this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
      pmrem.dispose()
      this.scene.environment = this.envTexture
      this.scene.environmentIntensity = 0.75
      // Studio rig for the product only (separate from the visible glint and from the wall LEDs).
      const key = new DirectionalLight(0xfff4e6, 2.6)
      key.position.set(-2.2, 3.2, 4)
      this.rim.position.set(3, 2.2, -3)
      const fill = new HemisphereLight(0xffffff, 0x1a1420, 0.55)
      this.scene.add(key, this.rim, fill)
      this.camera.position.set(0, 0, 5)
      this.camera.lookAt(0, 0, 0)
    } catch (error) {
      this.failure = `WebGL could not start (${(error as Error).message})`
      this.renderer = null
    }
  }

  /** Why 3D is unavailable, or null when it works. */
  get unavailableReason(): string | null {
    return this.failure
  }

  /** The GPU's MAX_TEXTURE_SIZE (0 without WebGL), for the live player's capability preflight. */
  get maxTextureSize(): number {
    return this.renderer?.capabilities.maxTextureSize ?? 0
  }

  /** Operator test only: lose the WebGL context exactly as a GPU reset would (WEBGL_lose_context). */
  loseContextForTest(): boolean {
    if (!this.renderer) return false
    this.renderer.forceContextLoss()
    return true
  }

  get(model: ModelRef, pixelW: number, pixelH: number): ReturnType<ModelSource['get']> {
    if (this.failure || !this.renderer) return { state: 'unavailable', reason: this.failure ?? 'WebGL is not available' }
    const entry = this.models.get(model.path)
    if (!entry) {
      void this.load(model.path)
      return { state: 'loading' }
    }
    if (entry.state === 'loading') return { state: 'loading' }
    if (entry.state === 'error') return { state: 'unavailable', reason: entry.reason }
    const key = `${model.path}|${model.yawDeg.toFixed(3)}|${pixelW}x${pixelH}|${model.tint}|${model.envelope.w.toFixed(6)}`
    const hit = this.sprites.get(key)
    if (hit) {
      this.stats.spriteHits++
      this.sprites.delete(key)
      this.sprites.set(key, hit)
      return { state: 'ready', image: hit }
    }
    const t0 = performance.now()
    const image = this.draw(entry.pivot, model, pixelW, pixelH)
    this.stats.lastRenderMs = performance.now() - t0
    this.stats.renders++
    this.sprites.set(key, image)
    while (this.sprites.size > MAX_SPRITES) this.sprites.delete(this.sprites.keys().next().value as string)
    return { state: 'ready', image }
  }

  /** Resolves when every listed model has finished loading (or failed). For capture. */
  async preload(paths: string[]): Promise<{ path: string; error?: string }[]> {
    return Promise.all(
      paths.map(async (path) => {
        if (!this.models.has(path)) await this.load(path)
        while (this.models.get(path)?.state === 'loading') await new Promise((r) => setTimeout(r, 10))
        const e = this.models.get(path)
        return e?.state === 'error' ? { path, error: e.reason } : { path }
      }),
    )
  }

  /** New project: drop every model and image; late completions of older loads are discarded. */
  reset(fetchBytes?: FetchModelBytes): void {
    this.generation++
    if (fetchBytes) this.fetchBytes = fetchBytes
    for (const e of this.models.values()) if (e.state === 'ready') disposeTree(e.pivot)
    this.models.clear()
    this.sprites.clear()
  }

  dispose(): void {
    this.reset()
    this.envTexture?.dispose()
    this.renderer?.dispose()
    this.renderer = null
  }

  private async load(path: string): Promise<void> {
    const generation = this.generation
    this.models.set(path, { state: 'loading' })
    try {
      const bytes = await this.fetchBytes(path)
      const manager = new LoadingManager()
      // No subresource may be fetched: an unexpected reference resolves to nothing.
      manager.setURLModifier(() => 'data:application/octet-stream;base64,')
      const loader = new GLTFLoader(manager)
      const gltf = await loader.parseAsync(bytes, '')
      if (generation !== this.generation) return disposeTree(gltf.scene)
      const pivot = new Group()
      pivot.add(gltf.scene)
      this.models.set(path, { state: 'ready', pivot })
      // Keep at most MAX_MODELS resident (oldest first), releasing GPU memory.
      while (this.models.size > MAX_MODELS) {
        const [oldest, e] = this.models.entries().next().value as [string, Entry]
        if (e.state === 'ready') disposeTree(e.pivot)
        this.models.delete(oldest)
      }
      this.stats.loaded++
    } catch (error) {
      if (generation !== this.generation) return
      this.models.set(path, { state: 'error', reason: `the model could not be loaded (${(error as Error).message})` })
    }
    this.onChange()
  }

  private draw(pivot: Group, model: ModelRef, w: number, h: number): HTMLCanvasElement {
    const renderer = this.renderer!
    const inner = pivot.children[0]!
    // Pivot on the measured base centre (bounds from the importer), then turn about +Y.
    const { min, max } = model.bounds
    inner.position.set(-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2)
    pivot.rotation.set(0, (model.yawDeg * Math.PI) / 180, 0)
    const cam = this.camera
    cam.left = -model.envelope.w / 2
    cam.right = model.envelope.w / 2
    cam.top = model.envelope.h
    cam.bottom = 0
    cam.position.set(0, 0, 5)
    cam.updateProjectionMatrix()
    this.rim.color = new Color(model.tint)
    this.scene.add(pivot)
    renderer.setSize(w, h, false)
    renderer.render(this.scene, cam)
    this.scene.remove(pivot)
    // Copy now, in the same task, so the image never depends on the drawing buffer surviving.
    const sprite = document.createElement('canvas')
    sprite.width = w
    sprite.height = h
    sprite.getContext('2d')!.drawImage(renderer.domElement, 0, 0)
    return sprite
  }
}

/** World-space bounds of a loaded object (diagnostics and tests). */
export function measure(object: Object3D): { min: number[]; max: number[] } {
  const box = new Box3().setFromObject(object)
  return { min: box.min.toArray(), max: box.max.toArray() }
}

function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    mesh.geometry?.dispose()
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[]
    for (const m of mats) {
      for (const v of Object.values(m)) if (v && typeof v === 'object' && (v as Texture).isTexture) (v as Texture).dispose()
      m.dispose()
    }
  })
}

export type { ModelImage }
