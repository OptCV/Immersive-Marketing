// Inspector parts for 3D subjects and interaction variants (T14/T15).
// Every change is an ordinary validated edit to the draft; nothing is saved
// until the designer saves, and the simulator never edits these values.
import { useRef, useState } from 'react'
import { pruneUnusedAssets, updateCampaign, updateElement, upsertAsset } from '../../core/edits.ts'
import { DEFAULT_YAW_LIMIT, isRasterAsset } from '../../core/evaluate.ts'
import { AUTHORED_TURN } from '../../core/interactive.ts'
import { isModelAsset, SOURCE_FORMAT_VERSION_INTERACTIVE, type ModelAsset } from '../../core/schema.ts'
import type { ResolvedElement, SourceDocuments, ValidatedProject } from '../../core/validate.ts'
import { applyEdit, renderModelStill, uploadModel, uploadPng } from '../api.ts'
import { store, useStudio } from '../store.ts'
import { CheckField, NumberField } from './fields.tsx'

type ModelElement = Extract<ResolvedElement, { kind: 'model3d' }>
type Json = Record<string, unknown>

const mm = (m: number) => `${(m * 1000).toFixed(1)}`
const setEl = (id: string, patch: Json, label: string) => applyEdit((d) => updateElement(d, id, patch), label)

function setDefaultVariant(d: SourceDocuments, key: string): SourceDocuments {
  const c = d.campaign as { interaction?: Json }
  return updateCampaign(d, { interaction: { ...c.interaction, defaultVariant: key } })
}

function setVariantAsset(d: SourceDocuments, key: string, assetId: string): SourceDocuments {
  const ia = (d.campaign as { interaction?: { variants: Json[] } }).interaction
  if (!ia) return d
  return updateCampaign(d, { interaction: { ...ia, variants: ia.variants.map((v) => (v.key === key ? { ...v, assetId } : v)) } })
}

export function ModelArtwork({ el, project }: { el: ModelElement; project: ValidatedProject }) {
  const readOnly = useStudio((s) => s.readOnly)
  const source = useStudio((s) => s.source)
  const status = useStudio((s) => s.modelStatus)
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'warn' | 'error'; text: string } | null>(null)
  const asset = project.assets[el.assetId]
  if (!isModelAsset(asset)) return null
  const { min, max } = asset.bounds
  const still = asset.fallbackAssetId ? project.assets[asset.fallbackAssetId] : undefined
  const ia = project.campaign.interaction
  const owner = ia?.variants.find((v) => v.key === ia.defaultVariant)
  const hasTurn = !!el.resolvedTracks.yaw

  const replace = async (file: File) => {
    if (!source || source.kind !== 'project') return
    setBusy(true)
    setMessage(null)
    try {
      const up = await uploadModel(source.id, file, `Product model (${file.name})`)
      const model = up.asset as unknown as ModelAsset
      let fallback: Json | undefined
      try {
        fallback = (await uploadPng(source.id, await renderModelStill(source.id, model), `${model.id}-still.png`, `Neutral still generated from ${file.name} at import`)).asset
      } catch (e) {
        up.warnings.push(`no still fallback (${(e as Error).message})`)
      }
      const ok = applyEdit((d) => {
        let next = fallback ? upsertAsset(d, fallback) : d
        next = upsertAsset(next, { ...model, ...(fallback ? { fallbackAssetId: String(fallback.id) } : {}) })
        next = updateElement(next, el.id, { assetId: model.id })
        if (owner) next = setVariantAsset(next, owner.key, model.id)
        return pruneUnusedAssets(next)
      }, `Model replaced with ${file.name}`)
      setMessage(ok ? { kind: up.warnings.length ? 'warn' : 'ok', text: `${file.name}: ${up.stats.triangles.toLocaleString('en-US')} triangles${up.warnings.length ? ` · ${up.warnings.join(' · ')}` : ''}. Save to keep it.` } : { kind: 'error', text: store.get().editError ?? 'The model could not be applied.' })
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message })
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="model-artwork" role="group" aria-label="3D model">
      <h4>3D model</h4>
      <dl className="facts">
        <dt>Asset</dt>
        <dd className="mono">{asset.id}</dd>
        <dt>Geometry</dt>
        <dd>
          {asset.triangles.toLocaleString('en-US')} triangles · {(asset.bytes / 1024).toFixed(0)} KB
        </dd>
        <dt>Size</dt>
        <dd>
          {mm(max[0] - min[0])} × {mm(max[1] - min[1])} × {mm(max[2] - min[2])} mm (w × h × d)
        </dd>
        <dt>Mount</dt>
        <dd>base centre · front +Z · up +Y</dd>
        <dt>SHA-256</dt>
        <dd className="mono" title={asset.sha256}>
          {asset.sha256.slice(0, 16)}…
        </dd>
        {owner && (
          <>
            <dt>Variant</dt>
            <dd>{owner.name} (saved default)</dd>
          </>
        )}
      </dl>
      {status && !status.available && (
        <p className="warn" role="status">
          3D is unavailable here ({status.reason}). The preview shows the still fallback; exports still need WebGL.
        </p>
      )}
      {isRasterAsset(still) && source?.kind === 'project' && (
        <figure className="still-preview">
          <img src={`/api/projects/${encodeURIComponent(source.id)}/${still.path}`} alt={`Still fallback of ${asset.id}`} />
          <figcaption>Still fallback · used only when 3D is unavailable, never as an approved motion render</figcaption>
        </figure>
      )}
      {!readOnly && (
        <>
          <NumberField label="Initial orientation °" value={el.yaw ?? 0} min={-180} max={180} step={1} onCommit={(yaw) => setEl(el.id, { yaw: yaw === 0 ? undefined : yaw }, 'Initial orientation changed')} />
          <NumberField label="Turn range ±°" value={el.yawLimitDeg ?? DEFAULT_YAW_LIMIT} min={0} max={45} step={1} onCommit={(yawLimitDeg) => setEl(el.id, { yawLimitDeg }, 'Turn range changed')} />
          <CheckField
            label="Authored turn (−6° → +6°)"
            checked={hasTurn}
            onCommit={(on) => applyEdit((d) => updateElement(d, el.id, { tracks: on ? { ...((el.tracks ?? {}) as Json), yaw: AUTHORED_TURN.map((k) => ({ ...k })) } : Object.keys(el.tracks ?? {}).filter((k) => k !== 'yaw').length ? Object.fromEntries(Object.entries(el.tracks ?? {}).filter(([k]) => k !== 'yaw')) : undefined }), on ? 'Authored turn on' : 'Authored turn off')}
          />
          <div className="row-actions">
            <label className={`button file-button${busy ? ' is-busy' : ''}`}>
              {busy ? 'Importing…' : 'Replace model…'}
              <input ref={fileRef} type="file" accept="model/gltf-binary,.glb" aria-label="Replace 3D model" disabled={busy} onChange={(e) => e.target.files?.[0] && void replace(e.target.files[0])} />
            </label>
            <button type="button" className="button" onClick={() => setEl(el.id, { yaw: undefined, yawLimitDeg: DEFAULT_YAW_LIMIT, scale: undefined, rotation: undefined }, 'Model transform reset')}>
              Reset model transform
            </button>
          </div>
        </>
      )}
      {message && (
        <p className={message.kind === 'error' ? 'error' : message.kind === 'warn' ? 'warn' : 'ok'} role={message.kind === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
    </div>
  )
}

/** Variants and the explicitly saved default (exports render the saved default only). */
export function VariantsSection({ project }: { project: ValidatedProject }) {
  const readOnly = useStudio((s) => s.readOnly)
  const ia = project.campaign.interaction
  if (!ia) return null
  return (
    <div className="variants" role="group" aria-label="Variants">
      <h4>Variants · viewer behavior</h4>
      <ul className="variant-list">
        {ia.variants.map((v) => {
          const asset = project.assets[v.assetId]
          const isDefault = v.key === ia.defaultVariant
          return (
            <li key={v.key} data-variant={v.key} className={isDefault ? 'is-default' : ''}>
              <span className="swatch" style={{ background: v.tint }} aria-hidden="true" />
              <span>
                <strong>{v.name}</strong> <span className="muted mono">{v.key}</span>
                <br />
                <span className="muted small">
                  {isModelAsset(asset) ? `${asset.triangles.toLocaleString('en-US')} triangles` : v.assetId}
                  {v.text?.headline ? ` · “${v.text.headline}”` : ''}
                </span>
              </span>
              {isDefault ? (
                <span className="tag">default</span>
              ) : (
                !readOnly && (
                  <button type="button" className="button" aria-label={`Make ${v.name} the default`} onClick={() => applyEdit((d) => setDefaultVariant(d, v.key), `${v.name} is the default variant`)}>
                    Make default
                  </button>
                )
              )}
            </li>
          )
        })}
      </ul>
      <p className="muted small">
        Exports render the saved default with no viewer. Near at {ia.rules.enterNear} (leave at {ia.rules.exitNear}) · swipe cooldown {ia.rules.swipeCooldownMs} ms · raise {ia.rules.raiseCooldownMs} ms · turn ±{ia.rules.fullYawDeg}°.
      </p>
    </div>
  )
}

/** v1 projects: an explicit, non-destructive way into the v2 features. */
export function interactiveCopyDocuments(docs: SourceDocuments): SourceDocuments {
  return { ...docs, campaign: { ...(docs.campaign as Json), version: SOURCE_FORMAT_VERSION_INTERACTIVE } }
}
