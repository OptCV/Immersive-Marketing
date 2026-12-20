import type { Role } from '../core/schema.ts'

export const ROLE_ORDER: readonly Role[] = ['background', 'atmosphere', 'subject', 'visualEffects', 'branding', 'environmentalLighting']

export const ROLE_INFO: Record<Role, { label: string; rule: string }> = {
  background: { label: 'Background', rule: 'A complete environment with extra artwork beyond the crop for future parallax.' },
  atmosphere: { label: 'Atmosphere', rule: 'Seeded haze or particles, independent of the subject. Depth comes from drawing order.' },
  subject: { label: 'Subject', rule: 'The isolated product with alpha and a base anchor. Replacements fit without stretching.' },
  visualEffects: { label: 'Visual Effects', rule: 'Contact shadow, glint and trail, bound to the subject’s transform and mask.' },
  branding: { label: 'Branding', rule: 'Editable wordmark, headline and call to action inside safe margins.' },
  environmentalLighting: {
    label: 'Environmental Lighting',
    rule: 'Timed cues on the same timeline. Output is a separate perimeter color track, never pixels in the ad.',
  },
}
