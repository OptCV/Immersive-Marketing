// Right panel: properties of the current selection. For workspace projects the
// fields edit the draft (one validated edit per commit, undoable). The
// reference campaign stays read-only; its marker can only be tried temporarily.
import { useEffect, useMemo, useRef, useState } from 'react'
import { pruneUnusedAssets, setMarker, setPaletteColor, updateCampaign, updateCue, updateElement, upsertAsset } from '../../core/edits.ts'
import { evaluateScene, type DrawOp } from '../../core/evaluate.ts'
import { markerLinks } from '../../core/links.ts'
import type { Cue } from '../../core/schema.ts'
import { formatTimecode } from '../../core/time.ts'
import { cueSpan, cueState } from '../../lighting/cues.ts'
import type { ResolvedElement, SourceDocuments, ValidatedProject } from '../../core/validate.ts'
import { applyEdit, createFromReference, openProject, resetMarker, saveAsInteractiveCopy, setMarkerExperiment, uploadImage } from '../api.ts'
import { playback } from '../playback.ts'
import { ROLE_INFO } from '../roles.ts'
import { actions, useStudio } from '../store.ts'
import { CheckField, ColorField, NumberField, SelectField, TextField } from './fields.tsx'
import { SimulatorPanel } from './SimulatorPanel.tsx'
import { ModelArtwork, VariantsSection } from './ModelInspector.tsx'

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

const setEl = (id: string, patch: Record<string, unknown>, label: string) => applyEdit((d) => updateElement(d, id, patch), label)

export function Inspector() {
  const project = useStudio((s) => s.project)
  const selection = useStudio((s) => s.selection)
  const readOnly = useStudio((s) => s.readOnly)
  const editError = useStudio((s) => s.editError)
  if (!project) return null
  return (
    <aside className="panel inspector" aria-label="Inspector">
      <header className="panel-head">
        <h2>Inspector</h2>
        {readOnly ? (
          <span className="tag subtle" title="Duplicate the reference to edit it">
            read-only reference
          </span>
        ) : (
          <span className="tag">editable</span>
        )}
      </header>
      {readOnly && <ReadOnlyBanner />}
      {editError && (
        <p className="error inspector-error" role="alert">
          {editError}
        </p>
      )}
      <div className="inspector-body">
        <SimulatorPanel />
        {selection.kind === 'project' && <ProjectInfo project={project} />}
        {selection.kind === 'role' && <RoleInfo project={project} role={selection.role} />}
        {selection.kind === 'element' && project.elementsById[selection.id] && <ElementInfo project={project} el={project.elementsById[selection.id]!} />}
        {selection.kind === 'cue' && <CueInfo project={project} id={selection.id} />}
        {selection.kind === 'marker' && <MarkerInfo project={project} name={selection.name} />}
      </div>
    </aside>
  )
}

function ReadOnlyBanner() {
  const [busy, setBusy] = useState(false)
  return (
    <div className="readonly-banner">
      <p>The reference campaign is read-only. Duplicate it to edit, save and reopen your own copy.</p>
      <button
        type="button"
        className="button primary-solid"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          try {
            const id = await createFromReference('aurel')
            await openProject(id)
          } catch (error) {
            actions.announce((error as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        Duplicate to edit
      </button>
    </div>
  )
}

function ProjectInfo({ project }: { project: ValidatedProject }) {
  const c = project.campaign
  const warnings = useStudio((s) => s.load.warnings)
  const overflow = useStudio((s) => s.textOverflow)
  const assetErrors = useStudio((s) => s.assetErrors)
  const readOnly = useStudio((s) => s.readOnly)
  const allWarnings = [
    ...warnings,
    ...overflow.map((id) => `scene.json · ${id} · text is wider than the safe margin`),
    ...Object.entries(assetErrors).map(([path, why]) => `${path} · ${why}`),
  ]
  return (
    <section>
      {readOnly ? <h3>{c.title}</h3> : <TextField label="Title" value={c.title} maxLength={120} onCommit={(title) => applyEdit((d) => updateCampaign(d, { title }), 'Title changed')} />}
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
        <Field label="Kind">{c.kind === 'flattened' ? 'flattened video' : 'layered'}</Field>
        {c.video && (
          <Field label="Input video">
            {c.video.original ? `${c.video.original.name || 'video'} · ${c.video.original.width}×${c.video.original.height} · ${c.video.original.seconds.toFixed(2)} s · ` : ''}
            {c.video.fit === 'contain' ? 'fitted inside (padding is never sampled for light)' : 'cropped to fill'}
          </Field>
        )}
        {c.kind === 'layered' && <Field label="Seed">{c.seed}</Field>}
        <Field label="Lighting">
          {project.lighting.mode} (final build) · {project.lighting.layout.join(' / ')} zones
        </Field>
      </dl>
      <h4>Palette</h4>
      {readOnly ? (
        <ul className="palette">
          {Object.entries(c.palette).map(([slot, color]) => (
            <li key={slot}>
              <Swatch color={color} />
              <span className="mono">{slot}</span>
              <span className="muted mono">{color}</span>
            </li>
          ))}
        </ul>
      ) : (
        Object.entries(c.palette).map(([slot, color]) => (
          <ColorField key={slot} label={`Palette ${slot}`} value={color} onCommit={(hex) => applyEdit((d) => setPaletteColor(d, slot, hex), `Palette ${slot} changed`)} />
        ))
      )}
      <VariantsSection project={project} />
      {!readOnly && project.major < 2 && (
        <p className="muted small">
          Source version {String((project.source.campaign as { version?: string }).version)} ·{' '}
          <button type="button" className="link-button" onClick={() => void saveAsInteractiveCopy()}>
            Save as interactive copy
          </button>{' '}
          to use 3D products and viewer variants (the original stays unchanged).
        </p>
      )}
      {allWarnings.length > 0 && (
        <>
          <h4>Warnings</h4>
          <ul className="issues">
            {allWarnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </>
      )}
      <p className="panel-note">
        Select a role, element, cue or marker to inspect it. The simulated glow shows spatial intent and timing; it cannot predict a real wall’s reflectivity or brightness.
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

function savedElement(saved: SourceDocuments | undefined, id: string): Record<string, unknown> | undefined {
  const list = (saved?.scene as { elements?: Record<string, unknown>[] } | undefined)?.elements
  return list?.find((e) => e.id === id)
}

function ElementInfo({ project, el }: { project: ValidatedProject; el: ResolvedElement }) {
  const scene = useEvaluated(project)
  const readOnly = useStudio((s) => s.readOnly)
  const saved = useStudio((s) => s.saved)
  const draft = useStudio((s) => s.draft)
  const status = scene.status[el.id]
  const op = scene.ops.find((o) => o.elementId === el.id) as DrawOp | undefined
  const asset = el.kind === 'asset' ? project.assets[el.assetId] : undefined
  const dependents = project.elements.filter((e) => 'subjectId' in e && e.subjectId === el.id)
  const savedEl = savedElement(saved?.documents, el.id)
  const draftEl = savedElement(draft ?? undefined, el.id)
  const changed = !readOnly && savedEl !== undefined && JSON.stringify(savedEl) !== JSON.stringify(draftEl)
  const slots = Object.keys(project.campaign.palette).map((s) => ({ value: s, label: s }))
  const [px, py] = el.position ?? [0.5, 0.5]
  const [ax, ay] = el.anchor ?? [0.5, 0.5]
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
        <Field label="Interval">
          {el.interval[0]}–{el.interval[1] - 1}
        </Field>
        {op && <Field label="Opacity now">{fmt(op.opacity)}</Field>}
        {op?.type === 'glint' && <Field label="Progress now">{fmt(op.progress)}</Field>}
        {op?.type === 'trail' && (
          <Field label="Trail now">
            strength {fmt(op.intensity)} · head {fmt(op.head)} · tail {fmt(op.tail)}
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
        {readOnly && (
          <>
            {el.position && <Field label="Position">{vec(el.position, '')}</Field>}
            {el.anchor && <Field label="Anchor">{vec(el.anchor, '')}</Field>}
            {el.kind === 'asset' && el.box && <Field label="Box">{vec(el.box, '')}</Field>}
            {el.kind === 'text' && <Field label="Copy">“{el.content}”</Field>}
          </>
        )}
        {asset && 'generator' in asset && (
          <Field label="Artwork">
            built-in <span className="mono">{asset.generator}</span>
            {'shape' in asset && ` · ${asset.shape}`}
            {'count' in asset && ` · ${asset.count} particles`}
            {el.kind === 'asset' && el.plane && ` · ${el.plane} plane`}
          </Field>
        )}
        {asset && 'path' in asset && 'width' in asset && (
          <Field label="Artwork">
            <span className="mono">{asset.path}</span> · {asset.width} × {asset.height} · {asset.credit}
          </Field>
        )}
      </dl>

      {!readOnly && (
        <div className="edit-group" role="group" aria-label={`Edit ${el.id}`}>
          <h4>Edit</h4>
          {el.kind === 'text' && (
            <>
              <TextField label="Copy" value={el.content} onCommit={(content) => setEl(el.id, { content }, `${el.id} copy changed`)} />
              <NumberField label="Font size" value={el.fontSize} min={0.005} max={0.3} step={0.001} onCommit={(fontSize) => setEl(el.id, { fontSize }, `${el.id} font size changed`)} />
              <SelectField label="Typeface" value={el.typeface ?? (el.fontSize >= 0.03 ? 'serif' : 'sans')} options={[{ value: 'serif', label: 'Serif (Cormorant Garamond)' }, { value: 'sans', label: 'Sans (Jost)' }]} onCommit={(typeface) => setEl(el.id, { typeface }, `${el.id} typeface changed`)} />
              <SelectField label="Color" value={el.colorSlot} options={slots} onCommit={(colorSlot) => setEl(el.id, { colorSlot }, `${el.id} color changed`)} />
            </>
          )}
          {(el.kind === 'glint' || el.kind === 'trail') && (
            <SelectField label="Color" value={el.colorSlot} options={slots} onCommit={(colorSlot) => setEl(el.id, { colorSlot }, `${el.id} color changed`)} />
          )}
          {el.kind === 'trail' && (
            <>
              <SelectField label="Edge" value={el.edge} options={(['top', 'right', 'bottom', 'left'] as const).map((e) => ({ value: e, label: e }))} onCommit={(edge) => setEl(el.id, { edge }, 'Trail edge changed')} />
              <NumberField label="Attack frames" value={el.attackFrames} min={1} max={180} step={1} integer onCommit={(attackFrames) => setEl(el.id, { attackFrames }, 'Trail attack changed')} />
              <NumberField label="Release frames" value={el.releaseFrames} min={1} max={180} step={1} integer onCommit={(releaseFrames) => setEl(el.id, { releaseFrames }, 'Trail release changed')} />
            </>
          )}
          {(el.kind === 'asset' || el.kind === 'text' || el.kind === 'model3d') && (
            <>
              <NumberField label="Position x" value={px} min={-0.5} max={1.5} step={0.005} onCommit={(x) => setEl(el.id, { position: [x, py] }, `${el.id} moved`)} />
              <NumberField label="Position y" value={py} min={-0.5} max={1.5} step={0.005} onCommit={(y) => setEl(el.id, { position: [px, y] }, `${el.id} moved`)} />
            </>
          )}
          {(el.kind === 'asset' || el.kind === 'model3d') && el.role === 'subject' && (
            <>
              <NumberField label="Anchor x" value={ax} min={0} max={1} step={0.01} onCommit={(x) => setEl(el.id, { anchor: [x, ay] }, 'Anchor changed')} />
              <NumberField label="Anchor y" value={ay} min={0} max={1} step={0.01} onCommit={(y) => setEl(el.id, { anchor: [ax, y] }, 'Anchor changed')} />
              <NumberField label="Box width" value={el.box?.[0] ?? 1} min={0.05} max={2} step={0.01} onCommit={(w) => setEl(el.id, { box: [w, el.box?.[1] ?? 1] }, 'Box changed')} />
              <NumberField label="Box height" value={el.box?.[1] ?? 1} min={0.05} max={2} step={0.01} onCommit={(h) => setEl(el.id, { box: [el.box?.[0] ?? 1, h] }, 'Box changed')} />
            </>
          )}
          {el.kind !== 'shadow' && (
            <>
              <NumberField label="Scale" value={el.scale ?? 1} min={0.1} max={4} step={0.01} onCommit={(scale) => setEl(el.id, { scale: scale === 1 ? undefined : scale }, `${el.id} scaled`)} />
              <NumberField label="Rotation °" value={el.rotation ?? 0} min={-180} max={180} step={0.5} onCommit={(rotation) => setEl(el.id, { rotation: rotation === 0 ? undefined : rotation }, `${el.id} rotated`)} />
            </>
          )}
          <NumberField label="Opacity" value={el.opacity ?? 1} min={0} max={1} step={0.01} onCommit={(opacity) => setEl(el.id, { opacity: opacity === 1 ? undefined : opacity }, `${el.id} opacity changed`)} />
          <NumberField label="Draw order (z)" value={el.z} min={-10000} max={10000} step={1} onCommit={(z) => setEl(el.id, { z }, `${el.id} draw order changed`)} />
          <CheckField label="In saved output" checked={el.visible} onCommit={(visible) => setEl(el.id, { visible }, `${el.id} ${visible ? 'shown' : 'hidden'} in output`)} />
          {el.role === 'subject' && el.kind === 'asset' && <ProductArtwork el={el} project={project} />}
          {el.kind === 'model3d' && <ModelArtwork el={el} project={project} />}
          <button
            type="button"
            className="button"
            disabled={!changed}
            onClick={() => savedEl && applyEdit((d) => updateElement(d, el.id, Object.fromEntries([...Object.keys(draftEl ?? {}).map((k) => [k, undefined]), ...Object.entries(savedEl)])), `${el.id} reverted to saved`)}
          >
            Revert {el.id} to saved
          </button>
        </div>
      )}

      {Object.entries(el.resolvedTracks).map(([prop, keys]) => (
        <div key={prop} className="track">
          <h4>{prop} keys</h4>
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

/** Replace the product: switch built-in silhouette or import a local transparent image. */
function ProductArtwork({ el, project }: { el: Extract<ResolvedElement, { kind: 'asset' }>; project: ValidatedProject }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [credit, setCredit] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'warn' | 'error'; text: string } | null>(null)
  const asset = project.assets[el.assetId]
  const current = asset && 'path' in asset ? 'image' : asset && 'generator' in asset && asset.generator === 'perfumeBottle' ? asset.shape : 'other'
  const useShape = (shape: 'faceted' | 'round') =>
    applyEdit((d) => pruneUnusedAssets(updateElement(upsertAsset(d, { id: 'bottle', generator: 'perfumeBottle', shape }), el.id, { assetId: 'bottle' })), `Product changed to the ${shape} bottle`)
  const importFile = async (file: File) => {
    if (!credit.trim()) {
      setMessage({ kind: 'error', text: 'Enter a credit or source note first.' })
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      const { asset: added, info } = await uploadImage(file, credit)
      const ok = applyEdit((d) => pruneUnusedAssets(updateElement(upsertAsset(d, added), el.id, { assetId: String(added.id) })), `Product replaced with ${file.name}`)
      if (ok)
        setMessage(
          info.hasAlpha
            ? { kind: 'ok', text: `Imported ${info.width} × ${info.height}. The glint, shadow and trail now follow the new product.` }
            : { kind: 'warn', text: `Imported ${info.width} × ${info.height}, but the image has no transparency, so it shows as a rectangle.` },
        )
    } catch (error) {
      setMessage({ kind: 'error', text: (error as Error).message })
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }
  return (
    <div className="product-artwork">
      <h4>Product artwork</h4>
      <SelectField
        label="Product"
        value={current as 'faceted' | 'round' | 'image' | 'other'}
        options={[
          { value: 'faceted', label: 'Built-in faceted bottle' },
          { value: 'round', label: 'Built-in round bottle' },
          ...(current === 'image' ? [{ value: 'image' as const, label: 'Imported image' }] : []),
        ]}
        onCommit={(v) => (v === 'faceted' || v === 'round') && useShape(v)}
      />
      <div className="field edit">
        <label htmlFor="product-credit">Credit</label>
        <input id="product-credit" type="text" maxLength={500} value={credit} placeholder="Source or license note" onChange={(e) => setCredit(e.target.value)} />
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Import product image"
        className="file-input"
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void importFile(file)
        }}
      />
      <p className="panel-note">PNG with transparency works best. The original file is kept unchanged; the project uses a separate working copy.</p>
      {message && (
        <p className={message.kind === 'error' ? 'error' : message.kind === 'warn' ? 'experiment' : 'ok-note'} role={message.kind === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
    </div>
  )
}

function CueInfo({ project, id }: { project: ValidatedProject; id: string }) {
  const frame = useStudio((s) => s.frame)
  const readOnly = useStudio((s) => s.readOnly)
  const cue = project.lighting.cues.find((c) => c.id === id)
  if (!cue) return <p className="muted">Cue {id} is not in this project.</p>
  const ctx = { markers: project.markers, frameCount: project.campaign.frameCount, loop: project.campaign.loop }
  const span = cueSpan(cue, ctx)
  const state = cueState(cue, frame, ctx)
  const setCue = (patch: Partial<Cue> | Record<string, unknown>, label: string) => applyEdit((d) => updateCue(d, cue.id, patch as Record<string, unknown>), label)
  const max = project.campaign.frameCount
  return (
    <section>
      <h3 className="mono">{cue.id}</h3>
      <p className="muted">Environmental Lighting · {cue.effect}</p>
      <dl className="fields">
        <Field label="Target">
          {cue.target.edge} edge · {fmt(cue.target.from)} → {fmt(cue.target.to)}
        </Field>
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
        <Field label="Priority">{cue.priority}</Field>
        <Field label="Blend">
          {cue.blend ?? 'mix'} · {cue.easing ?? 'smoothstep'}
        </Field>
        {readOnly && (
          <>
            <Field label="Color">
              <Swatch color={cue.color} /> <span className="mono">{cue.color}</span>
            </Field>
            <Field label="Intensity">{fmt(cue.intensity)}</Field>
          </>
        )}
      </dl>
      {!readOnly && (
        <div className="edit-group" role="group" aria-label={`Edit cue ${cue.id}`}>
          <h4>Edit</h4>
          <ColorField label="Color" value={cue.color} onCommit={(color) => setCue({ color }, `Cue ${cue.id} color changed`)} />
          <NumberField label="Intensity" value={cue.intensity} min={0} max={1} step={0.01} onCommit={(intensity) => setCue({ intensity }, `Cue ${cue.id} intensity changed`)} />
          <NumberField label="Priority" value={cue.priority} min={-1000} max={1000} step={1} integer onCommit={(priority) => setCue({ priority }, `Cue ${cue.id} priority changed`)} />
          {cue.effect === 'bloom' ? (
            <>
              <NumberField label="Attack frames" value={cue.attackFrames} min={1} max={180} step={1} integer onCommit={(attackFrames) => setCue({ attackFrames }, 'Cue attack changed')} />
              <NumberField label="Release frames" value={cue.releaseFrames} min={1} max={180} step={1} integer onCommit={(releaseFrames) => setCue({ releaseFrames }, 'Cue release changed')} />
            </>
          ) : (
            <>
              <NumberField label="Start frame" value={cue.start} min={0} max={max - 1} step={1} integer onCommit={(start) => setCue({ start }, `Cue ${cue.id} moved`)} />
              <NumberField label="End frame (excl.)" value={cue.end} min={1} max={max} step={1} integer onCommit={(end) => setCue({ end }, `Cue ${cue.id} moved`)} />
            </>
          )}
          <NumberField label="Range from" value={cue.target.from} min={0} max={1} step={0.01} onCommit={(from) => setCue({ target: { ...cue.target, from } }, 'Cue range changed')} />
          <NumberField label="Range to" value={cue.target.to} min={0} max={1} step={0.01} onCommit={(to) => setCue({ target: { ...cue.target, to } }, 'Cue range changed')} />
        </div>
      )}
      <p className="panel-note">Preview uses authored cinematic light (draft). The final build uses {project.lighting.mode} mode, which also samples the rendered video (M3).</p>
    </section>
  )
}

function MarkerInfo({ project, name }: { project: ValidatedProject; name: string }) {
  const base = useStudio((s) => s.base)
  const saved = useStudio((s) => s.saved)
  const readOnly = useStudio((s) => s.readOnly)
  const error = useStudio((s) => s.markerError)
  const value = project.markers[name]
  const savedValue = readOnly ? base?.markers[name] : ((saved?.documents.campaign as { markers?: Record<string, number> } | undefined)?.markers?.[name] ?? undefined)
  const [draft, setDraft] = useState(String(value ?? ''))
  useEffect(() => setDraft(String(value ?? '')), [value])
  if (value === undefined) return <p className="muted">Marker {name} is not defined.</p>
  const links = markerLinks(project, name)
  const max = project.campaign.frameCount - 1
  const commit = (raw: string) => {
    const n = Number(raw)
    if (raw.trim() === '' || !Number.isInteger(n) || n < 0 || n > max) {
      setDraft(String(value))
      actions.announce(`Marker must be a whole frame from 0 to ${max}.`)
      return
    }
    if (n === value) return
    if (readOnly) {
      if (setMarkerExperiment(name, n)) actions.announce(`${name} moved to frame ${n} for preview.`)
    } else if (!applyEdit((d) => setMarker(d, name, n), `${name} moved to frame ${n}`)) setDraft(String(value))
  }
  const changed = savedValue !== undefined && value !== savedValue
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
        <button
          type="button"
          className="button"
          onClick={() => (readOnly ? resetMarker(name) : savedValue !== undefined && applyEdit((d) => setMarker(d, name, savedValue), `${name} reset to ${savedValue}`))}
          disabled={!changed}
        >
          Reset to {savedValue}
        </button>
      </div>
      {changed && (readOnly ? <p className="experiment">Preview experiment: saved value is {savedValue}. Not saved or exported.</p> : <p className="experiment">Unsaved change: saved value is {savedValue}.</p>)}
      {error && readOnly && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <h4>Linked events</h4>
      <ul className="links">
        {links.map((l) => (
          <li key={`${l.file}${l.owner}${l.field}`}>
            <span className={`lane-dot ${l.file === 'cues.json' ? 'wall' : 'screen'}`} aria-hidden="true" />
            <button type="button" className="link mono" onClick={() => actions.select(l.file === 'cues.json' ? { kind: 'cue', id: l.owner } : { kind: 'element', id: l.owner })}>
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

