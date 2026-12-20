// Which authored events reference a marker. Used to show linked visual and
// lighting events together, and by tests of the one-change marker rule.
import type { ValidatedProject } from './validate.ts'
import { ANIMATABLE } from './schema.ts'

export type MarkerLink = {
  file: 'scene.json' | 'cues.json'
  owner: string
  field: string
  kind: 'keyframe' | 'trail-peak' | 'cue-peak'
  frame: number
}

export function markerLinks(project: ValidatedProject, marker: string): MarkerLink[] {
  const at = project.markers[marker]
  if (at === undefined) return []
  const links: MarkerLink[] = []
  for (const el of project.elements) {
    for (const property of ANIMATABLE) {
      el.tracks?.[property]?.forEach((key, index) => {
        if (typeof key.at === 'object' && key.at.marker === marker) {
          links.push({ file: 'scene.json', owner: el.id, field: `tracks.${property}[${index}]`, kind: 'keyframe', frame: at + key.at.offset })
        }
      })
    }
    if (el.kind === 'trail' && el.peakMarker === marker) links.push({ file: 'scene.json', owner: el.id, field: 'peakMarker', kind: 'trail-peak', frame: at })
  }
  for (const cue of project.lighting.cues) {
    if (cue.effect === 'bloom' && cue.peakMarker === marker) links.push({ file: 'cues.json', owner: cue.id, field: 'peakMarker', kind: 'cue-peak', frame: at })
  }
  return links
}
