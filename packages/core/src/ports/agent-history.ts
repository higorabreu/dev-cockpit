import type { Unsubscribe } from './pty.ts'

// The coding agents whose past conversations the cockpit lists, by the id of their agent profile
export const conversationAgents = ['claude-code', 'codex'] as const

export type ConversationAgent = (typeof conversationAgents)[number]

// A transcript file on disk; only its size and time are known until a slice of it is read
export interface TranscriptFile {
  readonly path: string
  readonly size: number
  readonly mtimeMs: number
}

// The agents' own transcript folders, read in slices: one transcript can hold tens of megabytes
export interface TranscriptFiles {
  // The `.jsonl` files exactly `levels` folders below `root`; empty when the folder does not exist
  list(root: string, levels: number): Promise<readonly TranscriptFile[]>
  // At most `length` bytes from `start`; undefined when the file can no longer be read
  slice(path: string, start: number, length: number): Promise<Uint8Array | undefined>
  // The file's size now; undefined while it does not exist
  size(path: string): Promise<number | undefined>
  // Calls `onChange` when the file may have changed, also once it appears, until the returned function runs
  watch(path: string, onChange: () => void): Unsubscribe
}

// One step of a subagent's transcript as its live view shows it: the request, the agent's text, a tool
// it ran and what came back. Text only, kept on the machine and never logged
export interface TranscriptEntry {
  readonly kind: 'request' | 'text' | 'tool' | 'result'
  readonly text: string
  // A tool's name, its input summed up in `text`
  readonly tool?: string
  // A result the tool marked as a failure
  readonly error?: boolean
}

export interface TranscriptUpdate {
  readonly entries: readonly TranscriptEntry[]
  // The file shrank or was replaced: what the view holds no longer applies
  readonly reset: boolean
  // The view starts partway: the earlier part of a long transcript is left out
  readonly cut: boolean
}

// Follows one transcript, reading only what is appended after a first look at its end
export interface TranscriptFollower {
  follow(path: string, listener: (update: TranscriptUpdate) => void): Unsubscribe
}

// What one row shows; the transcript itself is read by the agent when the conversation is resumed
export interface PastConversation {
  readonly agent: ConversationAgent
  readonly id: string
  readonly title: string
  // The folder the conversation ran in, as the agent recorded it
  readonly cwd?: string
  readonly branch?: string
  // Of the transcript file: the last time the conversation was written
  readonly updatedAt: number
}

export interface ConversationQuery {
  // Only conversations that ran in this folder or below it
  readonly within?: string
  // Words that must all appear in the title, the first request, the folder or the branch
  readonly search: string
  readonly limit: number
}

export interface ConversationPage {
  // Most recent first
  readonly items: readonly PastConversation[]
  // More conversations match beyond `limit`
  readonly more: boolean
}

export interface AgentHistory {
  list(query: ConversationQuery): Promise<ConversationPage>
}
