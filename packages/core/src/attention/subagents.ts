import type { ProgramChild } from './program-status.ts'

// What a subagent shows of itself: at work, or stopped to ask (only a program's own report says so)
export type SubagentState = 'working' | 'needs-you'

// A subagent of the agent in a tab, while it runs: from the agent's hooks or from a program's child record
export interface Subagent {
  // Unique in its tab; a program record with a hook subagent's id updates that row instead
  readonly key: string
  readonly source: 'hook' | 'program'
  readonly id: string
  // Its kind (the agent type, or the record's title)
  readonly type?: string
  // What it was asked to do, or what the program says it is doing
  readonly task?: string
  readonly state: SubagentState
  readonly startedAt: number
  // Only a hook's subagent has a transcript to follow
  readonly transcript?: string
}

export type SubagentEvent =
  | {
      readonly kind: 'start'
      readonly id: string
      readonly type?: string
      readonly task?: string
      readonly transcript?: string
      readonly at: number
    }
  | { readonly kind: 'stop'; readonly id: string }
  | { readonly kind: 'report'; readonly child: ProgramChild; readonly at: number }
  // The agent itself ended or left the terminal: whatever it ran is gone
  | { readonly kind: 'clear' }

// A program may keep many records; past this the oldest goes, as the protocol's own cap does
export const MAX_SUBAGENTS = 64

const keyOf = (source: Subagent['source'], id: string) => `${source}:${id}`

function upsert(list: readonly Subagent[], next: Subagent): readonly Subagent[] {
  const kept = list.find((item) => item.key === next.key)
  const merged = kept ? { ...next, startedAt: kept.startedAt } : next
  const others = list.filter((item) => item.key !== next.key)
  return [...others, merged].slice(-MAX_SUBAGENTS)
}

function report(list: readonly Subagent[], child: ProgramChild, at: number): readonly Subagent[] {
  const key = keyOf('program', child.id)
  // Claude Code writes its subagent's record under the id its hooks send: one subagent, one row
  const hook = list.find((item) => item.key === keyOf('hook', child.id))
  // A record at rest, done or cleared is no longer running; `clear` also takes the records beneath it
  if (child.status !== 'working' && child.status !== 'needs-you') {
    const beneath = `${key}/`
    return list.filter(
      (item) =>
        item.key !== key &&
        item !== hook &&
        !(child.status === 'ended' && item.key.startsWith(beneath)),
    )
  }
  if (hook) {
    const state = child.status
    return hook.state === state
      ? list
      : list.map((item) => (item === hook ? { ...hook, state } : item))
  }
  return upsert(list, {
    key,
    source: 'program',
    id: child.id,
    ...(child.title ? { type: child.title } : {}),
    ...(child.msg ? { task: child.msg } : {}),
    state: child.status,
    startedAt: at,
  })
}

function start(list: readonly Subagent[], event: Extract<SubagentEvent, { kind: 'start' }>) {
  const program = list.find((item) => item.key === keyOf('program', event.id))
  const next: Subagent = {
    key: keyOf('hook', event.id),
    source: 'hook',
    id: event.id,
    ...(event.type ? { type: event.type } : {}),
    ...(event.task ? { task: event.task } : {}),
    ...(event.transcript ? { transcript: event.transcript } : {}),
    state: program?.state ?? 'working',
    startedAt: program?.startedAt ?? event.at,
  }
  // The record can arrive first, as the hook goes through a command and the daemon: the row stays in place
  return program ? list.map((item) => (item === program ? next : item)) : upsert(list, next)
}

// The subagents a tab shows after one event, in the order they started
export function subagentsAfter(
  list: readonly Subagent[],
  event: SubagentEvent,
): readonly Subagent[] {
  switch (event.kind) {
    case 'clear':
      return list.length === 0 ? list : []
    case 'stop': {
      const key = keyOf('hook', event.id)
      return list.some((item) => item.key === key) ? list.filter((item) => item.key !== key) : list
    }
    case 'report':
      return report(list, event.child, event.at)
    case 'start':
      return start(list, event)
  }
}
