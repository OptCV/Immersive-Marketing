// Test helper: create the interactive AUREL campaign through a running local
// service's real HTTP importer, using the PostM5 kit files (read here only).
// The browser-only still fallbacks are skipped; the Studio flow adds them.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { makeInteractiveCampaign, type VariantInput } from '../src/core/interactive.ts'
import type { ModelAsset } from '../src/core/schema.ts'
import { briefSchema } from '../src/core/template.ts'
import type { SourceDocuments } from '../src/core/validate.ts'

const ROOT = resolve(import.meta.dir, '..')
const WRITE = { 'x-immersive-client': 'studio' }

export async function createInteractiveProject(base: string, opts: { defaultVariant?: string; title?: string } = {}): Promise<{ id: string; revision: number; documents: SourceDocuments }> {
  const post = async (path: string, init: RequestInit) => {
    const res = await fetch(`${base}${path}`, { ...init, headers: { ...WRITE, ...(init.headers ?? {}) } })
    const body = (await res.json()) as Record<string, unknown>
    if (!res.ok) throw new Error(`${path} → ${res.status} ${JSON.stringify(body).slice(0, 300)}`)
    return body
  }
  const created = await post('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fromReference: 'aurel', title: opts.title ?? 'AUREL · Interactive' }) })
  const id = String(created.id)
  const inputs: Record<string, VariantInput> = {}
  for (const key of ['gold', 'blue']) {
    const bytes = readFileSync(resolve(ROOT, `PostM5/models/aurel-${key}.glb`))
    const up = await post(`/api/projects/${id}/assets`, { method: 'POST', headers: { 'content-type': 'model/gltf-binary', 'x-asset-credit': 'kit', 'x-file-name': `aurel-${key}.glb` }, body: bytes })
    inputs[key] = { model: up.asset as unknown as ModelAsset }
  }
  const briefs = ['golden-hour', 'blue-hour'].map((n) => briefSchema.parse(JSON.parse(readFileSync(resolve(ROOT, `examples/briefs/${n}.json`), 'utf8'))))
  const binding = JSON.parse(readFileSync(resolve(ROOT, 'PostM5/examples/interaction.json'), 'utf8'))
  const record = (await (await fetch(`${base}/api/projects/${id}`)).json()) as { revision: number; documents: SourceDocuments }
  const made = makeInteractiveCampaign(record.documents, binding, inputs, briefs)
  if (!made.ok) throw new Error(made.errors.join('\n'))
  if (opts.defaultVariant) (made.documents.campaign as { interaction: { defaultVariant: string } }).interaction.defaultVariant = opts.defaultVariant
  const saved = await post(`/api/projects/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expectedRevision: record.revision, documents: made.documents }) })
  return { id, revision: Number(saved.revision), documents: saved.documents as SourceDocuments }
}
