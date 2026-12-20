// Local service client. Same-origin only; no other network access.
import { formatIssue, loadProject, withMarkers, type ValidatedProject } from '../core/validate.ts'
import { store } from './store.ts'

export async function checkHealth(): Promise<void> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' })
    if (!res.ok) throw new Error(`The service answered HTTP ${res.status}`)
    const body = (await res.json()) as { version: string; mode: string; outputMode: string; missingOptional: { name: string; neededBy: string }[] }
    store.set({ health: { status: 'ok', version: body.version, mode: body.mode, outputMode: body.outputMode, missingOptional: body.missingOptional, checkedAt: Date.now() } })
  } catch (error) {
    const message = error instanceof TypeError ? 'The local service is not reachable. Start it with "bun run dev" or "bun run demo".' : (error as Error).message
    store.set({ health: { status: 'error', message, checkedAt: Date.now() } })
  }
}

export async function loadReference(): Promise<void> {
  store.set({ load: { status: 'loading', errors: [], warnings: [] } })
  try {
    const res = await fetch('/api/reference/aurel', { cache: 'no-store' })
    const body = (await res.json()) as { documents?: { campaign: unknown; scene: unknown; cues: unknown }; error?: string; issues?: string[] }
    if (!res.ok || !body.documents) throw Object.assign(new Error(body.error ?? `HTTP ${res.status}`), { issues: body.issues ?? [] })
    // Validate again in the browser: data from any boundary is untrusted.
    const result = loadProject(body.documents)
    if (!result.ok) {
      store.set({ load: { status: 'error', errors: result.errors.map(formatIssue), warnings: result.warnings.map(formatIssue) } })
      return
    }
    store.set({
      base: result.project,
      project: result.project,
      markerOverrides: {},
      markerError: null,
      load: { status: 'ready', errors: [], warnings: result.warnings.map(formatIssue) },
    })
  } catch (error) {
    const issues = (error as { issues?: string[] }).issues ?? []
    const message = error instanceof TypeError ? 'Could not reach the local service to open the reference campaign.' : (error as Error).message
    store.set({ load: { status: 'error', errors: [message, ...issues], warnings: [] } })
  }
}

/** Try a temporary marker value. Invalid timing is refused and the previous preview kept. */
export function setMarkerExperiment(name: string, frame: number): boolean {
  const { base, markerOverrides } = store.get()
  if (!base) return false
  const overrides = { ...markerOverrides, [name]: frame }
  for (const [key, value] of Object.entries(overrides)) if (base.markers[key] === value) delete overrides[key]
  if (Object.keys(overrides).length === 0) {
    store.set({ project: base, markerOverrides: {}, markerError: null })
    return true
  }
  const result = withMarkers(base, overrides)
  if (!result.ok) {
    store.set({ markerError: result.errors.map(formatIssue).join('\n') })
    return false
  }
  store.set({ project: result.project, markerOverrides: overrides, markerError: null })
  return true
}

export function resetMarker(name: string): void {
  const { base } = store.get()
  if (base && base.markers[name] !== undefined) setMarkerExperiment(name, base.markers[name]!)
}

export type { ValidatedProject }
