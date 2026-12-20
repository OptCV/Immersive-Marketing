// Left panel: the six roles with counts, expandable element rows, and
// temporary hide / solo controls kept separate from saved visibility.
import type { Role } from '../../core/schema.ts'
import { ROLE_INFO, ROLE_ORDER } from '../roles.ts'
import { actions, inspectionActive, useStudio } from '../store.ts'
import { ChevronIcon, EyeIcon, RoleIcon, SoloIcon } from './icons.tsx'

export function LayersPanel() {
  const project = useStudio((s) => s.project)
  const inspection = useStudio((s) => s.inspection)
  const selection = useStudio((s) => s.selection)
  const expanded = useStudio((s) => s.expandedRoles)
  if (!project) return null

  const itemsFor = (role: Role): { id: string; label: string; kind: 'element' | 'cue'; savedHidden: boolean }[] =>
    role === 'environmentalLighting'
      ? project.lighting.cues.map((c) => ({ id: c.id, label: `${c.id}`, kind: 'cue', savedHidden: false }))
      : project.elements.filter((e) => e.role === role).map((e) => ({ id: e.id, label: e.id, kind: 'element', savedHidden: !e.visible }))

  const soloActive = inspection.soloRoles.length + inspection.soloElements.length > 0

  return (
    <nav className="panel layers" aria-label="Layers by role">
      <header className="panel-head">
        <h2>Roles</h2>
        <button type="button" className="text-button" onClick={actions.resetInspection} disabled={!inspectionActive(inspection)}>
          Reset view
        </button>
      </header>
      <div className={`row campaign-row ${selection.kind === 'project' ? 'is-selected' : ''}`}>
        <button type="button" className="row-main" aria-current={selection.kind === 'project' || undefined} onClick={() => actions.select({ kind: 'project' })}>
          <span className="row-label">Campaign settings</span>
          <span className="muted small">title · palette</span>
        </button>
      </div>
      {project.campaign.kind === 'flattened' && (
        <p className="flattened-note" role="note">
          <strong>Flattened video.</strong> The artwork is baked into one video, so background, atmosphere, product, effects and branding cannot be separated, hidden or
          replaced. You can author wall-light cues, use ambient light sampled from the video, and export.
        </p>
      )}
      <ul className="role-list">
        {ROLE_ORDER.map((role) => {
          const items = itemsFor(role)
          const info = ROLE_INFO[role]
          const isOpen = expanded.includes(role)
          const hidden = inspection.hiddenRoles.includes(role)
          const solo = inspection.soloRoles.includes(role)
          const dimmed = hidden || (soloActive && !solo)
          const selected = selection.kind === 'role' && selection.role === role
          return (
            <li key={role} className={`role ${dimmed ? 'is-dimmed' : ''}`} data-role={role}>
              <div className={`row role-row ${selected ? 'is-selected' : ''}`}>
                <button type="button" className="icon-button chevron" aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${info.label}`} aria-expanded={isOpen} onClick={() => actions.toggleExpanded(role)}>
                  <ChevronIcon open={isOpen} />
                </button>
                <button type="button" className="row-main" onClick={() => actions.select({ kind: 'role', role })} aria-current={selected || undefined}>
                  <span className="role-icon">
                    <RoleIcon role={role} />
                  </span>
                  <span className="row-label">{info.label}</span>
                  <span className="count" aria-label={`${items.length} ${role === 'environmentalLighting' ? 'cues' : 'elements'}`}>
                    {items.length}
                  </span>
                </button>
                <button
                  type="button"
                  className={`icon-button toggle ${hidden ? 'is-on' : ''}`}
                  aria-pressed={hidden}
                  aria-label={`Hide ${info.label} in preview`}
                  title={role === 'environmentalLighting' ? 'Turn the simulated wall light off (temporary)' : 'Hide in preview (temporary)'}
                  onClick={() => actions.toggleHiddenRole(role)}
                >
                  <EyeIcon off={hidden} />
                </button>
                <button
                  type="button"
                  className={`icon-button toggle ${solo ? 'is-on' : ''}`}
                  aria-pressed={solo}
                  aria-label={`Solo ${info.label}`}
                  title="Solo (temporary)"
                  onClick={() => actions.toggleSoloRole(role)}
                >
                  <SoloIcon />
                </button>
              </div>
              {isOpen && (
                <ul className="element-list">
                  {items.map((item) => {
                    const isSel = selection.kind === item.kind && 'id' in selection && selection.id === item.id
                    const elHidden = item.kind === 'element' && inspection.hiddenElements.includes(item.id)
                    const elSolo = item.kind === 'element' && inspection.soloElements.includes(item.id)
                    return (
                      <li key={item.id}>
                        <div className={`row element-row ${isSel ? 'is-selected' : ''}`}>
                          <button type="button" className="row-main" aria-current={isSel || undefined} onClick={() => actions.select(item.kind === 'cue' ? { kind: 'cue', id: item.id } : { kind: 'element', id: item.id })}>
                            <span className="row-label mono">{item.label}</span>
                            {item.savedHidden && <span className="tag">saved hidden</span>}
                          </button>
                          {item.kind === 'element' && (
                            <>
                              <button type="button" className={`icon-button toggle small ${elHidden ? 'is-on' : ''}`} aria-pressed={elHidden} aria-label={`Hide ${item.id} in preview`} onClick={() => actions.toggleHiddenElement(item.id)}>
                                <EyeIcon off={elHidden} size={14} />
                              </button>
                              <button type="button" className={`icon-button toggle small ${elSolo ? 'is-on' : ''}`} aria-pressed={elSolo} aria-label={`Solo ${item.id}`} onClick={() => actions.toggleSoloElement(item.id)}>
                                <SoloIcon size={14} />
                              </button>
                            </>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
      <p className="panel-note">Hide and solo are temporary inspection tools. They are never saved or exported.</p>
    </nav>
  )
}
