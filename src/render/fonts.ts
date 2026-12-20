// Locally bundled typefaces (SIL Open Font License, via @fontsource). No
// remote font requests: Vite copies the woff2 files into the build.
import '@fontsource/cormorant-garamond/500.css'
import '@fontsource/cormorant-garamond/600.css'
import '@fontsource/jost/400.css'
import '@fontsource/jost/500.css'

export const FONT_STACK = {
  serif: '"Cormorant Garamond", Georgia, "Times New Roman", serif',
  sans: 'Jost, "Segoe UI", Arial, sans-serif',
} as const

export const FONT_WEIGHT = { serif: 600, sans: 400 } as const

/** Wait until the typefaces used by the renderer are ready (bounded). */
export async function ensureFonts(timeoutMs = 4000): Promise<boolean> {
  if (typeof document === 'undefined' || !document.fonts) return false
  const loads = Promise.all([
    document.fonts.load(`600 64px ${FONT_STACK.serif}`, 'AUREL Golden Hour'),
    document.fonts.load(`500 64px ${FONT_STACK.serif}`, 'Golden Hour'),
    document.fonts.load(`400 32px ${FONT_STACK.sans}`, 'Discover the collection'),
  ]).then(() => true)
  const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs))
  return Promise.race([loads, timeout])
}
