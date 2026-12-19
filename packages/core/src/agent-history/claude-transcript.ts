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

// A title the user or the agent gave, the latest one counting: the user's own name comes first
const TITLE_FIELDS = [
  ['custom-title', 'customTitle'],
  ['ai-title', 'aiTitle'],
  ['agent-name', 'agentName'],
  ['summary', 'summary'],
] as const

// What the user typed in a turn; a tool's result, a meta line or a subagent's turn is not a request
function requestOf(record: JsonRecord): string | undefined {
  if (record.type !== 'user' || record.isMeta === true || record.isSidechain === true) return
  if (record.isCompactSummary === true) return
  const content = recordOf(record.message)?.content
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content) && !content.some((part) => recordOf(part)?.type === 'tool_result')
        ? content
            .map((part) => recordOf(part))
            .filter((part) => part?.type === 'text')
            .map((part) => textOf(part?.text) ?? '')
            .join(' ')
        : undefined
  return text !== undefined && textOf(text) && typedByUser(text) ? text : undefined
}

function latestTitle(lines: readonly JsonRecord[]): string | undefined {
  for (const [type, field] of TITLE_FIELDS) {
    const found = lines.findLast((line) => line.type === type && textOf(line[field]))
    if (found) return textOf(found[field])
  }
  return undefined
}

const latest = (lines: readonly JsonRecord[], field: string) =>
  textOf(lines.findLast((line) => textOf(line[field]))?.[field])
const earliest = (lines: readonly JsonRecord[], field: string) =>
  textOf(lines.find((line) => textOf(line[field]))?.[field])

// A Claude Code transcript (`~/.claude/projects/<folder>/<id>.jsonl`) from its head and its tail; a
// conversation where the user never asked anything is no conversation
export function readClaudeTranscript(slices: TranscriptSlices): TranscriptSummary | undefined {
  const head = records(slices.head, false, slices.tail !== '')
  const tail = records(slices.tail, true, false)
  const all = [...head, ...tail]
  const id = UUID.test(slices.name) ? slices.name : earliest(head, 'sessionId')
  if (!id || !UUID.test(id)) return undefined
  const first = head.map(requestOf).find((text) => text !== undefined)
  const last = latest(all, 'lastPrompt')
  const request = first ?? last
  if (!request) return undefined
  const cwd = earliest(head, 'cwd') ?? latest(tail, 'cwd')
  const branch = latest(tail, 'gitBranch') ?? latest(head, 'gitBranch')
  return {
    id,
    title: titleText(latestTitle(all) ?? request),
    prompt: promptText(request),
    ...(cwd ? { cwd } : {}),
    ...(branch && branch !== 'HEAD' ? { branch } : {}),
  }
}
