// Projects: open the reference or a workspace project, duplicate, or create a
// new campaign from a template brief. Briefs are validated by the service.
import { useEffect, useRef, useState } from 'react'
import {
  confirmDiscard,
  createFromBrief,
  createInteractiveCampaign,
  createFromReference,
  duplicateProject,
  listBriefs,
  listProjects,
  loadReference,
  openProject,
  importVideo,
  waitForJob,
  type BriefEntry,
  type JobState,
  type ProjectList,
} from '../api.ts'
import { store, useStudio } from '../store.ts'

type BriefForm = {
  title: string
  id: string
  artwork: 'faceted' | 'round'
  wordmark: string
  headline: string
  cta: string
  palette: Record<'back' | 'glass' | 'metal' | 'light' | 'type', string>
  lightIntensity: number
  glintExit: number
  format: 'portrait' | 'landscape'
}

function toForm(brief: Record<string, any>): BriefForm {
  return {
    title: brief.title ?? '',
    id: brief.id ?? '',
    artwork: brief.artwork === 'round' ? 'round' : 'faceted',
    wordmark: brief.wordmark ?? '',
    headline: brief.headline ?? '',
    cta: brief.cta ?? '',
    palette: { back: '#000000', glass: '#000000', metal: '#000000', light: '#FFFFFF', type: '#FFFFFF', ...(brief.palette ?? {}) },
    lightIntensity: Number(brief.lightIntensity ?? 0.5),
    glintExit: Number(brief.glintExit ?? 180),
    format: brief.canvas && brief.canvas.width > brief.canvas.height ? 'landscape' : 'portrait',
  }
}

export function ProjectsDialog() {
  const open = useStudio((s) => s.dialog === 'projects')
  const current = useStudio((s) => s.source)
  const ref = useRef<HTMLDivElement>(null)
  const [list, setList] = useState<ProjectList | null>(null)
  const [briefs, setBriefs] = useState<BriefEntry[]>([])
  const [form, setForm] = useState<BriefForm | null>(null)
  const [issues, setIssues] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setIssues([])
    setError(null)
    Promise.all([listProjects(), listBriefs()])
      .then(([projects, b]) => {
        setList(projects)
        setBriefs(b.briefs)
        if (!form) {
          const first = b.briefs.find((x) => x.valid && x.brief)
          if (first?.brief) setForm(toForm(first.brief))
        }
      })
      .catch((e: Error) => setError(e.message))
    ref.current?.querySelector<HTMLElement>('button, input, select')?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null
  const close = () => store.set({ dialog: 'none' })
  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setIssues([])
    try {
      await fn()
    } catch (e) {
      const err = e as Error & { issues?: string[] }
      setError(err.message)
      setIssues(err.issues ?? [])
    } finally {
      setBusy(false)
    }
  }
  const openId = (id: string) =>
    run(async () => {
      if (!confirmDiscard()) return
      store.set({ dirty: false })
      if (await openProject(id)) close()
    })
  const set = <K extends keyof BriefForm>(key: K, value: BriefForm[K]) => setForm((f) => (f ? { ...f, [key]: value } : f))

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="projects-title"
        ref={ref}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            close()
          }
        }}
      >
        <header className="dialog-head">
          <h2 id="projects-title">Projects</h2>
          <button type="button" className="button" onClick={close}>
            Close
          </button>
        </header>
        {error && (
          <div className="error" role="alert">
            {error}
            {issues.length > 0 && (
              <ul className="issues">
                {issues.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="dialog-body">
          <section aria-labelledby="ref-head">
            <h3 id="ref-head">Reference</h3>
            <ul className="project-list">
              {(list?.references ?? []).map((r) => (
                <li key={r.id}>
                  <span className="project-title">{r.title}</span>
                  <span className="tag subtle">read-only</span>
                  {current?.kind === 'reference' && <span className="tag">open</span>}
                  <span className="spacer" />
                  <button type="button" className="button" disabled={busy} onClick={() => run(async () => (confirmDiscard() ? (store.set({ dirty: false }), await loadReference(), close()) : undefined))}>
                    Open reference
                  </button>
                  <button type="button" className="button" disabled={busy} onClick={() => run(async () => { if (!confirmDiscard()) return; store.set({ dirty: false }); const id = await createFromReference(r.id); if (await openProject(id)) close() })}>
                    Duplicate to edit
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="mine-head">
            <h3 id="mine-head">Your projects</h3>
            {list && list.projects.length === 0 && <p className="muted">No projects yet. Duplicate the reference or create one from a brief.</p>}
            <ul className="project-list">
              {(list?.projects ?? []).map((p) => (
                <li key={p.id} data-project={p.id}>
                  <span className="project-title">{p.title}</span>
                  <span className="muted mono">
                    {p.id} · r{p.revision} · {p.canvas.width}×{p.canvas.height}
                  </span>
                  {current?.kind === 'project' && current.id === p.id && <span className="tag">open</span>}
                  <span className="spacer" />
                  <button type="button" className="button" disabled={busy} aria-label={`Open ${p.title}`} onClick={() => openId(p.id)}>
                    Open
                  </button>
                  <button type="button" className="button" disabled={busy} aria-label={`Duplicate ${p.title}`} onClick={() => run(async () => { const id = await duplicateProject(p.id); setList(await listProjects()); store.set({ announcement: `Created ${id}` }) })}>
                    Duplicate
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <NewInteractive onDone={async (id) => { if (!confirmDiscard()) return; store.set({ dirty: false }); if (await openProject(id)) close() }} />
          <ImportVideo onDone={async (id) => { if (!confirmDiscard()) return; store.set({ dirty: false }); if (await openProject(id)) close() }} />

          <section aria-labelledby="new-head">
            <h3 id="new-head">New from template · fragrance-window v1</h3>
            <div className="brief-picker" role="group" aria-label="Start from a sample brief">
              {briefs.map((b) => (
                <button key={b.name} type="button" className="button" disabled={!b.valid || !b.brief} onClick={() => b.brief && setForm(toForm(b.brief))}>
                  Load {b.name}
                </button>
              ))}
            </div>
            {form && (
              <form
                className="brief-form"
                onSubmit={(e) => {
                  e.preventDefault()
                  void run(async () => {
                    if (!confirmDiscard()) return
                    const brief = {
                      template: { id: 'fragrance-window', version: 1 },
                      title: form.title,
                      id: form.id,
                      artwork: form.artwork,
                      wordmark: form.wordmark,
                      headline: form.headline,
                      cta: form.cta,
                      palette: form.palette,
                      lightIntensity: form.lightIntensity,
                      glintExit: form.glintExit,
                      ...(form.format === 'landscape' ? { canvas: { width: 1920, height: 1080 } } : {}),
                    }
                    const id = await createFromBrief(brief)
                    store.set({ dirty: false })
                    if (await openProject(id)) close()
                  })
                }}
              >
                <label>
                  Title <input value={form.title} onChange={(e) => set('title', e.target.value)} required maxLength={120} />
                </label>
                <label>
                  Project id <input value={form.id} onChange={(e) => set('id', e.target.value)} required pattern="[a-z0-9][a-z0-9-]*" maxLength={64} />
                </label>
                <label>
                  Product
                  <select value={form.artwork} onChange={(e) => set('artwork', e.target.value as BriefForm['artwork'])}>
                    <option value="faceted">Faceted bottle</option>
                    <option value="round">Round bottle</option>
                  </select>
                </label>
                <label>
                  Format
                  <select value={form.format} onChange={(e) => set('format', e.target.value as BriefForm['format'])}>
                    <option value="portrait">Portrait 1080 × 1920</option>
                    <option value="landscape">Landscape 1920 × 1080</option>
                  </select>
                </label>
                <label>
                  Wordmark <input value={form.wordmark} onChange={(e) => set('wordmark', e.target.value)} required maxLength={40} />
                </label>
                <label>
                  Headline <input value={form.headline} onChange={(e) => set('headline', e.target.value)} required maxLength={80} />
                </label>
                <label className="wide">
                  Call to action <input value={form.cta} onChange={(e) => set('cta', e.target.value)} required maxLength={120} />
                </label>
                <fieldset className="wide palette-row">
                  <legend>Palette</legend>
                  {(Object.keys(form.palette) as (keyof BriefForm['palette'])[]).map((slot) => (
                    <label key={slot}>
                      {slot}
                      <input type="color" value={form.palette[slot].toLowerCase()} onChange={(e) => set('palette', { ...form.palette, [slot]: e.target.value.toUpperCase() })} />
                    </label>
                  ))}
                </fieldset>
                <label>
                  Peak light intensity <input type="number" min={0} max={1} step={0.01} value={form.lightIntensity} onChange={(e) => set('lightIntensity', Number(e.target.value))} />
                </label>
                <label>
                  glintExit frame <input type="number" min={151} max={299} step={1} value={form.glintExit} onChange={(e) => set('glintExit', Number(e.target.value))} />
                </label>
                <div className="wide form-actions">
                  <button type="submit" className="button primary-solid" disabled={busy}>
                    Create project
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

/** T15: an interactive AUREL with real 3D products, built through the local importer. */
function NewInteractive({ onDone }: { onDone: (projectId: string) => Promise<void> }) {
  const [binding, setBinding] = useState<File | null>(null)
  const [models, setModels] = useState<File[]>([])
  const [title, setTitle] = useState('AUREL · Interactive')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  return (
    <section aria-labelledby="interactive-head">
      <h3 id="interactive-head">New interactive campaign (3D products)</h3>
      <p className="muted small">
        Starts from AUREL · Golden Hour and puts real 3D products in the subject slot, one per variant, with viewer behavior from an interaction binding (for example <span className="mono">interaction.json</span>).
        Each GLB is checked and copied into the project; the original files are not needed afterwards. Saved as source version 2.0.0.
      </p>
      <form
        className="brief-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!binding) return setError('Choose the interaction binding (JSON).')
          if (!models.length) return setError('Choose the product models (GLB).')
          setError(null)
          setWarnings([])
          setBusy(true)
          void (async () => {
            try {
              if (binding.size > 512 * 1024) throw new Error('The binding file is larger than 512 KB.')
              const raw = JSON.parse(await binding.text())
              const made = await createInteractiveCampaign({ binding: raw, models, title }, setProgress)
              setWarnings(made.warnings)
              setProgress('Opening')
              await onDone(made.id)
            } catch (err) {
              setError((err as Error).message)
              setProgress('')
            } finally {
              setBusy(false)
            }
          })()
        }}
      >
        <label className="wide">
          Interaction binding <input type="file" accept="application/json,.json" aria-label="Interaction binding" onChange={(e) => setBinding(e.target.files?.[0] ?? null)} disabled={busy} />
        </label>
        <label className="wide">
          Product models <input type="file" accept="model/gltf-binary,.glb" multiple aria-label="Product models (GLB)" onChange={(e) => setModels([...(e.target.files ?? [])])} disabled={busy} />
        </label>
        <label>
          Title <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} aria-label="Interactive campaign title" />
        </label>
        <div className="wide form-actions">
          <button type="submit" className="button" disabled={busy}>
            Create interactive campaign
          </button>
        </div>
      </form>
      {progress && (
        <p className="job job-running" role="status" aria-live="polite">
          {progress}…
        </p>
      )}
      {warnings.length > 0 && (
        <ul className="issues warnings">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

/** Import a finished MP4 as a flattened project: validated, normalized locally, labeled flattened. */
function ImportVideo({ onDone }: { onDone: (projectId: string) => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [credit, setCredit] = useState('')
  const [fit, setFit] = useState<'contain' | 'crop'>('contain')
  const [format, setFormat] = useState<'auto' | 'portrait' | 'landscape'>('auto')
  const [job, setJob] = useState<JobState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const running = job?.status === 'running'
  return (
    <section aria-labelledby="import-head">
      <h3 id="import-head">Import finished video (flattened)</h3>
      <p className="muted small">
        A finished MP4 or MOV can get wall light right away. It becomes a <strong>flattened</strong> project: its layers cannot be separated, and nothing behind the product is reconstructed.
        The original file is kept unchanged; audio is dropped (silent playback). Up to 120 s and 500 MB.
      </p>
      <form
        className="brief-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!file) return setError('Choose a video file.')
          setError(null)
          void (async () => {
            try {
              const started = await importVideo(file, { title, credit, fit, canvas: format })
              setJob(started)
              const done = await waitForJob(started.id, setJob)
              if (done.status === 'succeeded') await onDone(String(done.result?.projectId))
            } catch (err) {
              setError((err as Error).message)
            }
          })()
        }}
      >
        <label className="wide">
          Video file <input type="file" accept="video/mp4,video/quicktime,.mp4,.mov,.m4v" aria-label="Video file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} disabled={running} />
        </label>
        <label>
          Title <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} aria-label="Video title" />
        </label>
        <label>
          Credit <input value={credit} onChange={(e) => setCredit(e.target.value)} required maxLength={500} aria-label="Video credit" placeholder="Source or license note" />
        </label>
        <label>
          Fit
          <select value={fit} onChange={(e) => setFit(e.target.value as 'contain' | 'crop')} aria-label="Video fit">
            <option value="contain">Contain: whole picture, black padding (not sampled)</option>
            <option value="crop">Crop: fill the screen, cut the edges</option>
          </select>
        </label>
        <label>
          Screen
          <select value={format} onChange={(e) => setFormat(e.target.value as 'auto' | 'portrait' | 'landscape')} aria-label="Video screen">
            <option value="auto">Match the video</option>
            <option value="portrait">Portrait 1080 × 1920</option>
            <option value="landscape">Landscape 1920 × 1080</option>
          </select>
        </label>
        <div className="wide form-actions">
          <button type="submit" className="button" disabled={running}>
            Import video
          </button>
        </div>
      </form>
      {job && (
        <div className={`job job-${job.status}`} role="status" aria-live="polite">
          <progress max={1} value={job.fraction} aria-label="Import progress" />
          <span>{job.status === 'running' ? `${Math.round(job.fraction * 100)}% · ${job.message}` : job.status === 'succeeded' ? 'Imported' : job.message}</span>
          {job.error?.detail && <pre className="error">{job.error.detail.split('\n').slice(-3).join('\n')}</pre>}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
