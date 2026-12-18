// zod/mini: coding agents' hooks load this through `dck agent signal` on every event, where the classic
// zod build alone takes about 25 ms to load
import * as z from 'zod/mini'
import { UUID } from '../agent-history/transcript-text.ts'

// The only states the cockpit knows about any coding agent; each agent maps its own events to them
export const agentStates = ['working', 'needs-you', 'your-turn', 'ended'] as const

export type AgentState = (typeof agentStates)[number]

// What `dck agent signal` sends through the daemon to the window, validated at each edge
export const agentSignalSchema = z.object({
  ptyId: z.int().check(z.nonnegative()),
  state: z.enum(agentStates),
  // The agent's conversation, typed into a shell when the tab reopens, so only a UUID passes
  session: z.optional(z.string().check(z.regex(UUID))),
  // The user ended the conversation (exit, clear, logout), so it does not come back when the tab reopens
  closed: z.optional(z.boolean()),
})

export type AgentSignal = z.infer<typeof agentSignalSchema>

// The part of an agent hook's event (Claude Code's JSON on stdin) the cockpit reads; the rest is left alone
export const agentHookEventSchema = z.object({
  session_id: z.optional(z.string()),
  reason: z.optional(z.string()),
})

// The conversation a tab keeps after a signal: the latest id wins (it changes on clear, fork and compaction),
// and one the user ended is forgotten, unless a newer one already took its place
export function conversationAfter(
  current: string | undefined,
  signal: AgentSignal,
): string | undefined {
  if (signal.closed)
    return signal.session === undefined || signal.session === current ? undefined : current
  return signal.session ?? current
}
