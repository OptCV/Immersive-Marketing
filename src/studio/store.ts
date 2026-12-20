// Tiny external store for editor state. Transient inspection state lives here,
// never in project data. Per-frame pixels never enter this store.
import { useSyncExternalStore } from 'react'
import type { Role } from '../core/schema.ts'
import type { ValidatedProject } from '../core/validate.ts'

export type Health =
  | { status: 'checking' }
  | { status: 'ok'; version: string; mode: string; outputMode: string; missingOptional: { name: string; neededBy: string }[]; checkedAt: number }
  | { status: 'error'; message: string; checkedAt: number }

export type Selection =
  | { kind: 'project' }
  | { kind: 'role'; role: Role }
  | { kind: 'element'; id: string }
  | { kind: 'cue'; id: string }
  | { kind: 'marker'; name: string }

export type InspectionState = {
  hiddenRoles: Role[]
  hiddenElements: string[]
  soloRoles: Role[]
  soloElements: string[]
}

export const EMPTY_INSPECTION: InspectionState = { hiddenRoles: [], hiddenElements: [], soloRoles: [], soloElements: [] }

export type StudioState = {
  health: Health
  load: { status: 'loading' | 'ready' | 'error'; errors: string[]; warnings: string[] }
  /** Validated reference project exactly as saved. */
  base: ValidatedProject | null
  /** Effective project for preview (base plus a temporary marker experiment). */
  project: ValidatedProject | null
  markerOverrides: Record<string, number>
  markerError: string | null
  frame: number
  playing: boolean
  loopPlayback: boolean
  inspection: InspectionState
  showZones: boolean
  view: 'studio' | 'clean'
  zoom: 'fit' | 'actual'
  selection: Selection
  expandedRoles: Role[]
  drawer: 'none' | 'layers' | 'inspector'
  fontsReady: boolean
  textOverflow: string[]
  announcement: string
}

type Listener = () => void

export function createStore<T extends object>(initial: T) {
  let state = initial
  const listeners = new Set<Listener>()
  return {
    get: () => state,
    set(patch: Partial<T> | ((s: T) => Partial<T>)) {
      const p = typeof patch === 'function' ? patch(state) : patch
      let changed = false
      for (const key of Object.keys(p) as (keyof T)[]) if (!Object.is(state[key], p[key])) changed = true
      if (!changed) return
      state = { ...state, ...p }
      for (const l of listeners) l()
    },
    subscribe(listener: Listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export const store = createStore<StudioState>({
  health: { status: 'checking' },
  load: { status: 'loading', errors: [], warnings: [] },
  base: null,
  project: null,
  markerOverrides: {},
  markerError: null,
  frame: 0,
  playing: false,
  loopPlayback: true,
  inspection: EMPTY_INSPECTION,
  showZones: false,
  view: 'studio',
  zoom: 'fit',
  selection: { kind: 'project' },
  expandedRoles: ['subject', 'visualEffects'],
  drawer: 'none',
  fontsReady: false,
  textOverflow: [],
  announcement: '',
})

/** Subscribe a component to a slice. Selectors must return primitives or stored references. */
export function useStudio<S>(selector: (s: StudioState) => S): S {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()))
}

export function inspectionActive(i: InspectionState): boolean {
  return i.hiddenRoles.length + i.hiddenElements.length + i.soloRoles.length + i.soloElements.length > 0
}

function toggle<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
}

export const actions = {
  toggleHiddenRole(role: Role) {
    store.set((s) => ({ inspection: { ...s.inspection, hiddenRoles: toggle(s.inspection.hiddenRoles, role) } }))
  },
  toggleHiddenElement(id: string) {
    store.set((s) => ({ inspection: { ...s.inspection, hiddenElements: toggle(s.inspection.hiddenElements, id) } }))
  },
  toggleSoloRole(role: Role) {
    store.set((s) => ({ inspection: { ...s.inspection, soloRoles: toggle(s.inspection.soloRoles, role) } }))
  },
  toggleSoloElement(id: string) {
    store.set((s) => ({ inspection: { ...s.inspection, soloElements: toggle(s.inspection.soloElements, id) } }))
  },
  resetInspection() {
    store.set({ inspection: EMPTY_INSPECTION })
  },
  setLight(on: boolean) {
    store.set((s) => {
      const hidden = s.inspection.hiddenRoles.filter((r) => r !== 'environmentalLighting')
      return { inspection: { ...s.inspection, hiddenRoles: on ? hidden : [...hidden, 'environmentalLighting'] } }
    })
  },
  select(selection: Selection) {
    store.set({ selection })
  },
  toggleExpanded(role: Role) {
    store.set((s) => ({ expandedRoles: toggle(s.expandedRoles, role) }))
  },
  announce(message: string) {
    store.set({ announcement: message })
  },
}
