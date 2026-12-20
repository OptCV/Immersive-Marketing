// Recorded viewer traces (data only) and their conversion to reducer packets.
// Rows are already-stabilized input: they are never fed through sensor filters
// again. Missing y is 0.5; count > 0 means presence; event "none" is empty;
// "reset" is a local simulator action. The scene frame stays fixed.
import { z } from 'zod'
import type { Gesture, InteractionPacket } from './interaction.ts'

export const MAX_TRACE_ROWS = 10_000

const unit = z.number().finite().min(0).max(1)

export const traceRowSchema = z.strictObject({
  seq: z.number().int().min(0),
  tMs: z.number().finite().min(0),
  count: z.number().int().min(0).max(64),
  x: unit,
  y: unit.optional(),
  proximity: unit,
  confidence: unit.optional(),
  event: z.enum(['none', 'swipeLeft', 'swipeRight', 'raise', 'reset']),
})

export const traceSchema = z.strictObject({
  format: z.literal('studio-reference-trace'),
  version: z.literal(1),
  units: z.literal('ms'),
  frame: z.number().int().min(0),
  rows: z.array(traceRowSchema).min(1).max(MAX_TRACE_ROWS),
})

export type ViewerTrace = z.infer<typeof traceSchema>
export type TraceRow = z.infer<typeof traceRowSchema>

export type TraceParse = { ok: true; trace: ViewerTrace } | { ok: false; errors: string[] }

export function parseTrace(raw: unknown): TraceParse {
  const result = traceSchema.safeParse(raw)
  if (!result.success) return { ok: false, errors: result.error.issues.slice(0, 8).map((i) => `${i.path.join('.') || '(trace)'} ${i.message}`) }
  return { ok: true, trace: result.data }
}

export function traceRowToPacket(row: TraceRow, session: string): InteractionPacket {
  const gesture: Gesture | undefined = row.event === 'none' || row.event === 'reset' ? undefined : row.event
  return {
    session,
    seq: row.seq,
    tMs: row.tMs,
    state: {
      present: row.count > 0,
      count: row.count,
      x: row.x,
      y: row.y ?? 0.5,
      proximity: row.proximity,
      ...(row.confidence !== undefined ? { confidence: row.confidence } : {}),
    },
    ...(gesture ? { gesture } : {}),
    ...(row.event === 'reset' ? { control: 'reset' as const } : {}),
  }
}
