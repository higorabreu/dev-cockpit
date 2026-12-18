import {
  promptText,
  recordOf,
  records,
  type TranscriptSlices,
  type TranscriptSummary,
  textOf,
  titleText,
  typedByUser,
  UUID,
} from './transcript-text.ts'

type JsonRecord = Readonly<Record<string, unknown>>

// `rollout-2025-05-07T17-24-21-<uuid>`: the id closes the file's name
const NAME_ID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
// The session's first line carries the agent's instructions and can be longer than the head read
const CWD_FIELD = /"cwd":"((?:[^"\\]|\\.)*)"/
const BRANCH_FIELD = /"git":\{[^{}]*?"branch":"((?:[^"\\]|\\.)*)"/
// Before `session_meta`, the folder only showed in the context Codex added to the first turn
const CONTEXT_CWD = /<cwd>([^<]+)<\/cwd>/

function unescaped(match: RegExpExecArray | null): string | undefined {
  if (!match?.[1]) return undefined
  try {
    return textOf(JSON.parse(`"${match[1]}"`))
  } catch {
    // an escape cut by the slice
    return undefined
  }
}

// The payload of a line, or the line itself in the rollouts written before payloads existed
const itemOf = (line: JsonRecord) => recordOf(line.payload) ?? line

function messageText(item: JsonRecord): string | undefined {
  if (item.type !== 'message' || item.role !== 'user' || !Array.isArray(item.content)) return
  return item.content
    .map((part) => recordOf(part))
    .filter((part) => part?.type === 'input_text')
    .map((part) => textOf(part?.text) ?? '')
    .join(' ')
}

// What the user typed: Codex writes it once as an event and once as a message beside its own context
function requestsOf(lines: readonly JsonRecord[]): string[] {
  const events = lines.flatMap((line) => {
    const item = itemOf(line)
    return item.type === 'user_message' ? (textOf(item.message) ?? []) : []
  })
  const typed =
    events.length > 0 ? events : lines.flatMap((line) => messageText(itemOf(line)) ?? [])
  return typed.filter((text) => textOf(text) && typedByUser(text))
}

function contextCwd(lines: readonly JsonRecord[]): string | undefined {
  for (const line of lines) {
    const found = CONTEXT_CWD.exec(messageText(itemOf(line)) ?? '')
    if (found?.[1]) return found[1].trim()
  }
  return undefined
}

// A Codex rollout (`~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl`) from its head, and from its
// tail when the head held no request
export function readCodexRollout(slices: TranscriptSlices): TranscriptSummary | undefined {
  const lines = records(slices.head, false, slices.tail !== '')
  const tail = records(slices.tail, true, false)
  const meta = lines.map(itemOf).find((item) => textOf(item.id) && UUID.test(String(item.id)))
  const id = NAME_ID.exec(slices.name)?.[1] ?? textOf(meta?.id)
  if (!id || !UUID.test(id)) return undefined
  const request = requestsOf(lines)[0] ?? requestsOf(tail).at(-1)
  if (!request) return undefined
  const cwd = textOf(meta?.cwd) ?? unescaped(CWD_FIELD.exec(slices.head)) ?? contextCwd(lines)
  const branch = textOf(recordOf(meta?.git)?.branch) ?? unescaped(BRANCH_FIELD.exec(slices.head))
  return {
    id,
    title: titleText(request),
    prompt: promptText(request),
    ...(cwd ? { cwd } : {}),
    ...(branch ? { branch } : {}),
  }
}
