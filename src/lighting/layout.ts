// Logical perimeter zones. Viewer faces the display; traversal is clockwise
// from the upper-left corner: top L→R, right T→B, bottom R→L, left B→T.
import type { EdgeName } from '../core/schema.ts'

export type EdgeLayout = readonly [top: number, right: number, bottom: number, left: number]
export const EDGE_ORDER: readonly EdgeName[] = ['top', 'right', 'bottom', 'left']

export type Zone = {
  /** Canonical slot index in traversal order. */
  slot: number
  edge: EdgeName
  /** Index within its edge, in travel direction. */
  index: number
  /** Zone center along its edge, in travel direction, in (0, 1). */
  u: number
  /** Zone center along the whole perimeter in traversal order, in (0, 1). */
  g: number
  /** Normalized screen position of the zone center on the display border. */
  x: number
  y: number
}

export function zoneCount(layout: EdgeLayout): number {
  return layout[0] + layout[1] + layout[2] + layout[3]
}

export function edgeStartSlot(layout: EdgeLayout, edge: EdgeName): number {
  const i = EDGE_ORDER.indexOf(edge)
  let start = 0
  for (let e = 0; e < i; e++) start += layout[e]!
  return start
}

const zoneCache = new Map<string, readonly Zone[]>()

export function zonesFor(layout: EdgeLayout): readonly Zone[] {
  const key = layout.join(',')
  const cached = zoneCache.get(key)
  if (cached) return cached
  const total = zoneCount(layout)
  const zones: Zone[] = []
  let slot = 0
  EDGE_ORDER.forEach((edge, e) => {
    const count = layout[e]!
    for (let index = 0; index < count; index++) {
      const u = (index + 0.5) / count
      let x = 0
      let y = 0
      if (edge === 'top') [x, y] = [u, 0]
      else if (edge === 'right') [x, y] = [1, u]
      else if (edge === 'bottom') [x, y] = [1 - u, 1]
      else [x, y] = [0, 1 - u]
      zones.push({ slot, edge, index, u, g: (slot + 0.5) / total, x, y })
      slot++
    }
  })
  zoneCache.set(key, zones)
  return zones
}
