import { dirname, isAbsolute, join } from 'node:path'
import {
  agentHookEventSchema,
  SUBAGENT_TASK_LENGTH,
  SUBAGENT_TYPE_LENGTH,
  type SubagentSignal,
  subagentMetaSchema,
  subagentSignalSchema,
  UUID,
} from '@dck/core'

export interface HookStream {
  readonly isTTY?: boolean
  on(event: 'data', listener: (chunk: Buffer | string) => void): unknown
  on(event: 'end' | 'error', listener: () => void): unknown
  destroy(): unknown
}

// What the cockpit takes from an agent hook's event; everything else in it is left unread
export interface HookFacts {
  readonly session?: string
  readonly reason?: string
}

// A tool's output can make an event large; past this the event is skipped, not read whole
const MAX_INPUT = 256 * 1024
const WAIT_MS = 300

// Claude Code hands each hook its event as JSON on stdin; a terminal or a pipe left open gives nothing
export function readHookInput(stream: HookStream, waitMs = WAIT_MS): Promise<string | undefined> {
  if (stream.isTTY) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    let text = ''
    const finish = (value: string | undefined) => {
      clearTimeout(timer)
      stream.destroy()
      resolve(value)
    }
    const timer = setTimeout(() => finish(undefined), waitMs)
    stream.on('data', (chunk) => {
      text += String(chunk)
      if (text.length > MAX_INPUT) finish(undefined)
    })
    stream.on('end', () => finish(text))
    stream.on('error', () => finish(undefined))
  })
}

function parseEvent(input: string | undefined) {
  if (!input) return undefined
  try {
    const parsed = agentHookEventSchema.safeParse(JSON.parse(input))
    return parsed.success ? parsed.data : undefined
  } catch {
    // Not an agent's event: the state alone still goes through, and there is no subagent to tell about
    return undefined
  }
}

export function hookFacts(input: string | undefined): HookFacts {
  const event = parseEvent(input)
  if (!event) return {}
  return {
    ...(event.session_id ? { session: event.session_id } : {}),
    ...(event.reason ? { reason: event.reason } : {}),
  }
}

const oneLine = (text: string, length: number) => text.replace(/\s+/g, ' ').trim().slice(0, length)

// `<project folder>/<session>/subagents/agent-<id>`, beside the session's own transcript
function subagentBase(transcript: string | undefined, session: string | undefined, id: string) {
  if (!transcript || !session || !isAbsolute(transcript) || !UUID.test(session)) return undefined
  if (!transcript.endsWith(`${session}.jsonl`)) return undefined
  return join(dirname(transcript), session, 'subagents', `agent-${id}`)
}

// Written before SubagentStart runs, so the row can say what the subagent was asked to do
async function taskOf(
  base: string,
  readFile: (path: string) => Promise<string | undefined>,
): Promise<string | undefined> {
  const text = await readFile(`${base}.meta.json`)
  if (!text) return undefined
  try {
    const meta = subagentMetaSchema.safeParse(JSON.parse(text))
    const task = meta.success ? oneLine(meta.data.description ?? '', SUBAGENT_TASK_LENGTH) : ''
    return task || undefined
  } catch {
    // A meta file Claude Code was still writing: the row shows the type alone
    return undefined
  }
}

// What a SubagentStart or SubagentStop event says about the subagent, for the tab's row; an event without
// a type is one of the agent's own helpers (prompt suggestions, side questions) and is left out
export async function subagentSignal(
  ptyId: number,
  input: string | undefined,
  readFile: (path: string) => Promise<string | undefined>,
): Promise<SubagentSignal | undefined> {
  const event = parseEvent(input)
  const running = event?.hook_event_name === 'SubagentStart'
  if (!event || (!running && event.hook_event_name !== 'SubagentStop')) return undefined
  const type = oneLine(event.agent_type ?? '', SUBAGENT_TYPE_LENGTH)
  const known = subagentSignalSchema.safeParse({ ptyId, id: event.agent_id, running, type })
  if (!type || !known.success) return undefined
  const base = running
    ? subagentBase(event.transcript_path, event.session_id, known.data.id)
    : undefined
  if (!base) return known.data
  const task = await taskOf(base, readFile)
  const full = subagentSignalSchema.safeParse({
    ...known.data,
    transcript: `${base}.jsonl`,
    ...(task ? { task } : {}),
  })
  return full.success ? full.data : known.data
}
