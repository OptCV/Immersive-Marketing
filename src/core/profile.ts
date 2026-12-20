// Installation profile (docs/AD_FORMAT.md, "Installation profile"). Local to one
// display; never part of a campaign or package. Simulation-only until T10.
import { z } from 'zod'

const positiveInt = z.number().int().positive().max(4096)

export const profileSchema = z
  .strictObject({
    version: z.number().int().positive(),
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'must be a lowercase identifier'),
    // 'ddp' marks a profile meant for a physical WLED controller; the destination lives in the player's output.json, never here.
    transport: z.enum(['simulator', 'ddp']),
    edgeCounts: z.tuple([positiveInt, positiveInt, positiveInt, positiveInt]),
    physicalZeroSlot: z.number().int().min(0),
    direction: z.union([z.literal(1), z.literal(-1)]),
    brightnessCap: z.number().min(0).max(1),
    gains: z.tuple([z.number().finite().min(0).max(4), z.number().finite().min(0).max(4), z.number().finite().min(0).max(4)]),
    offsetMs: z.number().int().min(-2000).max(2000),
  })
  .refine((p) => p.physicalZeroSlot < p.edgeCounts.reduce((a, b) => a + b, 0), { message: 'must be less than the total LED count', path: ['physicalZeroSlot'] })

export type InstallationProfile = z.infer<typeof profileSchema>

export function loadProfile(raw: unknown): { ok: true; profile: InstallationProfile } | { ok: false; errors: string[] } {
  const r = profileSchema.safeParse(raw)
  if (r.success) return { ok: true, profile: r.data }
  return { ok: false, errors: r.error.issues.map((i) => `profile · ${i.path.join('.') || '(document)'} ${i.message.charAt(0).toLowerCase()}${i.message.slice(1)}`) }
}

export function ledCount(p: InstallationProfile): number {
  return p.edgeCounts.reduce((a, b) => a + b, 0)
}
