import { checkHealth, openInitial, openProject, redo, saveAsCopy, saveProject, undo } from '../api.ts'
import { actions, store, useStudio } from '../store.ts'
import { NEUTRAL_VIEWER } from '../../core/evaluate.ts'
import { LightIcon, ScreenIcon, ZonesIcon } from './icons.tsx'

export function Toolbar() {
  const project = useStudio((s) => s.base)
  const health = useStudio((s) => s.health)
  const drawer = useStudio((s) => s.drawer)
  const readOnly = useStudio((s) => s.readOnly)
  const dirty = useStudio((s) => s.dirty)
  const save = useStudio((s) => s.save)
  const revision = useStudio((s) => s.saved?.revision)
  const canUndo = useStudio((s) => s.undoStack.length > 0)
  const canRedo = useStudio((s) => s.redoStack.length > 0)
  const status = readOnly ? 'Reference · read-only' : save.status === 'saving' ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'
  return (
    <header className="toolbar">
      <div className="brand" aria-label="Immersive Studio by Velazquez Dev">
        <span className="brand-mark" aria-hidden="true" />
        <span className="brand-name">Immersive Studio</span>
      </div>
      <button type="button" className="button" onClick={() => store.set({ dialog: 'projects' })} title="Open, duplicate or create campaigns">
        Projects
      </button>
      <button type="button" className="drawer-toggle layers-toggle" aria-pressed={drawer === 'layers'} onClick={() => store.set({ drawer: drawer === 'layers' ? 'none' : 'layers' })}>
        Roles
      </button>
      {project && (
        <div className="identity">
          <h1 className="title">{project.campaign.title}</h1>
          {revision !== undefined && <span className="tag">r{revision}</span>}
          <span className={`tag save-state ${dirty ? 'is-dirty' : ''} ${readOnly ? 'subtle' : ''}`} role="status" data-testid="save-state">
            {status}
          </span>
        </div>
      )}
      <div className="spacer" />
      {!readOnly && (
        <div className="button-group" role="group" aria-label="Edit history">
          <button type="button" className="button" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">
            Undo
          </button>
          <button type="button" className="button" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)">
            Redo
          </button>
          <button type="button" className="button primary-solid" onClick={() => void saveProject()} disabled={!dirty || save.status === 'saving'} title="Save a new revision (Ctrl+S)">
            Save
          </button>
        </div>
      )}
      <span className="context-label" title="Editable source preview. Package review and installed playback arrive in M4.">
        Source preview
      </span>
      <button type="button" className="button" onClick={() => store.set({ dialog: 'export' })} disabled={!project} title="Render the saved revision into a playback package">
        Export
      </button>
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

/** Shown under the toolbar when a save was refused. Never overwrites a newer revision silently. */
export function SaveBanner() {
  const save = useStudio((s) => s.save)
  const source = useStudio((s) => s.source)
  if (save.status === 'conflict' && source?.kind === 'project')
    return (
      <div className="save-banner is-conflict" role="alert">
        <strong>Not saved.</strong> This project was saved elsewhere (now revision {save.currentRevision}). Your changes are still here.
        <button type="button" className="button" onClick={() => void saveAsCopy()}>
          Save my version as a copy
        </button>
        <button
          type="button"
          className="button"
          onClick={() => {
            if (window.confirm('Discard your unsaved changes and open the latest revision?')) {
              store.set({ dirty: false })
              void openProject(source.id)
            }
          }}
        >
          Open the latest revision
        </button>
      </div>
    )
  if (save.status === 'error')
    return (
      <div className="save-banner is-error" role="alert">
        <strong>Not saved.</strong> {save.message}
        {save.issues.length > 0 && <span className="mono"> {save.issues.slice(0, 3).join(' · ')}</span>}
        <button type="button" className="button" onClick={() => void saveProject()}>
          Retry
        </button>
      </div>
    )
  return null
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
            if (store.get().load.status === 'error') void openInitial()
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
  const flattened = useStudio((s) => s.project?.campaign.kind === 'flattened')
  return (
    <div className="stage-bar">
      <span className="badge" title={`The exported package uses the lighting mode chosen in Export (${mode} by default), sampled from the encoded video.`}>
        {flattened ? 'Estimated hybrid light · draft preview' : 'Cinematic light · draft preview'}
      </span>
      <div className="spacer" />
      <button type="button" className={`button toggle ${lightOn ? 'is-on' : ''}`} aria-pressed={lightOn} onClick={() => actions.setLight(!lightOn)}>
        <LightIcon /> Wall light {lightOn ? 'on' : 'off'}
      </button>
      <button type="button" className={`button toggle ${showZones ? 'is-on' : ''}`} aria-pressed={showZones} onClick={() => store.set({ showZones: !showZones })}>
        <ZonesIcon /> Zones
      </button>
      <ViewerControls />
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

/** Simulated viewer (T11): position and proximity for previewing interaction. Never saved. */
function ViewerControls() {
  const viewer = useStudio((s) => s.viewer)
  const set = (patch: Partial<typeof viewer>) => store.set((s) => ({ viewer: { ...s.viewer, present: true, ...patch } }))
  return (
    <div className="viewer-controls" role="group" aria-label="Simulated viewer">
      <button
        type="button"
        className={`button toggle ${viewer.present ? 'is-on' : ''}`}
        aria-pressed={viewer.present}
        title="Preview a viewer's position and distance (temporary; never saved or exported)"
        onClick={() => store.set({ viewer: viewer.present ? NEUTRAL_VIEWER : { ...NEUTRAL_VIEWER, present: true } })}
      >
        Viewer
      </button>
      {viewer.present && (
        <>
          <label className="viewer-slider">
            x
            <input type="range" min={0} max={1} step={0.01} value={viewer.x} aria-label="Viewer position" onChange={(e) => set({ x: Number(e.target.value) })} />
          </label>
          <label className="viewer-slider">
            near
            <input type="range" min={0} max={1} step={0.01} value={viewer.proximity} aria-label="Viewer proximity" onChange={(e) => set({ proximity: Number(e.target.value) })} />
          </label>
          <button type="button" className="button" aria-label="Reset viewer" title="Reset viewer (back to the authored frame)" onClick={() => store.set({ viewer: NEUTRAL_VIEWER })}>
            Reset
          </button>
        </>
      )}
    </div>
  )
}
