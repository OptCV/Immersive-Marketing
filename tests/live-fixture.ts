// Test helper: a small interactive (source v2) campaign built from the mini
// fixture, with two 2D variants (faceted Gold, round Blue). Fast to build and
// independent of WebGL, so the live-edition contract can be tested anywhere.
import { join, resolve } from 'node:path'
import { readSourceDirectory } from '../src/server/examples.ts'
import type { SourceDocuments } from '../src/core/validate.ts'
import { DEFAULT_RULES } from '../src/core/interaction.ts'

export const MINI = resolve(import.meta.dir, 'fixtures/mini')

export async function miniInteractive(defaultVariant = 'gold'): Promise<SourceDocuments> {
  const docs = (await readSourceDirectory(MINI)) as { campaign: any; scene: any; cues: any }
  const c = docs.campaign
  c.version = '2.0.0'
  c.id = 'mini-live'
  c.assets.push({ id: 'bottle-round', generator: 'perfumeBottle', shape: 'round' })
  c.interaction = {
    rules: { ...DEFAULT_RULES },
    subjectId: 'hero',
    reveal: ['cta'],
    defaultVariant,
    variants: [
      { key: 'gold', name: 'Golden Hour', tint: '#FFC276', assetId: 'bottle' },
      { key: 'blue', name: 'Blue Hour', tint: '#7FA8FF', assetId: 'bottle-round', palette: { light: '#7FA8FF', glass: '#3A5C9E' }, text: { headline: 'Blue Hour' }, cueColors: { dawn: '#5A78C8' }, baseColor: '#101828' },
    ],
  }
  return docs
}

export const liveSource = async (defaultVariant = 'gold') => ({ documents: await miniInteractive(defaultVariant), assetRoot: MINI, sourceId: 'mini-live', revision: 3 })

