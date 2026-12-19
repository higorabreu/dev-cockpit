import { z } from 'zod'
import type { AgentState } from './agent-signal.ts'

// What a program's report about itself means for its tab: an agent state, or at rest with no answer
export type ProgramStatus = AgentState | 'idle'

// The Program Status Protocol, a draft terminal protocol that Codex's TUI writes to its own terminal
export const PROGRAM_STATUS_OSC = 7501

// A program asks whether the terminal reads the reports; one that does answers with the same mark
export const PROGRAM_STATUS_QUERY = '?'
export const PROGRAM_STATUS_REPLY = `\x1b]${PROGRAM_STATUS_OSC};?\x1b\\`

const states = z.enum(['idle', 'working', 'blocked', 'done', 'error', 'clear'])

// The terminal's own record: a report with an id is a child record (a subagent, a task), read apart
const reportSchema = z.object({ state: states, id: z.never().optional() })

// A child's path: up to 8 segments joined by `/`, 128 bytes in all
const CHILD_ID = /^[A-Za-z0-9_.+-]{1,32}(\/[A-Za-z0-9_.+-]{1,32}){0,7}$/
const childSchema = z.object({
  state: states,
  id: z.string().max(128).regex(CHILD_ID),
  title: z.string().max(256).optional(),
  msg: z.string().max(2732).optional(),
})

const statusOf: Record<z.infer<typeof reportSchema>['state'], ProgramStatus> = {
  idle: 'idle',
  working: 'working',
  blocked: 'needs-you',
  done: 'your-turn',
  error: 'your-turn',
  clear: 'ended',
}

// A record below the terminal's own, such as a subagent; `ended` removes it and every record beneath it
export interface ProgramChild {
  readonly id: string
  readonly status: ProgramStatus
  readonly title?: string
  readonly msg?: string
}

function pairsOf(payload: string): Record<string, string> {
  const pairs = new Map<string, string>()
  for (const pair of payload.split(':')) {
    const equals = pair.indexOf('=')
    // The protocol skips a malformed pair and lets a repeated key's last value win
    if (equals > 0) pairs.set(pair.slice(0, equals).trim(), pair.slice(equals + 1).trim())
  }
  return Object.fromEntries(pairs)
}

const utf8 = new TextDecoder('utf-8', { fatal: true })
// biome-ignore lint/suspicious/noControlCharactersInRegex: the protocol forbids exactly these
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/

// Free text travels as base64 of UTF-8; null when it does not decode or holds a control character, which
// discards the whole report
function freeText(encoded: string | undefined, maxBytes: number): string | undefined | null {
  if (encoded === undefined || encoded === '') return undefined
  try {
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0))
    const text = utf8.decode(bytes)
    return bytes.length > maxBytes || CONTROL.test(text) ? null : text.trim() || undefined
  } catch {
    // not base64, or not UTF-8: the protocol drops the report
    return null
  }
}

// Reads the body of an OSC 7501 report (`state=blocked:app=codex:kind=permission`); undefined to ignore it
export function readProgramStatus(payload: string): ProgramStatus | undefined {
  const report = reportSchema.safeParse(pairsOf(payload))
  return report.success ? statusOf[report.data.state] : undefined
}

// Reads a child record (`id=review/tests:state=working:msg=...`); undefined for the terminal's own record
// or a report the protocol discards
export function readProgramChild(payload: string): ProgramChild | undefined {
  const report = childSchema.safeParse(pairsOf(payload))
  if (!report.success) return undefined
  const title = freeText(report.data.title, 192)
  const msg = freeText(report.data.msg, 2048)
  if (title === null || msg === null) return undefined
  return {
    id: report.data.id,
    status: statusOf[report.data.state],
    ...(title ? { title } : {}),
    ...(msg ? { msg } : {}),
  }
}
