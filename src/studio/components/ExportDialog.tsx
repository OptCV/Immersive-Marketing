// Export: preflight the saved revision, render a candidate package with progress
// and cancel, then review the actual exported files (clean video, poster,
// approval sheet) and where they are. Earlier builds stay listed and immutable.
import { useEffect, useRef, useState } from 'react'
import { cancelJob, getLive, getPackage, listBuilds, listLive, startBuild, waitForJob, type BuildSummary, type JobState, type LiveInfo, type LiveSummary, type PackageInfo } from '../api.ts'
import { store, useStudio } from '../store.ts'

const MODES = [
  { value: 'hybrid', label: 'Hybrid (recommended)', note: 'Light sampled from the rendered video, with the authored cues on top.' },
  { value: 'cinematic', label: 'Cinematic', note: 'Only the authored cues over the base color.' },
  { value: 'ambient', label: 'Ambient', note: 'Only light sampled from the edges of the rendered video.' },
] as const

const fmtBytes = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(2)} MB` : n > 1e3 ? `${(n / 1e3).toFixed(1)} kB` : `${n} B`)

export function ExportDialog() {
  const open = useStudio((s) => s.dialog === 'export')
  const source = useStudio((s) => s.source)
  const saved = useStudio((s) => s.saved)
  const dirty = useStudio((s) => s.dirty)
  const sourceId = useStudio((s) => String((s.saved?.documents.campaign as { id?: string } | undefined)?.id ?? ''))
  const kind = useStudio((s) => s.base?.campaign.kind)
  const [mode, setMode] = useState<string>('hybrid')
  const [quality, setQuality] = useState<string>('final')
  const [edition, setEdition] = useState<'standard' | 'live'>('standard')
  const [editions, setEditions] = useState<LiveSummary[]>([])
  const [liveInfo, setLiveInfo] = useState<Record<string, LiveInfo>>({})
  const [job, setJob] = useState<JobState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [builds, setBuilds] = useState<BuildSummary[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [pkg, setPkg] = useState<PackageInfo | null>(null)
  const poll = useRef<AbortController | null>(null)

  const refresh = async (select?: string) => {
    if (!sourceId) return
    const list = await listBuilds(sourceId).catch(() => ({ builds: [] }))
    setBuilds(list.builds)
    const lives = await listLive(sourceId).catch(() => ({ editions: [] as LiveSummary[] }))
    setEditions(lives.editions)
    const first = lives.editions[0]
    if (first) void getLive(first.packageId).then((info) => setLiveInfo((m) => ({ ...m, [first.packageId]: info }))).catch(() => undefined)
    const pick = select ?? selected ?? list.builds[0]?.packageId ?? null
    setSelected(pick)
  }

  useEffect(() => {
    if (!open) return
    // A fresh dialog shows no stale job; a job still running elsewhere is reported if Export is pressed.
    setJob(null)
    setError(null)
    void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sourceId])
  useEffect(() => () => poll.current?.abort(), [])

  useEffect(() => {
    setPkg(null)
    if (selected) void getPackage(selected).then(setPkg).catch((e: Error) => setError(e.message))
  }, [selected])

  if (!open || !source) return null
  const running = job?.status === 'running'
  const close = () => {
    store.set({ dialog: 'none' })
  }
  const start = async () => {
    setError(null)
    try {
      const started = await startBuild(source, { lighting: mode, quality, edition: kind === 'flattened' ? 'standard' : edition })
      setJob(started)
      poll.current?.abort()
      poll.current = new AbortController()
      const done = await waitForJob(started.id, setJob, poll.current.signal)
      if (done.status === 'succeeded') await refresh(String(done.result?.packageId))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !running && close()}>
      <div
        className="dialog export-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            close()
          }
        }}
      >
        <header className="dialog-head">
          <h2 id="export-title">Export · playback package</h2>
          <button type="button" className="button" onClick={close}>
            Close
          </button>
        </header>
        <div className="dialog-body">
          <section aria-labelledby="preflight-head">
            <h3 id="preflight-head">Preflight</h3>
            <p>
              Exports use the <strong>saved revision r{saved?.revision}</strong> of <span className="mono">{sourceId}</span>
              {source.kind === 'reference' ? ' (read-only reference)' : ''}.
              {kind === 'flattened' && ' Flattened source: the normalized input video is used as is.'}
            </p>
            {dirty && (
              <p className="experiment" role="alert">
                You have unsaved changes. They are not included; save first if you want them in this export.
              </p>
            )}
            <div className="export-options">
              <fieldset>
                <legend>Lighting</legend>
                {MODES.map((m) => (
                  <label key={m.value} className="radio">
                    <input type="radio" name="lighting" value={m.value} checked={mode === m.value} onChange={() => setMode(m.value)} disabled={running} />
                    <span>
                      <strong>{m.label}</strong> <span className="muted">{m.note}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <fieldset>
                <legend>Edition</legend>
                <label className="radio">
                  <input type="radio" name="edition" value="standard" checked={edition === 'standard'} onChange={() => setEdition('standard')} disabled={running} />
                  <span>
                    <strong>Standard film</strong> <span className="muted">v1 package for every player: video, light track, poster.</span>
                  </span>
                </label>
                <label className="radio">
                  <input type="radio" name="edition" value="live" checked={edition === 'live'} onChange={() => setEdition('live')} disabled={running || kind === 'flattened'} />
                  <span>
                    <strong>Film + live edition</strong>{' '}
                    <span className="muted">{kind === 'flattened' ? 'Not available for a flattened video.' : 'Also a live scene for the live player, with this film inside as its fallback.'}</span>
                  </span>
                </label>
              </fieldset>
              <fieldset>
                <legend>Quality</legend>
                <label className="radio">
                  <input type="radio" name="quality" value="final" checked={quality === 'final'} onChange={() => setQuality('final')} disabled={running} />
                  <span>
                    <strong>Final</strong> <span className="muted">H.264 CRF 18, slower</span>
                  </span>
                </label>
                <label className="radio">
                  <input type="radio" name="quality" value="draft" checked={quality === 'draft'} onChange={() => setQuality('draft')} disabled={running} />
                  <span>
                    <strong>Draft</strong> <span className="muted">CRF 23, faster</span>
                  </span>
                </label>
              </fieldset>
            </div>
            <div className="form-actions">
              {running ? (
                <button type="button" className="button" onClick={() => job && void cancelJob(job.id)}>
                  Cancel export
                </button>
              ) : (
                <button type="button" className="button primary-solid" onClick={() => void start()}>
                  Export package
                </button>
              )}
            </div>
            {job && (
              <div className={`job job-${job.status}`} role="status" aria-live="polite" data-testid="export-job">
                <progress max={1} value={job.fraction} aria-label="Export progress" />
                <span>
                  {job.status === 'running' ? `${Math.round(job.fraction * 100)}% · ${job.phase} · ${job.message}` : job.status === 'succeeded' ? `Exported ${String(job.result?.packageId)}${job.result?.videoReused ? ' (video reused: no visual change)' : ''}${job.result?.live ? ` · live edition ${String((job.result.live as { packageId: string }).packageId)}` : ''}` : job.message}
                </span>
                {job.error?.detail && <pre className="error">{job.error.detail}</pre>}
              </div>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
          </section>

          <section aria-labelledby="builds-head">
            <h3 id="builds-head">Packages for this source</h3>
            {builds.length === 0 && <p className="muted">No packages yet.</p>}
            {builds.length > 0 && (
              <select aria-label="Package" value={selected ?? ''} onChange={(e) => setSelected(e.target.value)}>
                {builds.map((b) => (
                  <option key={b.packageId} value={b.packageId}>
                    r{b.sourceRevision} · {b.mode} · {new Date(b.builtAt).toLocaleString()}
                  </option>
                ))}
              </select>
            )}
            {pkg && selected && (
              <div className="package-review" data-testid="package-review">
                <p className={pkg.ok ? 'ok-note' : 'error'}>{pkg.ok ? 'Verified: file set, sizes, SHA-256, video and poster.' : `Failed verification: ${pkg.errors.join('; ')}`}</p>
                <div className="package-media">
                  <figure>
                    <video src={`/api/packages/${selected}/files/video.mp4`} controls muted loop playsInline preload="metadata" aria-label="Exported clean video" />
                    <figcaption>Clean video.mp4 (no simulated light)</figcaption>
                  </figure>
                  <figure>
                    <img src={`/api/packages/${selected}/files/poster.webp`} alt={`Poster, frame ${pkg.manifest?.poster.frame}`} />
                    <figcaption>poster.webp · frame {pkg.manifest?.poster.frame}</figcaption>
                  </figure>
                </div>
                <figure className="proof">
                  <a href={`/api/packages/${selected}/proof/approval-sheet.png`} target="_blank" rel="noreferrer">
                    <img src={`/api/packages/${selected}/proof/approval-sheet.png`} alt="Approval sheet with the simulated wall at frames 0, 120, 180, 255 and 359" />
                  </a>
                  <figcaption>Approval sheet (kept outside the package)</figcaption>
                </figure>
                <ul className="files">
                  {pkg.manifest?.files.map((f) => (
                    <li key={f.path} className="mono">
                      {f.path} · {fmtBytes(f.bytes)} · sha256 {f.sha256.slice(0, 12)}…
                    </li>
                  ))}
                </ul>
                <p className="location">
                  Location <span className="mono">{pkg.location}</span>{' '}
                  <button type="button" className="text-button" onClick={() => void navigator.clipboard?.writeText(pkg.location)}>
                    Copy path
                  </button>
                </p>
              </div>
            )}
          </section>

          {editions.length > 0 && (
            <section aria-labelledby="live-head" data-testid="live-editions">
              <h3 id="live-head">Live editions for this source</h3>
              <ul className="files">
                {editions.map((e) => {
                  const info = liveInfo[e.packageId]
                  return (
                    <li key={e.packageId} data-live={e.packageId}>
                      <span className="mono">{e.packageId}</span> · r{e.sourceRevision} · {e.variants.map((v) => (v.key === e.defaultVariant ? `${v.name} (default)` : v.name)).join(', ')} · {fmtBytes(e.bytes)} · {e.files} files · fallback <span className="mono">{e.fallbackPackageId}</span>
                      {info ? (
                        <>
                          {' '}
                          · <span className={info.ok ? 'ok-note' : 'error'}>{info.ok ? 'verified' : `failed: ${info.errors[0]}`}</span>{' '}
                          <button type="button" className="text-button" onClick={() => void navigator.clipboard?.writeText(info.location)}>
                            Copy path
                          </button>
                        </>
                      ) : (
                        <button type="button" className="text-button" onClick={() => void getLive(e.packageId).then((i) => setLiveInfo((m) => ({ ...m, [e.packageId]: i })))}>
                          Verify
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
              <p className="muted small">Give old players the standard package folder only; the live player installs the live edition folder.</p>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
