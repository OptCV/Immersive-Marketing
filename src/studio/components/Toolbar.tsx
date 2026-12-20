import { checkHealth, loadReference } from '../api.ts'
import { actions, store, useStudio } from '../store.ts'
import { LightIcon, ScreenIcon, ZonesIcon } from './icons.tsx'

export function Toolbar() {
  const project = useStudio((s) => s.base)
  const health = useStudio((s) => s.health)
  const drawer = useStudio((s) => s.drawer)
  return (
    <header className="toolbar">
      <div className="brand" aria-label="Immersive Studio by Velazquez Dev">
        <span className="brand-mark" aria-hidden="true" />
        <span className="brand-name">Immersive Studio</span>
      </div>
      <button type="button" className="drawer-toggle layers-toggle" aria-pressed={drawer === 'layers'} onClick={() => store.set({ drawer: drawer === 'layers' ? 'none' : 'layers' })}>
        Roles
      </button>
      {project && (
        <div className="identity">
          <h1 className="title">{project.campaign.title}</h1>
          <span className="tag">r{project.campaign.revision}</span>
          <span className="tag subtle" title="The reference example is read-only. Saving arrives in M2 (T04).">
            Reference · saved
          </span>
        </div>
      )}
      <div className="spacer" />
      <span className="context-label" title="Editable source preview. Package review and installed playback arrive in M4.">
        Source preview
      </span>
      <button
        type="button"
        className="button primary-outline"
        onClick={() => {
          store.set({ view: 'clean' })
          document.documentElement.requestFullscreen?.().catch(() => undefined)
        }}
        title="Play the clean advertisement fullscreen. Press Escape to return."
      >
        <ScreenIcon /> Clean screen
      </button>
      <button type="button" className="drawer-toggle inspector-toggle" aria-pressed={drawer === 'inspector'} onClick={() => store.set({ drawer: drawer === 'inspector' ? 'none' : 'inspector' })}>
        Inspector
      </button>
      <HealthChip health={health} />
    </header>
  )
}

function HealthChip({ health }: { health: ReturnType<typeof store.get>['health'] }) {
  if (health.status === 'checking') return <span className="health" role="status">Checking service…</span>
  if (health.status === 'error')
    return (
      <span className="health is-error" role="alert">
        <span className="dot" aria-hidden="true" /> Service unreachable
        <button
          type="button"
          className="text-button"
          title={health.message}
          onClick={() => {
            void checkHealth()
            // Recover a campaign that failed to open while the service was down.
            if (store.get().load.status === 'error') void loadReference()
          }}
        >
          Retry
        </button>
      </span>
    )
  const missing = health.missingOptional.map((t) => `${t.name} (${t.neededBy})`).join(', ')
  return (
    <span
      className="health is-ok"
      role="status"
      data-testid="health"
      title={`Local service ${health.version}, ${health.mode} mode. Output: ${health.outputMode}.${missing ? ` Optional tools missing: ${missing}.` : ''}`}
    >
      <span className="dot" aria-hidden="true" /> Local service {health.version} · {health.outputMode}
    </span>
  )
}

export function StageBar() {
  const lightOn = useStudio((s) => !s.inspection.hiddenRoles.includes('environmentalLighting'))
  const showZones = useStudio((s) => s.showZones)
  const zoom = useStudio((s) => s.zoom)
  const mode = useStudio((s) => s.project?.lighting.mode)
  return (
    <div className="stage-bar">
      <span className="badge" title={`The final package will use ${mode} lighting, which also samples the rendered video (M3).`}>
        Cinematic light · draft preview
      </span>
      <div className="spacer" />
      <button type="button" className={`button toggle ${lightOn ? 'is-on' : ''}`} aria-pressed={lightOn} onClick={() => actions.setLight(!lightOn)}>
        <LightIcon /> Wall light {lightOn ? 'on' : 'off'}
      </button>
      <button type="button" className={`button toggle ${showZones ? 'is-on' : ''}`} aria-pressed={showZones} onClick={() => store.set({ showZones: !showZones })}>
        <ZonesIcon /> Zones
      </button>
      <div className="segmented" role="group" aria-label="Zoom">
        <button type="button" aria-pressed={zoom === 'fit'} onClick={() => store.set({ zoom: 'fit' })}>
          Fit
        </button>
        <button type="button" aria-pressed={zoom === 'actual'} onClick={() => store.set({ zoom: 'actual' })} title="One canvas pixel per device pixel">
          100%
        </button>
      </div>
    </div>
  )
}
