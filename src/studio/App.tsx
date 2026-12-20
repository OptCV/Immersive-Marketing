import { useEffect } from 'react'
import { checkHealth, openInitial, redo, saveProject, undo } from './api.ts'
import { ProjectsDialog } from './components/ProjectsDialog.tsx'
import { ExportDialog } from './components/ExportDialog.tsx'
import { Inspector } from './components/Inspector.tsx'
import { LayersPanel } from './components/LayersPanel.tsx'
import { CleanView, Stage } from './components/Stage.tsx'
import { SaveBanner, StageBar, Toolbar } from './components/Toolbar.tsx'
import { Transport } from './components/Transport.tsx'
import { playback } from './playback.ts'
import { store, useStudio } from './store.ts'

const HEALTH_INTERVAL_MS = 15_000

function isTextInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true
  return target instanceof HTMLInputElement && target.type !== 'range' && target.type !== 'checkbox' && target.type !== 'radio'
}

export function App() {
  const load = useStudio((s) => s.load)
  const project = useStudio((s) => s.project)
  const view = useStudio((s) => s.view)
  const drawer = useStudio((s) => s.drawer)
  const announcement = useStudio((s) => s.announcement)

  useEffect(() => {
    void checkHealth()
    void openInitial()
    const id = setInterval(() => void checkHealth(), HEALTH_INTERVAL_MS)
    // Warn before leaving with unsaved work.
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (store.get().dirty) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      clearInterval(id)
      window.removeEventListener('beforeunload', beforeUnload)
    }
  }, [])

  useEffect(() => {
    if (!project) return
    playback.attach({ fps: project.campaign.fps, frameCount: project.campaign.frameCount, loop: project.campaign.loop })
  }, [project])

  // Initial state: ?frame=N opens paused on that frame; otherwise autoplay
  // unless the user prefers reduced motion.
  useEffect(() => {
    if (load.status !== 'ready') return
    const params = new URLSearchParams(location.search)
    const frame = params.get('frame')
    if (frame !== null && /^\d+$/.test(frame)) playback.seek(Number(frame))
    else if (params.get('autoplay') !== '0' && !matchMedia('(prefers-reduced-motion: reduce)').matches) playback.play()
    if (params.get('view') === 'clean') store.set({ view: 'clean' })
  }, [load.status])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey) return
      const s = store.get()
      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase()
        if (key === 's') {
          e.preventDefault()
          void saveProject()
        } else if (!isTextInput(e.target) && s.dialog === 'none' && (key === 'z' || key === 'y')) {
          // Text fields keep their native undo; elsewhere these step through project history.
          e.preventDefault()
          if (key === 'y' || e.shiftKey) redo()
          else undo()
        }
        return
      }
      if (s.dialog !== 'none') return
      if (e.key === 'Escape') {
        if (s.view === 'clean') {
          store.set({ view: 'studio' })
          if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
        } else if (s.drawer !== 'none') store.set({ drawer: 'none' })
        return
      }
      if (isTextInput(e.target)) return
      const onButton = e.target instanceof HTMLButtonElement
      const onRange = e.target instanceof HTMLInputElement && e.target.type === 'range'
      if (e.key === ' ' && !onButton) {
        e.preventDefault()
        playback.toggle()
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !onRange) {
        e.preventDefault()
        playback.step(e.key === 'ArrowLeft' ? -1 : 1)
      } else if (e.key === 'Home' && !onRange) {
        e.preventDefault()
        playback.home()
      }
    }
    const onFullscreen = () => {
      if (!document.fullscreenElement && store.get().view === 'clean') store.set({ view: 'studio' })
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('fullscreenchange', onFullscreen)
    }
  }, [])

  if (view === 'clean' && project) return <CleanView />

  return (
    <div className={`app drawer-${drawer}`}>
      <Toolbar />
      {load.status === 'ready' && project ? (
        <>
          <LayersPanel />
          <main className="center" aria-label="Preview">
            <SaveBanner />
            <StageBar />
            <Stage />
          </main>
          <Inspector />
          <Transport />
        </>
      ) : (
        <main className="center status-panel" aria-live="polite">
          {load.status === 'loading' ? (
            <p>Opening AUREL · Golden Hour…</p>
          ) : (
            <div className="load-error" role="alert">
              <h2>The campaign could not be opened</h2>
              <ul className="issues">
                {load.errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
              <button
                type="button"
                className="button"
                onClick={() => {
                  void checkHealth()
                  void openInitial()
                }}
              >
                Retry
              </button>
            </div>
          )}
        </main>
      )}
      <ProjectsDialog />
      <ExportDialog />
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>
    </div>
  )
}
