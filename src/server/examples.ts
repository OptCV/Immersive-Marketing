// Read-only access to the trusted reference examples. Only named members are
// read, each checked for containment inside the example directory.
import { realpath } from 'node:fs/promises'
import { join, relative, isAbsolute, sep } from 'node:path'
import { relativePathProblem, describePathProblem } from '../core/paths.ts'

export const REFERENCE_PROJECTS = { aurel: 'examples/aurel' } as const
export type ReferenceProjectId = keyof typeof REFERENCE_PROJECTS
export const MAX_JSON_BYTES = 512 * 1024

export class SourceReadError extends Error {
  constructor(
    readonly file: string,
    message: string,
  ) {
    super(`${file} · ${message}`)
  }
}

async function contained(root: string, member: string): Promise<string> {
  const problem = relativePathProblem(member)
  if (problem) throw new SourceReadError(member, describePathProblem(problem))
  const realRoot = await realpath(root)
  let real: string
  try {
    real = await realpath(join(realRoot, member))
  } catch {
    throw new SourceReadError(member, 'is missing')
  }
  const rel = relative(realRoot, real)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) {
    throw new SourceReadError(member, 'resolves outside the project directory')
  }
  return real
}

async function readJson(root: string, member: string): Promise<unknown> {
  const path = await contained(root, member)
  const file = Bun.file(path)
  if (file.size > MAX_JSON_BYTES) throw new SourceReadError(member, `is larger than ${MAX_JSON_BYTES} bytes`)
  try {
    return JSON.parse(await file.text())
  } catch (error) {
    throw new SourceReadError(member, `is not valid JSON (${(error as Error).message})`)
  }
}

/** Raw (unvalidated) documents of a layered source directory. */
export async function readSourceDirectory(root: string): Promise<{ campaign: unknown; scene: unknown; cues: unknown }> {
  const campaign = await readJson(root, 'campaign.json')
  const c = (campaign ?? {}) as Record<string, unknown>
  const sceneMember = typeof c.scene === 'string' ? c.scene : 'scene.json'
  const lightingMember = typeof c.lighting === 'string' ? c.lighting : 'cues.json'
  const [scene, cues] = await Promise.all([readJson(root, sceneMember), readJson(root, lightingMember)])
  return { campaign, scene, cues }
}
