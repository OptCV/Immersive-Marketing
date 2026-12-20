import type { Role } from '../../core/schema.ts'

type IconProps = { size?: number }
const svg = (size: number, children: React.ReactNode) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {children}
  </svg>
)

export function RoleIcon({ role, size = 16 }: { role: Role } & IconProps) {
  switch (role) {
    case 'background':
      return svg(size, <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 16l5-5 4 4 3-3 6 6" /></>)
    case 'atmosphere':
      return svg(size, <><circle cx="7" cy="8" r="1.3" /><circle cx="16" cy="6" r="1" /><circle cx="12" cy="13" r="1.6" /><circle cx="6" cy="17" r="1" /><circle cx="18" cy="16" r="1.3" /></>)
    case 'subject':
      return svg(size, <><rect x="9.5" y="2.5" width="5" height="4" rx="1" /><path d="M10 6.5v2L6 11v9.5h12V11l-4-2.5v-2" /></>)
    case 'visualEffects':
      return svg(size, <path d="M12 3l1.8 5.6L19.5 10l-5.7 1.6L12 17l-1.8-5.4L4.5 10l5.7-1.4z" />)
    case 'branding':
      return svg(size, <><path d="M5 6V4h14v2" /><path d="M12 4v16" /><path d="M9 20h6" /></>)
    case 'environmentalLighting':
      return svg(size, <><rect x="7" y="5" width="10" height="14" rx="1" /><path d="M3.5 8v8M20.5 8v8M10 2.5h4M10 21.5h4" /></>)
  }
}

export const EyeIcon = ({ off, size = 16 }: { off?: boolean } & IconProps) =>
  svg(size, off ? <><path d="M3 3l18 18" /><path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a15 15 0 0 1-3 3.4M6.6 7.6C4.3 9.1 3 12 3 12s4 6 9 6a8.6 8.6 0 0 0 4-1" /></> : <><path d="M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6z" /><circle cx="12" cy="12" r="2.6" /></>)
export const SoloIcon = ({ size = 16 }: IconProps) => svg(size, <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></>)
export const PlayIcon = ({ size = 18 }: IconProps) => svg(size, <path d="M7 4.5v15l12-7.5z" fill="currentColor" />)
export const PauseIcon = ({ size = 18 }: IconProps) => svg(size, <><rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" /><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" /></>)
export const StepBackIcon = ({ size = 18 }: IconProps) => svg(size, <><path d="M17 5l-9 7 9 7z" /><path d="M6 5v14" /></>)
export const StepForwardIcon = ({ size = 18 }: IconProps) => svg(size, <><path d="M7 5l9 7-9 7z" /><path d="M18 5v14" /></>)
export const HomeIcon = ({ size = 18 }: IconProps) => svg(size, <><path d="M5 5v14" /><path d="M19 5l-10 7 10 7z" /></>)
export const LoopIcon = ({ size = 16 }: IconProps) => svg(size, <><path d="M17 2l3 3-3 3" /><path d="M4 11V9a4 4 0 0 1 4-4h12" /><path d="M7 22l-3-3 3-3" /><path d="M20 13v2a4 4 0 0 1-4 4H4" /></>)
export const ChevronIcon = ({ open, size = 14 }: { open: boolean } & IconProps) => svg(size, <path d={open ? 'M6 9l6 6 6-6' : 'M9 6l6 6-6 6'} />)
export const ZonesIcon = ({ size = 16 }: IconProps) => svg(size, <><rect x="7" y="6" width="10" height="12" rx="1" /><path d="M4 6v.01M4 10v.01M4 14v.01M4 18v.01M20 6v.01M20 10v.01M20 14v.01M20 18v.01M9 3v.01M12 3v.01M15 3v.01M9 21v.01M12 21v.01M15 21v.01" strokeWidth={2.6} /></>)
export const LightIcon = ({ size = 16 }: IconProps) => svg(size, <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>)
export const ScreenIcon = ({ size = 16 }: IconProps) => svg(size, <><rect x="7" y="3" width="10" height="18" rx="1.5" /><path d="M3 8V4M3 4h4M21 16v4M21 20h-4" /></>)
