// Right panel: properties of the current selection, values at the current
// frame, and the shared-marker experiment. The reference project is read-only;
// editing and saving arrive with T04.
import { useMemo, useState, useEffect } from 'react'
import { evaluateScene, type DrawOp } from '../../core/evaluate.ts'
import { markerLinks } from '../../core/links.ts'
import { formatTimecode } from '../../core/time.ts'
import { cueSpan, cueState } from '../../lighting/cues.ts'
import type { ResolvedElement, ValidatedProject } from '../../core/validate.ts'
import { resetMarker, setMarkerExperiment } from '../api.ts'
import { playback } from '../playback.ts'
import { ROLE_INFO } from '../roles.ts'
import { actions, useStudio } from '../store.ts'

const fmt = (n: number, digits = 3) => (Number.isInteger(n) ? String(n) : n.toFixed(digits))
const vec = (v: readonly number[] | undefined, fallback: string) => (v ? `[${v.map((n) => fmt(n)).join(', ')}]` : fallback)

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function Swatch({ color }: { color: string }) {
  return <span className="swatch" style={{ background: color }} aria-hidden="true" />
}

export function Inspector() {
  const project = useStudio((s) => s.project)
  const selection = useStudio((s) => s.selection)
  if (!project) return null
  return (
    <aside className="panel inspector" aria-label="Inspector">
      <header className="panel-head">
        <h2>Inspector</h2>
        <span className="tag subtle" title="Editing and saving arrive in M2 (T04)">
          read-only reference
        </span>
      </header>
      <div className="inspector-body">
        {selection.kind === 'project' && <ProjectInfo project={project} />}
        {selection.kind === 'role' && <RoleInfo project={project} role={selection.role} />}
        {selection.kind === 'element' && project.elementsById[selection.id] && <ElementInfo project={project} el={project.elementsById[selection.id]!} />}
        {selection.kind === 'cue' && <CueInfo project={project} id={selection.id} />}
        {selection.kind === 'marker' && <MarkerInfo project={project} name={selection.name} />}
      </div>
    </aside>
  )
}

function ProjectInfo({ project }: { project: ValidatedProject }) {
  const c = project.campaign
  const warnings = useStudio((s) => s.load.warnings)
  const overflow = useStudio((s) => s.textOverflow)
  return (
    <section>
      <h3>{c.title}</h3>
      <dl className="fields">
        <Field label="Source">
          <span className="mono">{c.id}</span> · r{c.revision}
        </Field>
        <Field label="Template">{c.template ? `${c.template.id} v${c.template.version}` : '—'}</Field>
        <Field label="Canvas">
          {c.canvas.width} × {c.canvas.height} · {c.fps} fps
        </Field>
        <Field label="Duration">
          {c.frameCount} frames · {formatTimecode(c.frameCount, c.fps)} · {c.loop ? 'loops' : 'plays once'}
        </Field>
        <Field label="Seed">{c.seed}</Field>
        <Field label="Lighting">
          {project.lighting.mode} (final build) · {project.lighting.layout.join(' / ')} zones
        </Field>
      </dl>
      <h4>Palette</h4>
      <ul className="palette">
        {Object.entries(c.palette).map(([slot, color]) => (
          <li key={slot}>
            <Swatch color={color} />
            <span className="mono">{slot}</span>
            <span className="muted mono">{color}</span>
          </li>
        ))}
      </ul>
      {(warnings.length > 0 || overflow.length > 0) && (
        <>
          <h4>Warnings</h4>
          <ul className="issues">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
            {overflow.map((id) => (
              <li key={id}>scene.json · {id} · text is wider than the safe margin</li>
            ))}
          </ul>
        </>
      )}
      <p className="panel-note">
        Select a role, element, cue or marker to inspect it. The simulated glow shows spatial intent and timing; it cannot predict a real
        wall’s reflectivity or brightness.
      </p>
    </section>
  )
}

function RoleInfo({ project, role }: { project: ValidatedProject; role: keyof typeof ROLE_INFO }) {
  const info = ROLE_INFO[role]
  const items = role === 'environmentalLighting' ? project.lighting.cues.map((c) => c.id) : project.elements.filter((e) => e.role === role).map((e) => e.id)
  return (
    <section>
      <h3>{info.label}</h3>
      <p className="rule">{info.rule}</p>
      <ul className="link-list">
        {items.map((id) => (
          <li key={id}>
            <button type="button" className="link" onClick={() => actions.select(role === 'environmentalLighting' ? { kind: 'cue', id } : { kind: 'element', id })}>
              {id}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function useEvaluated(project: ValidatedProject) {
  const frame = useStudio((s) => s.frame)
  const inspection = useStudio((s) => s.inspection)
  return useMemo(() => evaluateScene(project, frame, undefined, inspection), [project, frame, inspection])
}

function ElementInfo({ project, el }: { project: ValidatedProject; el: ResolvedElement }) {
  const scene = useEvaluated(project)
  const status = scene.status[el.id]
  const op = scene.ops.find((o) => o.elementId === el.id) as DrawOp | undefined
  const asset = el.kind === 'asset' ? project.assets[el.assetId] : undefined
  const dependents = project.elements.filter((e) => 'subjectId' in e && e.subjectId === el.id)
  return (
    <section>
      <h3 className="mono">{el.id}</h3>
      <p className="muted">
        {ROLE_INFO[el.role].label} · {el.kind}
      </p>
      <dl className="fields">
        <Field label="Now">
          <span className={`status status-${status?.status}`}>{status?.status ?? '—'}</span>
          {status?.reason && <span className="muted"> · {status.reason}</span>}
        </Field>
        <Field label="Saved">{el.visible ? 'visible' : 'hidden'}</Field>
        <Field label="Draw order">z {el.z}</Field>
        <Field label="Interval">
          {el.interval[0]}–{el.interval[1] - 1}
        </Field>
        {el.position && <Field label="Position">{vec(el.position, '')}</Field>}
        {el.anchor && <Field label="Anchor">{vec(el.anchor, '')}</Field>}
        {el.kind === 'asset' && el.box && <Field label="Box">{vec(el.box, '')}</Field>}
        {el.kind === 'asset' && <Field label="Fit">{el.fit ?? 'contain'}</Field>}
        {el.opacity !== undefined && <Field label="Opacity">{fmt(el.opacity)}</Field>}
        {op && <Field label="Opacity now">{fmt(op.opacity)}</Field>}
        {op?.type === 'glint' && <Field label="Progress now">{fmt(op.progress)}</Field>}
        {op?.type === 'trail' && (
          <Field label="Trail now">
            strength {fmt(op.intensity)} · head {fmt(op.head)} · tail {fmt(op.tail)}
          </Field>
        )}
        {asset && 'generator' in asset && (
          <Field label="Artwork">
            built-in <span className="mono">{asset.generator}</span>
            {'shape' in asset && ` · ${asset.shape}`}
            {'count' in asset && ` · ${asset.count} particles`}
            {'overscan' in asset && ` · overscan ${asset.overscan}`}
            {el.kind === 'asset' && el.plane && ` · ${el.plane} plane`}
          </Field>
        )}
        {el.kind === 'text' && (
          <>
            <Field label="Copy">“{el.content}”</Field>
            <Field label="Size">{fmt(el.fontSize)} of height</Field>
          </>
        )}
        {'colorSlot' in el && el.colorSlot && (
          <Field label="Color">
            <Swatch color={project.campaign.palette[el.colorSlot] ?? '#000'} /> <span className="mono">{el.colorSlot}</span>
          </Field>
        )}
        {'subjectId' in el && el.subjectId && (
          <Field label="Bound to">
            <button type="button" className="link mono" onClick={() => actions.select({ kind: 'element', id: el.subjectId! })}>
              {el.subjectId}
            </button>
            {'binding' in el && <span className="muted"> · {el.binding}</span>}
          </Field>
        )}
        {el.kind === 'trail' && (
          <Field label="Peak">
            <button type="button" className="link mono" onClick={() => actions.select({ kind: 'marker', name: el.peakMarker })}>
              {el.peakMarker}
            </button>{' '}
            · −{el.attackFrames} / +{el.releaseFrames} frames · {el.edge} edge
          </Field>
        )}
        {dependents.length > 0 && (
          <Field label="Dependents">
            {dependents.map((d, i) => (
              <span key={d.id}>
                {i > 0 && ', '}
                <button type="button" className="link mono" onClick={() => actions.select({ kind: 'element', id: d.id })}>
                  {d.id}
                </button>
              </span>
            ))}
          </Field>
        )}
      </dl>
      {Object.entries(el.resolvedTracks).map(([prop, keys]) => (
        <div key={prop} className="track">
          <h4>
            {prop} keys
          </h4>
          <ol className="keys">
            {keys!.map((k, i) => {
              const raw = el.tracks?.[prop as keyof typeof el.tracks]?.[i]
              const viaMarker = raw && typeof raw.at === 'object' ? raw.at.marker : undefined
              return (
                <li key={i}>
                  <button type="button" className="link mono" onClick={() => playback.seek(k.at)} aria-label={`Seek to frame ${k.at}`}>
                    {k.at}
                  </button>
                  <span className="mono"> → {fmt(k.value)}</span>
                  {viaMarker && <span className="tag">{viaMarker}</span>}
                </li>
              )
            })}
          </ol>
        </div>
      ))}
    </section>
  )
}

function CueInfo({ project, id }: { project: ValidatedProject; id: string }) {
  const frame = useStudio((s) => s.frame)
  const cue = project.lighting.cues.find((c) => c.id === id)
  if (!cue) return <p className="muted">Cue {id} is not in this project.</p>
  const ctx = { markers: project.markers, frameCount: project.campaign.frameCount, loop: project.campaign.loop }
  const span = cueSpan(cue, ctx)
  const state = cueState(cue, frame, ctx)
  return (
    <section>
      <h3 className="mono">{cue.id}</h3>
      <p className="muted">Environmental Lighting · {cue.effect}</p>
      <dl className="fields">
        <Field label="Target">
          {cue.target.edge} edge · {fmt(cue.target.from)} → {fmt(cue.target.to)}
        </Field>
        <Field label="Color">
          <Swatch color={cue.color} /> <span className="mono">{cue.color}</span>
        </Field>
        <Field label="Intensity">{fmt(cue.intensity)}</Field>
        <Field label="Priority">{cue.priority}</Field>
        <Field label="Timing">
          {cue.effect === 'bloom' ? (
            <>
              peak at{' '}
              <button type="button" className="link mono" onClick={() => actions.select({ kind: 'marker', name: cue.peakMarker })}>
                {cue.peakMarker}
              </button>{' '}
              ({span.peak}) · −{cue.attackFrames} / +{cue.releaseFrames}
            </>
          ) : (
            <>
              frames {span.start}–{span.end - 1}
              {cue.effect === 'hold' && ` · fade ${cue.fadeInFrames} in / ${cue.fadeOutFrames} out`}
            </>
          )}
        </Field>
        <Field label="Envelope now">{fmt(state.temporal)}</Field>
        <Field label="Blend">
          {cue.blend ?? 'mix'} · {cue.easing ?? 'smoothstep'}
        </Field>
      </dl>
      <p className="panel-note">Preview uses authored cinematic light (draft). The final build uses {project.lighting.mode} mode, which also samples the rendered video (M3).</p>
    </section>
  )
}

function MarkerInfo({ project, name }: { project: ValidatedProject; name: string }) {
  const base = useStudio((s) => s.base)
  const error = useStudio((s) => s.markerError)
  const value = project.markers[name]
  const saved = base?.markers[name]
  const [draft, setDraft] = useState(String(value ?? ''))
  useEffect(() => setDraft(String(value ?? '')), [value])
  if (value === undefined || saved === undefined) return <p className="muted">Marker {name} is not defined.</p>
  const links = markerLinks(project, name)
  const max = project.campaign.frameCount - 1
  const commit = (raw: string) => {
    const n = Number(raw)
    if (raw.trim() === '' || !Number.isInteger(n) || n < 0 || n > max) {
      setDraft(String(value))
      actions.announce(`Marker must be a whole frame from 0 to ${max}.`)
      return
    }
    if (setMarkerExperiment(name, n)) actions.announce(`${name} moved to frame ${n} for preview.`)
  }
  const changed = value !== saved
  return (
    <section>
      <h3 className="mono">{name}</h3>
      <p className="muted">Shared marker · one value moves every linked event</p>
      <div className="marker-editor">
        <label htmlFor="marker-input">Frame</label>
        <input
          id="marker-input"
          type="number"
          inputMode="numeric"
          min={0}
          max={max}
          step={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit((e.target as HTMLInputElement).value)
          }}
        />
        <span className="muted">{(value / project.campaign.fps).toFixed(2)} s</span>
        <button type="button" className="button" onClick={() => resetMarker(name)} disabled={!changed}>
          Reset to {saved}
        </button>
      </div>
      {changed && <p className="experiment">Preview experiment: saved value is {saved}. Not saved or exported.</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <h4>Linked events</h4>
      <ul className="links">
        {links.map((l) => (
          <li key={`${l.file}${l.owner}${l.field}`}>
            <span className={`lane-dot ${l.file === 'cues.json' ? 'wall' : 'screen'}`} aria-hidden="true" />
            <button
              type="button"
              className="link mono"
              onClick={() => actions.select(l.file === 'cues.json' ? { kind: 'cue', id: l.owner } : { kind: 'element', id: l.owner })}
            >
              {l.owner}
            </button>{' '}
            <span className="muted">
              {l.field} · frame {l.frame}
            </span>
          </li>
        ))}
      </ul>
      <button type="button" className="button" onClick={() => playback.seek(value)}>
        Go to {name} ({value})
      </button>
    </section>
  )
}
