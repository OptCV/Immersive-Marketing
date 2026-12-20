// Inspector inputs. Each keeps a local text draft and commits once on Enter or
// blur, so one edit is one undo step. Out-of-range values are refused, never clamped silently.
import { useEffect, useId, useRef, useState } from 'react'
import { actions } from '../store.ts'

type Common = { label: string; disabled?: boolean; hint?: string }

export function NumberField({
  label,
  value,
  min,
  max,
  step = 0.01,
  integer = false,
  disabled,
  hint,
  onCommit,
}: Common & { value: number; min: number; max: number; step?: number; integer?: boolean; onCommit: (n: number) => void }) {
  const id = useId()
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = () => {
    const n = Number(text)
    if (text.trim() === '' || !Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
      actions.announce(`${label} must be ${integer ? 'a whole number' : 'a number'} from ${min} to ${max}.`)
      setText(String(value))
      return
    }
    if (n !== value) onCommit(n)
  }
  return (
    <div className="field edit">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        value={text}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        title={hint}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') setText(String(value))
        }}
      />
    </div>
  )
}

export function TextField({ label, value, maxLength = 200, disabled, onCommit }: Common & { value: string; maxLength?: number; onCommit: (s: string) => void }) {
  const id = useId()
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const commit = () => {
    if (text.trim() === '') {
      actions.announce(`${label} cannot be empty.`)
      setText(value)
      return
    }
    if (text !== value) onCommit(text)
  }
  return (
    <div className="field edit">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        value={text}
        maxLength={maxLength}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') setText(value)
        }}
      />
    </div>
  )
}

export function ColorField({ label, value, disabled, onCommit }: Common & { value: string; onCommit: (hex: string) => void }) {
  const id = useId()
  const [color, setColor] = useState(value.toLowerCase())
  useEffect(() => setColor(value.toLowerCase()), [value])
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const commit = (next: string) => {
    clearTimeout(timer.current)
    const hex = next.toUpperCase()
    if (/^#[0-9A-F]{6}$/.test(hex) && hex !== value.toUpperCase()) onCommit(hex)
  }
  // Pickers fire continuously while dragging: commit once the color settles.
  const change = (next: string) => {
    setColor(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => commit(next), 400)
  }
  return (
    <div className="field edit">
      <label htmlFor={id}>{label}</label>
      <span className="color-input">
        <input id={id} type="color" value={color} disabled={disabled} onChange={(e) => change(e.target.value)} onBlur={(e) => commit(e.target.value)} />
        <span className="mono">{color.toUpperCase()}</span>
      </span>
    </div>
  )
}

export function SelectField<T extends string>({ label, value, options, disabled, onCommit }: Common & { value: T; options: readonly { value: T; label: string }[]; onCommit: (v: T) => void }) {
  const id = useId()
  return (
    <div className="field edit">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} disabled={disabled} onChange={(e) => e.target.value !== value && onCommit(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )
}

export function CheckField({ label, checked, disabled, onCommit }: Common & { checked: boolean; onCommit: (v: boolean) => void }) {
  const id = useId()
  return (
    <div className="field edit">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onCommit(e.target.checked)} />
    </div>
  )
}
