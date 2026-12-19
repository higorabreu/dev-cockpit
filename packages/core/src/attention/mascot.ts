import type { SessionActivity } from '../ports/session.ts'
import type { AgentState } from './agent-signal.ts'
import type { AttentionKind } from './tracker.ts'

// The faces of the session mascot; each one tells its state by shape and color together
export const mascotStates = [
  'working',
  'needs-you',
  'your-turn',
  'done',
  'quiet',
  'command',
  'shell',
] as const

export type MascotState = (typeof mascotStates)[number]

export interface MascotFacts {
  readonly activity?: SessionActivity
  // What the agent in the foreground last signalled
  readonly agent?: AgentState
  // Why the tab is marked for the user, if it is
  readonly attention?: AttentionKind
}

// An unseen mark comes first, as in the session's own text; an agent that sends no signal is quiet
export function mascotState(facts: MascotFacts): MascotState {
  if (facts.attention === 'needs-you') return 'needs-you'
  if (facts.attention === 'finished') return 'done'
  if (facts.activity === 'agent') {
    if (facts.agent === 'working' || facts.agent === 'needs-you' || facts.agent === 'your-turn') {
      return facts.agent
    }
    return 'quiet'
  }
  return facts.activity === 'busy' ? 'command' : 'shell'
}
