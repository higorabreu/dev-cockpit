// zod/mini: coding agents' hooks load this through `dck agent signal` on every event, where the classic
// zod build alone takes about 25 ms to load
import * as z from 'zod/mini'
import { UUID } from '../agent-history/transcript-text.ts'
import { conversationAgents } from '../ports/agent-history.ts'
import type { SavedConversation } from '../tabs/saved-tabs.ts'

// The only states the cockpit knows about any coding agent; each agent maps its own events to them
export const agentStates = ['working', 'needs-you', 'your-turn', 'ended'] as const

export type AgentState = (typeof agentStates)[number]

// What `dck agent signal` sends through the daemon to the window, validated at each edge
export const agentSignalSchema = z.object({
  ptyId: z.int().check(z.nonnegative()),
  state: z.enum(agentStates),
  // The agent's conversation, typed into a shell when the tab reopens, so only a UUID passes
  session: z.optional(z.string().check(z.regex(UUID))),
  // The agent the conversation belongs to, which picks the command that resumes it
  agent: z.optional(z.enum(conversationAgents)),
  // The user ended the conversation (exit, clear, logout), so it does not come back when the tab reopens
  closed: z.optional(z.boolean()),
})

export type AgentSignal = z.infer<typeof agentSignalSchema>

// The part of an agent hook's event (Claude Code's JSON on stdin) the cockpit reads; the rest is left alone
export const agentHookEventSchema = z.object({
  session_id: z.optional(z.string()),
  reason: z.optional(z.string()),
  hook_event_name: z.optional(z.string()),
  transcript_path: z.optional(z.string()),
  // A subagent's events: who it is and, when it stops, where its own transcript is
  agent_id: z.optional(z.string()),
  agent_type: z.optional(z.string()),
  agent_transcript_path: z.optional(z.string()),
})

// Claude Code names a subagent with a short hex id; the id also names its transcript file
export const SUBAGENT_ID = /^[A-Za-z0-9_-]{1,64}$/
export const SUBAGENT_TYPE_LENGTH = 64
export const SUBAGENT_TASK_LENGTH = 200
export const TRANSCRIPT_PATH_LENGTH = 4096

// A subagent of the agent in a tab started or stopped; sent apart from the states, since a subagent that
// stops does not change what the agent itself is doing
export const subagentSignalSchema = z.object({
  ptyId: z.int().check(z.nonnegative()),
  id: z.string().check(z.regex(SUBAGENT_ID)),
  running: z.boolean(),
  type: z.optional(z.string().check(z.minLength(1), z.maxLength(SUBAGENT_TYPE_LENGTH))),
  // What it was asked to do, in a few words
  task: z.optional(z.string().check(z.minLength(1), z.maxLength(SUBAGENT_TASK_LENGTH))),
  transcript: z.optional(z.string().check(z.minLength(1), z.maxLength(TRANSCRIPT_PATH_LENGTH))),
})

export type SubagentSignal = z.infer<typeof subagentSignalSchema>

// Claude Code writes what it asked a subagent to do beside its transcript (`agent-<id>.meta.json`)
export const subagentMetaSchema = z.object({ description: z.optional(z.string()) })

// The conversation a tab keeps after a signal: the latest id wins (it changes on clear, fork and compaction),
// and one the user ended is forgotten, unless a newer one already took its place. A signal that names no
// agent comes from a Claude Code plugin older than the agent's name, the only hooks that sent an id then
export function conversationAfter(
  current: SavedConversation | undefined,
  signal: AgentSignal,
): SavedConversation | undefined {
  if (signal.closed)
    return signal.session === undefined || signal.session === current?.id ? undefined : current
  if (signal.session === undefined) return current
  return { agent: signal.agent ?? 'claude-code', id: signal.session }
}
