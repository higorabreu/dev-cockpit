import type { TranscriptEntry } from '../ports/agent-history.ts'
import { recordOf, records, textOf } from './transcript-text.ts'

type JsonRecord = Readonly<Record<string, unknown>>

// A view shows a step, not a dump: long text is cut, a tool's input fits one line
const TEXT_LENGTH = 4000
const RESULT_LENGTH = 1200
const RESULT_LINES = 12
const TOOL_LENGTH = 300

// The inputs that say best what a tool call does, in the order they are looked for
const TOOL_FIELDS = [
  'command',
  'file_path',
  'path',
  'pattern',
  'url',
  'query',
  'description',
  'prompt',
]

const cut = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1)}…` : text

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

function resultText(text: string): string {
  const lines = text.trimEnd().split('\n')
  const shown = lines.length > RESULT_LINES ? [...lines.slice(0, RESULT_LINES), '…'] : lines
  return cut(shown.join('\n'), RESULT_LENGTH)
}

function toolSummary(input: JsonRecord | undefined): string {
  if (!input) return ''
  for (const field of TOOL_FIELDS) {
    const value = textOf(input[field])
    if (value) return cut(oneLine(value), TOOL_LENGTH)
  }
  const first = Object.values(input).find((value) => typeof value === 'string')
  return typeof first === 'string' ? cut(oneLine(first), TOOL_LENGTH) : ''
}

const partsOf = (content: unknown): JsonRecord[] =>
  Array.isArray(content)
    ? content.flatMap((part: unknown) => {
        const record = recordOf(part)
        return record ? [record] : []
      })
    : []

// A tool's result is a string or a list of text parts; images and the rest are left out
function contentText(content: unknown): string {
  if (typeof content === 'string') return content
  return partsOf(content)
    .filter((part) => part.type === 'text')
    .map((part) => textOf(part.text) ?? '')
    .join('\n')
}

function userEntries(message: JsonRecord): TranscriptEntry[] {
  const content = message.content
  if (typeof content === 'string') {
    const text = textOf(content)
    return text ? [{ kind: 'request', text: cut(text.trim(), TEXT_LENGTH) }] : []
  }
  return partsOf(content).flatMap((part): TranscriptEntry[] => {
    if (part.type === 'text') {
      const text = textOf(part.text)
      return text ? [{ kind: 'request', text: cut(text.trim(), TEXT_LENGTH) }] : []
    }
    if (part.type !== 'tool_result') return []
    const text = textOf(contentText(part.content))
    if (!text) return []
    return [
      {
        kind: 'result',
        text: resultText(text),
        ...(part.is_error === true ? { error: true } : {}),
      },
    ]
  })
}

function assistantEntries(message: JsonRecord): TranscriptEntry[] {
  return partsOf(message.content).flatMap((part): TranscriptEntry[] => {
    if (part.type === 'text') {
      const text = textOf(part.text)
      return text ? [{ kind: 'text', text: cut(text.trim(), TEXT_LENGTH) }] : []
    }
    if (part.type !== 'tool_use') return []
    const tool = textOf(part.name) ?? '?'
    return [{ kind: 'tool', tool: cut(tool, 64), text: toolSummary(recordOf(part.input)) }]
  })
}

// The steps a Claude Code transcript's whole lines hold; attachments, metadata and thinking are left out
export function readClaudeEntries(lines: readonly string[]): TranscriptEntry[] {
  return records(lines.join('\n'), false, false).flatMap((record) => {
    const message = recordOf(record.message)
    if (!message || record.isMeta === true) return []
    if (record.type === 'user') return userEntries(message)
    if (record.type === 'assistant') return assistantEntries(message)
    return []
  })
}
