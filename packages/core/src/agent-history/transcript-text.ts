// What a transcript reader gets from one file: whole lines only, a slice can cut the first and the last
export interface TranscriptSlices {
  // From the start of the file; its last line may be cut
  readonly head: string
  // From the end of the file, empty when the head already reached it; its first line may be cut
  readonly tail: string
  // The file's name without its folder and extension
  readonly name: string
}

// What a reader found; the agent and the time come from the file
export interface TranscriptSummary {
  readonly id: string
  readonly title: string
  // The first thing the user asked, kept for the search
  readonly prompt: string
  readonly cwd?: string
  readonly branch?: string
}

const TITLE_LENGTH = 160
const PROMPT_LENGTH = 400

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// One line of text, cut, so a long request does not weigh on the cache or the row
const oneLine = (text: string, length: number) => text.replace(/\s+/g, ' ').trim().slice(0, length)
export const titleText = (text: string) => oneLine(text, TITLE_LENGTH)
export const promptText = (text: string) => oneLine(text, PROMPT_LENGTH)

type JsonRecord = Readonly<Record<string, unknown>>

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// The parsed lines of a slice; a cut line or one that is not JSON is skipped
export function records(text: string, cutStart: boolean, cutEnd: boolean): JsonRecord[] {
  const lines = text.split('\n')
  if (cutStart) lines.shift()
  if (cutEnd) lines.pop()
  return lines.flatMap((line) => {
    if (!line.startsWith('{')) return []
    try {
      const value: unknown = JSON.parse(line)
      return isRecord(value) ? [value] : []
    } catch {
      // a line the agent was still writing
      return []
    }
  })
}

export const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined

export const recordOf = (value: unknown): JsonRecord | undefined =>
  isRecord(value) ? value : undefined

// Text the agent or the cockpit put in the user's turn: tags, command output, a continued session's summary
const INJECTED = [
  /^</,
  /^Caveat:/,
  /^\[Request interrupted/,
  /^This session is being continued from a previous conversation/,
  /^# AGENTS\.md instructions/,
]

export const typedByUser = (text: string) => !INJECTED.some((pattern) => pattern.test(text.trim()))
