// GLB intake check, run by the local service before any loader sees the bytes.
// First import policy (PostM5/guides/ASSETS_3D.md, D38): self-contained glTF 2.0
// binary; static triangle meshes with normals; PBR metallic/roughness;
// embedded PNG/JPEG textures; opaque or cutout. No external or data URIs, no
// required extensions, no compression, skins, morphs, animation, lights or
// transparent glass. Budgets are studio policy, configurable with evidence.
// Every failure names the exact condition and the remedy.
import { inspectImage } from './images.ts'

export const MODEL_BUDGET = {
  bytes: 10 * 1024 * 1024,
  triangles: 100_000,
  primitives: 24,
  textures: 8,
  textureSide: 2048,
  /** Estimated decoded texture memory including mipmaps (RGBA8 × 4/3). */
  textureMemory: 64 * 1024 * 1024,
  nodes: 1000,
  depth: 32,
  materials: 64,
  accessors: 4096,
} as const

/** Extensions a file may use (never require): appearance-only, no decoder or code. */
const ALLOWED_EXTENSIONS = new Set(['KHR_materials_emissive_strength', 'KHR_texture_transform', 'KHR_materials_specular', 'KHR_materials_ior'])

const GLB_MAGIC = 0x46546c67
const CHUNK_JSON = 0x4e4f534a
const CHUNK_BIN = 0x004e4942

export type ModelStats = {
  bytes: number
  triangles: number
  vertices: number
  primitives: number
  materials: number
  textures: number
  nodes: number
  textureMemory: number
  /** Meters, model space with node transforms applied. */
  bounds: { min: [number, number, number]; max: [number, number, number] }
}

export type ModelReport = { ok: true; stats: ModelStats; warnings: string[] } | { ok: false; status: 413 | 415 | 422; errors: string[]; warnings: string[] }

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }
const COMPONENT_BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }

type Mat4 = number[]
const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
function mul(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!
  return out
}
function trs(node: Json): Mat4 {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) return node.matrix.map(Number)
  const [tx, ty, tz] = (arr(node.translation).length === 3 ? arr(node.translation) : [0, 0, 0]).map(Number) as [number, number, number]
  const [x, y, z, w] = (arr(node.rotation).length === 4 ? arr(node.rotation) : [0, 0, 0, 1]).map(Number) as [number, number, number, number]
  const [sx, sy, sz] = (arr(node.scale).length === 3 ? arr(node.scale) : [1, 1, 1]).map(Number) as [number, number, number]
  // Column-major rotation from a unit quaternion, scaled, then translated.
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ]
}

/** Inspect GLB bytes. Never throws for bad input. */
export function inspectModel(bytes: Uint8Array): ModelReport {
  const errors: string[] = []
  const warnings: string[] = []
  const bad = (status: 413 | 415 | 422, message: string): ModelReport => ({ ok: false, status, errors: [message], warnings })
  if (bytes.length > MODEL_BUDGET.bytes) return bad(413, `The model is ${(bytes.length / 1048576).toFixed(1)} MiB; the studio limit is ${MODEL_BUDGET.bytes / 1048576} MiB. Reduce geometry or texture size, or raise the budget with measured evidence.`)
  if (bytes.length < 20) return bad(415, 'This is not a GLB file (too short for a glTF binary header). Export a self-contained .glb (glTF 2.0 binary).')
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (dv.getUint32(0, true) !== GLB_MAGIC) return bad(415, 'Wrong header: the file does not start with the glTF binary magic "glTF". Export a .glb (glTF 2.0 binary), not .gltf, .fbx or .obj.')
  const version = dv.getUint32(4, true)
  if (version !== 2) return bad(415, `Unsupported GLB container version ${version}; only glTF 2.0 binary is supported.`)
  if (dv.getUint32(8, true) !== bytes.length) return bad(422, `The GLB header declares ${dv.getUint32(8, true)} bytes but the file has ${bytes.length}; the file is truncated or padded.`)
  const jsonLen = dv.getUint32(12, true)
  if (dv.getUint32(16, true) !== CHUNK_JSON || 20 + jsonLen > bytes.length || jsonLen % 4 !== 0) return bad(422, 'The first GLB chunk must be a 4-byte-aligned JSON chunk inside the file.')
  let gltf: Json
  try {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, 20 + jsonLen)))
    if (!isObj(parsed)) throw new Error('not an object')
    gltf = parsed
  } catch {
    return bad(422, 'The GLB JSON chunk is not valid UTF-8 JSON.')
  }
  let binStart = -1
  let binLen = 0
  let end = 20 + jsonLen
  while (end < bytes.length) {
    if (end + 8 > bytes.length) return bad(422, 'A GLB chunk header runs past the end of the file.')
    const len = dv.getUint32(end, true)
    const type = dv.getUint32(end + 4, true)
    if (end + 8 + len > bytes.length) return bad(422, 'A GLB chunk runs past the end of the file.')
    if (type === CHUNK_BIN) {
      if (binStart >= 0) return bad(422, 'The GLB has more than one binary chunk.')
      binStart = end + 8
      binLen = len
    }
    end += 8 + len
  }

  const asset = isObj(gltf.asset) ? gltf.asset : {}
  if (asset.version !== '2.0') errors.push(`asset.version is ${JSON.stringify(asset.version)}; only glTF 2.0 is supported.`)
  for (const ext of arr(gltf.extensionsRequired)) errors.push(`The file requires extension ${String(ext)}. Required extensions (compression, decoders, lights) are not supported in the first import profile; re-export without it.`)
  for (const ext of arr(gltf.extensionsUsed)) if (!ALLOWED_EXTENSIONS.has(String(ext))) errors.push(`Extension ${String(ext)} is outside the supported profile (static PBR, opaque or cutout). Re-export without it.`)

  // Any URI anywhere is an external or embedded resource reference: refuse it (models resolve only from their own binary chunk).
  const walk = (v: unknown, path: string): void => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}[${i}]`))
    if (isObj(v)) {
      for (const [k, x] of Object.entries(v)) {
        if (k === 'uri') errors.push(`${path}.uri references an external or data resource (${String(x).slice(0, 40)}). Embed all data in the GLB binary chunk.`)
        else walk(x, path ? `${path}.${k}` : k)
      }
      return
    }
    if (typeof v === 'string' && /^\s*(javascript|data|https?|file|blob):/i.test(v)) errors.push(`${path} contains a URL or script reference (${v.slice(0, 40)}); remove it.`)
  }
  // asset.* is descriptive metadata (copyright, generator) and may cite a URL; it is never resolved.
  for (const [k, v] of Object.entries(gltf)) if (k !== 'asset') walk(v, k)

  const buffers = arr(gltf.buffers)
  if (buffers.length > 1) errors.push(`The file declares ${buffers.length} buffers; a self-contained GLB uses exactly one.`)
  if (buffers.length === 1) {
    const b = buffers[0]
    const len = isObj(b) ? Number(b.byteLength) : NaN
    if (binStart < 0) errors.push('buffers[0] has no GLB binary chunk to resolve to.')
    else if (!Number.isInteger(len) || len < 0 || len > binLen) errors.push(`buffers[0].byteLength ${len} exceeds the binary chunk (${binLen} bytes).`)
  }
  const bufferLen = buffers.length === 1 && isObj(buffers[0]) ? Number(buffers[0].byteLength) : 0
  const views = arr(gltf.bufferViews)
  views.forEach((v, i) => {
    if (!isObj(v)) return errors.push(`bufferViews[${i}] is not an object.`) as unknown as void
    const off = Number(v.byteOffset ?? 0)
    const len = Number(v.byteLength)
    if (v.buffer !== 0 || !Number.isInteger(off) || !Number.isInteger(len) || off < 0 || len < 0 || off + len > bufferLen) errors.push(`bufferViews[${i}] lies outside the binary buffer.`)
  })
  const accessors = arr(gltf.accessors)
  if (accessors.length > MODEL_BUDGET.accessors) errors.push(`${accessors.length} accessors exceed the limit of ${MODEL_BUDGET.accessors}.`)
  accessors.forEach((a, i) => {
    if (!isObj(a)) return
    if (a.sparse !== undefined) errors.push(`accessors[${i}] is sparse; sparse accessors are not supported in the first import profile.`)
    if (a.bufferView === undefined) return
    const view = views[Number(a.bufferView)]
    const size = (COMPONENTS[String(a.type)] ?? 0) * (COMPONENT_BYTES[Number(a.componentType)] ?? 0)
    const count = Number(a.count)
    if (!isObj(view) || !size || !Number.isInteger(count) || count < 0) return errors.push(`accessors[${i}] has an invalid view, type or count.`) as unknown as void
    const stride = Number(view.byteStride ?? size)
    const need = Number(a.byteOffset ?? 0) + (count > 0 ? (count - 1) * stride + size : 0)
    if (need > Number(view.byteLength)) errors.push(`accessors[${i}] reads past the end of bufferViews[${String(a.bufferView)}].`)
  })

  if (arr(gltf.animations).length) errors.push('The file contains animation clips; animation is deferred until separately tested. Export a static pose.')
  if (arr(gltf.skins).length) errors.push('The file contains skins; skinned meshes are not supported. Apply the pose and export static geometry.')
  if (arr(gltf.cameras).length) warnings.push('The file contains cameras; they are ignored (Studio uses its own fixed product camera). Remove them from delivery files.')

  const materials = arr(gltf.materials)
  if (materials.length > MODEL_BUDGET.materials) errors.push(`${materials.length} materials exceed the limit of ${MODEL_BUDGET.materials}.`)
  materials.forEach((m, i) => {
    if (isObj(m) && m.alphaMode === 'BLEND') errors.push(`materials[${i}] (${String(m.name ?? '')}) uses alphaMode BLEND; transparent glass is deferred. Use OPAQUE or MASK (cutout).`)
  })

  // Textures: embedded PNG/JPEG only, bounded size and decoded memory.
  const images = arr(gltf.images)
  const textures = arr(gltf.textures)
  if (textures.length > MODEL_BUDGET.textures) errors.push(`${textures.length} textures exceed the limit of ${MODEL_BUDGET.textures}.`)
  let textureMemory = 0
  images.forEach((img, i) => {
    if (!isObj(img) || img.bufferView === undefined) return errors.push(`images[${i}] is not embedded in the binary chunk.`) as unknown as void
    if (img.mimeType !== 'image/png' && img.mimeType !== 'image/jpeg') errors.push(`images[${i}] is ${String(img.mimeType)}; only embedded PNG or JPEG textures are supported.`)
    const view = views[Number(img.bufferView)]
    if (!isObj(view) || binStart < 0) return
    const off = binStart + Number(view.byteOffset ?? 0)
    const check = inspectImage(bytes.subarray(off, off + Number(view.byteLength)), String(img.mimeType))
    if (!check.ok) return errors.push(`images[${i}] could not be read: ${check.message}`) as unknown as void
    const { width, height } = check.info
    if (width > MODEL_BUDGET.textureSide || height > MODEL_BUDGET.textureSide) errors.push(`images[${i}] is ${width} × ${height}; the limit is ${MODEL_BUDGET.textureSide} pixels per side.`)
    textureMemory += Math.ceil((width * height * 4 * 4) / 3)
  })
  if (textureMemory > MODEL_BUDGET.textureMemory) errors.push(`Textures need about ${(textureMemory / 1048576).toFixed(0)} MiB decoded (with mipmaps); the limit is ${MODEL_BUDGET.textureMemory / 1048576} MiB.`)

  // Meshes: static triangles with normals.
  const meshes = arr(gltf.meshes)
  let primitives = 0
  let triangles = 0
  let vertices = 0
  const meshBounds: ({ min: number[]; max: number[] } | null)[] = meshes.map((mesh, mi) => {
    let lo = [Infinity, Infinity, Infinity]
    let hi = [-Infinity, -Infinity, -Infinity]
    for (const [pi, p] of arr(isObj(mesh) ? mesh.primitives : []).entries()) {
      primitives++
      if (!isObj(p)) continue
      const where = `meshes[${mi}].primitives[${pi}]`
      if ((p.mode ?? 4) !== 4) errors.push(`${where} uses draw mode ${String(p.mode)}; only triangle lists are supported.`)
      if (arr(p.targets).length) errors.push(`${where} has morph targets; morphs are not supported.`)
      const attrs = isObj(p.attributes) ? p.attributes : {}
      if (attrs.POSITION === undefined) {
        errors.push(`${where} has no POSITION attribute.`)
        continue
      }
      if (attrs.NORMAL === undefined) errors.push(`${where} has no NORMAL attribute; export with normals so lighting is predictable.`)
      if (attrs.JOINTS_0 !== undefined || attrs.WEIGHTS_0 !== undefined) errors.push(`${where} carries skinning attributes; export static geometry.`)
      const pos = accessors[Number(attrs.POSITION)]
      const idx = p.indices !== undefined ? accessors[Number(p.indices)] : undefined
      const count = isObj(idx) ? Number(idx.count) : isObj(pos) ? Number(pos.count) : 0
      triangles += Math.floor(count / 3)
      vertices += isObj(pos) ? Number(pos.count) : 0
      if (!isObj(pos) || arr(pos.min).length !== 3 || arr(pos.max).length !== 3) {
        errors.push(`${where} POSITION has no min/max bounds (required by glTF).`)
        continue
      }
      lo = lo.map((v, k) => Math.min(v, Number(arr(pos.min)[k])))
      hi = hi.map((v, k) => Math.max(v, Number(arr(pos.max)[k])))
    }
    return Number.isFinite(lo[0]) ? { min: lo, max: hi } : null
  })
  if (primitives > MODEL_BUDGET.primitives) errors.push(`${primitives} material primitives exceed the limit of ${MODEL_BUDGET.primitives}.`)
  if (triangles > MODEL_BUDGET.triangles) errors.push(`${triangles.toLocaleString('en-US')} triangles exceed the limit of ${MODEL_BUDGET.triangles.toLocaleString('en-US')}; decimate the mesh.`)
  if (triangles === 0) errors.push('The file contains no triangles.')

  // Scene graph: bounded, acyclic; world bounds from transformed AABB corners.
  const nodes = arr(gltf.nodes)
  if (nodes.length > MODEL_BUDGET.nodes) errors.push(`${nodes.length} nodes exceed the limit of ${MODEL_BUDGET.nodes}.`)
  nodes.forEach((n, i) => {
    if (isObj(n) && (n.skin !== undefined || n.weights !== undefined)) errors.push(`nodes[${i}] uses skin or morph weights; export static geometry.`)
  })
  const scenes = arr(gltf.scenes)
  const sceneIndex = Number(gltf.scene ?? 0)
  const roots = isObj(scenes[sceneIndex]) ? arr((scenes[sceneIndex] as Json).nodes).map(Number) : nodes.map((_, i) => i)
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  const visit = (i: number, parent: Mat4, depth: number, seen: Set<number>): void => {
    const n = nodes[i]
    if (!isObj(n)) return void errors.push(`A scene refers to missing node ${i}.`)
    if (seen.has(i)) return void errors.push(`The node graph has a cycle at node ${i}.`)
    if (depth > MODEL_BUDGET.depth) return void errors.push(`The node hierarchy is deeper than ${MODEL_BUDGET.depth} levels.`)
    const world = mul(parent, trs(n))
    const mb = n.mesh !== undefined ? meshBounds[Number(n.mesh)] : null
    if (mb) {
      for (let c = 0; c < 8; c++) {
        const p = [c & 1 ? mb.max[0]! : mb.min[0]!, c & 2 ? mb.max[1]! : mb.min[1]!, c & 4 ? mb.max[2]! : mb.min[2]!]
        for (let k = 0; k < 3; k++) {
          const v = world[k]! * p[0]! + world[4 + k]! * p[1]! + world[8 + k]! * p[2]! + world[12 + k]!
          lo[k] = Math.min(lo[k]!, v)
          hi[k] = Math.max(hi[k]!, v)
        }
      }
    }
    const next = new Set(seen).add(i)
    for (const child of arr(n.children)) visit(Number(child), world, depth + 1, next)
  }
  for (const r of roots) visit(r, IDENTITY, 0, new Set())

  if (errors.length) return { ok: false, status: 422, errors: [...new Set(errors)].slice(0, 12), warnings }
  if (!(hi[0]! > lo[0]! && hi[1]! > lo[1]! && hi[2]! > lo[2]!)) return bad(422, 'The model has no measurable volume.')
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6
  const bounds = { min: lo.map(r6) as [number, number, number], max: hi.map(r6) as [number, number, number] }
  const height = bounds.max[1] - bounds.min[1]
  if (height > 3 || height < 0.005) warnings.push(`The model is ${height.toFixed(3)} units tall; glTF uses meters. Check the export units.`)
  if (Math.abs(bounds.min[1]) > 0.002) warnings.push('The base is not at y = 0; Studio pivots on the measured base centre.')
  const cx = (bounds.min[0] + bounds.max[0]) / 2
  const cz = (bounds.min[2] + bounds.max[2]) / 2
  if (Math.hypot(cx, cz) > 0.01) warnings.push('The base is not centred on the origin; Studio pivots on the measured base centre.')
  return {
    ok: true,
    warnings,
    stats: { bytes: bytes.length, triangles, vertices, primitives, materials: materials.length, textures: textures.length, nodes: nodes.length, textureMemory, bounds },
  }
}
