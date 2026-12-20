// Bottom region: frame-accurate transport, seek slider, markers and two lanes
// (screen events and wall light) sharing one time axis.
import { useEffect, useMemo, useRef, useState } from 'react'
import { peakEnvelope } from '../../core/math.ts'
import { formatTimecode } from '../../core/time.ts'
import { sampleTrack } from '../../core/tracks.ts'
import type { ValidatedProject } from '../../core/validate.ts'
import { compileCinematicTrack } from '../../lighting/cues.ts'
import { edgeStartSlot, EDGE_ORDER, zoneCount } from '../../lighting/layout.ts'
import { playback } from '../playback.ts'
import { actions, useStudio } from '../store.ts'
import { HomeIcon, LoopIcon, PauseIcon, PlayIcon, StepBackIcon, StepForwardIcon } from './icons.tsx'

export function Transport() {
  const project = useStudio((s) => s.project)
  const base = useStudio((s) => s.base)
  const frame = useStudio((s) => s.frame)
  const playing = useStudio((s) => s.playing)
  const loop = useStudio((s) => s.loopPlayback)
  const selection = useStudio((s) => s.selection)
  const [draft, setDraft] = useState<string | null>(null)
  if (!project) return null
  const { fps, frameCount } = project.campaign
  const commitFrame = (raw: string) => {
    setDraft(null)
    const n = Number(raw)
    if (raw.trim() !== '' && Number.isFinite(n)) playback.seek(Math.max(0, Math.min(frameCount - 1, Math.round(n))))
  }
  return (
    <section className="transport" aria-label="Transport and timeline">
      <div className="transport-row">
        <div className="button-group" role="group" aria-label="Playback">
          <button type="button" className="icon-button" onClick={() => playback.home()} aria-label="Go to first frame" title="First frame (Home)">
            <HomeIcon />
          </button>
          <button type="button" className="icon-button" onClick={() => playback.step(-1)} aria-label="Step back one frame" title="Step back (←)">
            <StepBackIcon />
          </button>
          <button type="button" className="icon-button primary" onClick={() => playback.toggle()} aria-label={playing ? 'Pause' : 'Play'} title="Play / pause (Space)">
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button type="button" className="icon-button" onClick={() => playback.step(1)} aria-label="Step forward one frame" title="Step forward (→)">
            <StepForwardIcon />
          </button>
        </div>
        <label className="frame-field">
          <span>Frame</span>
          <input
            type="number"
            aria-label="Current frame"
            min={0}
            max={frameCount - 1}
            step={1}
            value={draft ?? String(frame)}
            onFocus={() => setDraft(String(frame))}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={(e) => commitFrame(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitFrame((e.target as HTMLInputElement).value)
                setDraft(String((e.target as HTMLInputElement).value))
              }
            }}
          />
        </label>
        <output className="timecode" aria-label="Time">
          {formatTimecode(frame, fps)} <span className="muted">/ {formatTimecode(frameCount, fps)}</span>
        </output>
        <span className="muted small">{fps} fps</span>
        <button type="button" className={`icon-button toggle ${loop ? 'is-on' : ''}`} aria-pressed={loop} aria-label="Loop playback" title="Loop playback" onClick={() => playback.setLoop(!loop)}>
          <LoopIcon />
        </button>
        <div className="spacer" />
        <div className="markers" role="group" aria-label="Markers">
          {Object.entries(project.markers).map(([name, value]) => {
            const changed = base?.markers[name] !== value
            const isSel = selection.kind === 'marker' && selection.name === name
            return (
              <button
                key={name}
                type="button"
                className={`marker-chip ${isSel ? 'is-selected' : ''} ${changed ? 'is-changed' : ''}`}
                aria-label={`Marker ${name} at frame ${value}${changed ? ', temporary experiment' : ''}`}
                onClick={() => actions.select({ kind: 'marker', name })}
              >
                <span className="diamond" aria-hidden="true" />
                {name} <span className="mono">{value}</span>
              </button>
            )
          })}
        </div>
      </div>
      <Timeline project={project} frame={frame} />
    </section>
  )
}

const LANE_LABELS = ['Screen', 'Wall']

function Timeline({ project, frame }: { project: ValidatedProject; frame: number }) {
  const { frameCount } = project.campaign
  const selection = useStudio((s) => s.selection)
  const screenRef = useRef<HTMLCanvasElement>(null)
  const wallRef = useRef<HTMLCanvasElement>(null)
  const lanesRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const el = lanesRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  const track = useMemo(
    () => compileCinematicTrack(project.lighting, { markers: project.markers, frameCount, loop: project.campaign.loop }),
    [project, frameCount],
  )

  const selectedId = selection.kind === 'element' ? selection.id : undefined

  useEffect(() => {
    const canvas = wallRef.current
    if (!canvas || width === 0) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(28 * dpr)
    const ctx = canvas.getContext('2d')!
    const layout = project.lighting.layout
    const stride = zoneCount(layout) * 3
    const rowH = canvas.height / 4
    for (let f = 0; f < frameCount; f++) {
      const x0 = Math.floor((f / frameCount) * canvas.width)
      const x1 = Math.ceil(((f + 1) / frameCount) * canvas.width)
      EDGE_ORDER.forEach((edge, e) => {
        const start = edgeStartSlot(layout, edge)
        const count = layout[e]!
        let r = 0
        let g = 0
        let b = 0
        for (let z = 0; z < count; z++) {
          const o = f * stride + (start + z) * 3
          r = Math.max(r, track[o]!)
          g = Math.max(g, track[o + 1]!)
          b = Math.max(b, track[o + 2]!)
        }
        ctx.fillStyle = `rgb(${r},${g},${b})`
        ctx.fillRect(x0, e * rowH, x1 - x0, rowH - dpr * 0.5)
      })
    }
  }, [track, width, frameCount, project])

  useEffect(() => {
    const canvas = screenRef.current
    if (!canvas || width === 0) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(28 * dpr)
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const H = canvas.height
    const xOf = (f: number) => (f / frameCount) * canvas.width
    const plot = (values: (f: number) => number, color: string, fill: string) => {
      ctx.beginPath()
      ctx.moveTo(0, H)
      for (let f = 0; f <= frameCount; f++) ctx.lineTo(xOf(f), H - values(Math.min(f, frameCount - 1)) * (H - 3 * dpr))
      ctx.lineTo(canvas.width, H)
      ctx.closePath()
      ctx.fillStyle = fill
      ctx.fill()
      ctx.strokeStyle = color
      ctx.lineWidth = dpr
      ctx.stroke()
    }
    for (const el of project.elements) {
      const selected = el.id === selectedId
      if (selectedId && !selected) continue
      const color = selected ? 'rgba(122,167,255,0.95)' : 'rgba(220,220,230,0.35)'
      const fill = selected ? 'rgba(122,167,255,0.18)' : 'rgba(220,220,230,0.05)'
      if (el.kind === 'trail') {
        const peak = project.markers[el.peakMarker] ?? 0
        plot((f) => peakEnvelope(f, peak, el.attackFrames, el.releaseFrames, frameCount, project.campaign.loop), selected ? color : 'rgba(255,194,118,0.8)', selected ? fill : 'rgba(255,194,118,0.12)')
      } else if (el.resolvedTracks.opacity) {
        plot((f) => sampleTrack(el.resolvedTracks.opacity, f, 1), color, fill)
      }
      for (const keys of Object.values(el.resolvedTracks)) {
        for (const k of keys ?? []) {
          ctx.fillStyle = selected ? 'rgba(122,167,255,1)' : 'rgba(230,230,240,0.55)'
          const x = xOf(k.at)
          ctx.beginPath()
          ctx.moveTo(x, H - 7 * dpr)
          ctx.lineTo(x + 3 * dpr, H - 4 * dpr)
          ctx.lineTo(x, H - 1 * dpr)
          ctx.lineTo(x - 3 * dpr, H - 4 * dpr)
          ctx.fill()
        }
      }
    }
  }, [project, width, frameCount, selectedId])

  const scrubbing = useRef(false)
  const seekAt = (clientX: number) => {
    const el = lanesRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    playback.seek(Math.max(0, Math.min(frameCount - 1, Math.floor(((clientX - rect.left) / rect.width) * frameCount))))
  }

  const pct = (f: number) => `${((f + 0.5) / frameCount) * 100}%`
  return (
    <div className="timeline">
      <div className="lane-labels" aria-hidden="true">
        <span>Seek</span>
        {LANE_LABELS.map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
      <div className="lanes-wrap">
        <input
          className="seek"
          type="range"
          aria-label="Seek"
          aria-valuetext={`Frame ${frame}`}
          min={0}
          max={frameCount - 1}
          step={1}
          value={frame}
          onChange={(e) => playback.seek(Number(e.target.value))}
        />
        <div
          className="lanes"
          ref={lanesRef}
          onPointerDown={(e) => {
            scrubbing.current = true
            ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
            seekAt(e.clientX)
          }}
          onPointerMove={(e) => scrubbing.current && seekAt(e.clientX)}
          onPointerUp={() => (scrubbing.current = false)}
        >
          <canvas ref={screenRef} className="lane" aria-hidden="true" style={{ height: 28 }} />
          <canvas ref={wallRef} className="lane" role="img" aria-label="Wall light over time: top, right, bottom and left edges" style={{ height: 28 }} />
          {Object.entries(project.markers).map(([name, value]) => (
            <div
              key={name}
              className={`marker-line ${selection.kind === 'marker' && selection.name === name ? 'is-selected' : ''}`}
              style={{ left: pct(value) }}
              title={`${name} · ${value}`}
            />
          ))}
          <div className="playhead" style={{ left: pct(frame) }} aria-hidden="true" />
        </div>
      </div>
    </div>
  )
}
