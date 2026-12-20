// Viewer simulator panel (T13): live readout, explicit controls, trace replay
// and the recent event list. Shown above the Inspector while simulating, so
// moving to a side panel never ends the demonstration by accident.
import { useRef, useState } from 'react'
import { interactionView } from '../../core/interaction.ts'
import { simulator } from '../simulator.ts'
import { store, useStudio } from '../store.ts'

const pct = (v: number) => v.toFixed(2)

export function SimulateToggle() {
  const active = useStudio((s) => s.simulation !== null)
  return (
    <button
      type="button"
      className={`button toggle ${active ? 'is-on' : ''}`}
      aria-pressed={active}
      title="Simulate a viewer in front of the screen (preview only; never saved or exported)"
      onClick={() => (active ? simulator.stop() : simulator.start())}
    >
      Simulate viewer
    </button>
  )
}

export function SimulatorPanel() {
  const sim = useStudio((s) => s.simulation)
  const variants = useStudio((s) => s.project?.campaign.interaction?.variants)
  const fileRef = useRef<HTMLInputElement>(null)
  const [traceError, setTraceError] = useState<string | null>(null)
  if (!sim) return null
  const view = interactionView(sim.state, sim.tMs, sim.rules)
  const variant = variants?.[sim.state.variantIndex]
  const replay = sim.replay
  const live = !replay

  const onTrace = async (file: File | undefined) => {
    if (!file) return
    setTraceError(null)
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('The trace file is larger than 2 MB.')
      const error = simulator.loadTrace(JSON.parse(await file.text()), file.name)
      if (error) setTraceError(error)
    } catch (e) {
      setTraceError(`The trace could not be read: ${(e as Error).message}`)
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <section className="simulator" aria-label="Viewer simulator">
      <header>
        <h3>Viewer simulation</h3>
        <span className="badge">preview only · never exported</span>
      </header>
      <dl className="sim-readout" data-testid="sim-readout" data-mode={view.mode} data-variant={variant?.key ?? ''} data-yaw={view.yawDeg} data-swaps={sim.state.swaps} data-flare={String(view.flare)}>
        <div>
          <dt>State</dt>
          <dd>{view.mode}</dd>
        </div>
        <div>
          <dt>Product</dt>
          <dd>{variant ? variant.name : 'authored'}</dd>
        </div>
        <div>
          <dt>Viewers</dt>
          <dd>{sim.input.count}</dd>
        </div>
        <div>
          <dt>x · y</dt>
          <dd>
            {pct(sim.input.x)} · {pct(sim.input.y)}
          </dd>
        </div>
        <div>
          <dt>Near</dt>
          <dd>{pct(sim.input.proximity)}</dd>
        </div>
        <div>
          <dt>Yaw</dt>
          <dd>{view.yawDeg.toFixed(1)}°</dd>
        </div>
        <div>
          <dt>Swaps</dt>
          <dd>{sim.state.swaps}</dd>
        </div>
        <div>
          <dt>Shimmer</dt>
          <dd>{view.flare ? 'on' : '—'}</dd>
        </div>
      </dl>

      {live && (
        <>
          <div className="sim-buttons" role="group" aria-label="Simulated viewer actions">
            <button type="button" className="button" onClick={() => simulator.setPresent(sim.input.count === 0)}>
              {sim.input.count === 0 ? 'Enter' : 'Leave'}
            </button>
            <button type="button" className={`button toggle ${sim.input.count >= 2 ? 'is-on' : ''}`} aria-pressed={sim.input.count >= 2} onClick={() => simulator.toggleGroup()}>
              2 viewers
            </button>
            <button type="button" className="button" aria-label="Swipe left" onClick={() => simulator.gesture('swipeLeft')}>
              ← Swipe
            </button>
            <button type="button" className="button" aria-label="Swipe right" onClick={() => simulator.gesture('swipeRight')}>
              Swipe →
            </button>
            <button type="button" className="button" onClick={() => simulator.gesture('raise')}>
              Raise hand
            </button>
            <button type="button" className="button" aria-label="Reset viewer" onClick={() => simulator.reset()}>
              Reset
            </button>
          </div>
          <label className="viewer-slider">
            x
            <input type="range" min={0} max={1} step={0.01} value={sim.input.x} aria-label="Viewer position" onChange={(e) => simulator.move(Number(e.target.value))} />
          </label>
          <label className="viewer-slider">
            near
            <input type="range" min={0} max={1} step={0.01} value={sim.input.proximity} aria-label="Viewer proximity" onChange={(e) => simulator.setProximity(Number(e.target.value))} />
          </label>
          <p className="hint">Over the screen: move the pointer, wheel to approach, drag sideways to swipe. Keys while the stage is focused: A/D W/S move · +/− approach · P presence · G two viewers · Q/E swipe · H raise · R reset.</p>
        </>
      )}

      <div className="sim-replay" role="group" aria-label="Trace replay">
        <label className="button file-button">
          Replay trace…
          <input ref={fileRef} type="file" accept="application/json,.json" aria-label="Load viewer trace" onChange={(e) => void onTrace(e.target.files?.[0])} />
        </label>
        {replay && (
          <>
            <button type="button" className="button" disabled={replay.next >= replay.trace.rows.length} onClick={() => simulator.replayStep()}>
              Step
            </button>
            <button type="button" className="button" disabled={replay.next >= replay.trace.rows.length} onClick={() => simulator.replayAll()}>
              Run all
            </button>
            <button type="button" className="button" onClick={() => simulator.endReplay()}>
              Back to live
            </button>
            <span className="mono">
              {replay.name} · row {replay.next}/{replay.trace.rows.length} · frame held at {store.get().frame}
            </span>
          </>
        )}
      </div>
      {traceError && (
        <p className="error" role="alert">
          {traceError}
        </p>
      )}

      {replay && replay.rows.length > 0 && (
        <div className="table-scroll">
        <table className="sim-table" data-testid="replay-table">
          <thead>
            <tr>
              <th>seq</th>
              <th>ms</th>
              <th>state</th>
              <th>prod</th>
              <th>yaw</th>
              <th title="accepted swipe on this row">chg</th>
              <th>shim</th>
              <th>swaps</th>
            </tr>
          </thead>
          <tbody>
            {replay.rows.map((r) => (
              <tr key={r.seq} data-row={JSON.stringify(r)}>
                <td>{r.seq}</td>
                <td>{r.tMs}</td>
                <td>{r.state}</td>
                <td>{r.variant}</td>
                <td>{r.yawDeg}</td>
                <td>{r.changed ? 'yes' : ''}</td>
                <td>{r.flare ? 'yes' : ''}</td>
                <td>{r.swaps}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}

      <ol className="sim-events" aria-label="Recent events" data-testid="sim-events">
        {[...sim.state.recent].reverse().map((e, i) => (
          <li key={`${e.seq}-${e.kind}-${i}`} className={e.outcome}>
            <span className="mono">{Math.round(e.tMs)} ms</span> {e.kind} · {e.outcome}
            {e.reason ? ` (${e.reason})` : ''}
          </li>
        ))}
      </ol>
    </section>
  )
}
