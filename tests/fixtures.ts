// Read-only access to the reference examples for tests. Every call returns a
// fresh deep copy so tests can mutate inputs without touching tracked files.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadProjectOrThrow, type SourceDocuments } from '../src/core/validate.ts'

const ROOT = resolve(import.meta.dir, '..')
const read = (rel: string) => JSON.parse(readFileSync(resolve(ROOT, rel), 'utf8')) as unknown

const cache = {
  campaign: read('examples/aurel/campaign.json'),
  scene: read('examples/aurel/scene.json'),
  cues: read('examples/aurel/cues.json'),
}

export type Docs = { campaign: any; scene: any; cues: any }

export function aurelDocs(): Docs {
  return structuredClone(cache) as Docs
}

export function aurel() {
  return loadProjectOrThrow(aurelDocs() as SourceDocuments)
}

export function readExample(rel: string): unknown {
  return read(rel)
}
