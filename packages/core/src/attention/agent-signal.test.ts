import { describe, expect, it } from 'vitest'
import { agentSignalSchema, conversationAfter, subagentSignalSchema } from './agent-signal.ts'

const FIRST = '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f'
const SECOND = '9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e'
const first = { agent: 'claude-code', id: FIRST } as const
const second = { agent: 'claude-code', id: SECOND } as const

describe('agentSignalSchema', () => {
  it('should accept a conversation id when it is a UUID', () => {
    const parsed = agentSignalSchema.safeParse({ ptyId: 1, state: 'working', session: FIRST })

    expect(parsed.success).toBe(true)
  })

  it('should refuse the agent when it is not one the cockpit resumes', () => {
    const parsed = agentSignalSchema.safeParse({
      ptyId: 1,
      state: 'working',
      session: FIRST,
      agent: 'other',
    })

    expect(parsed.success).toBe(false)
  })

  it('should refuse a conversation id when it is not a UUID', () => {
    const parsed = agentSignalSchema.safeParse({
      ptyId: 1,
      state: 'working',
      session: `${FIRST}; rm -rf /home/ana`,
    })

    expect(parsed.success).toBe(false)
  })
})

describe('conversationAfter', () => {
  it('should take the id a signal carries when the tab had none or another', () => {
    const results = [
      conversationAfter(undefined, { ptyId: 1, state: 'your-turn', session: FIRST }),
      conversationAfter(first, { ptyId: 1, state: 'working', session: SECOND }),
    ]

    expect(results).toEqual([first, second])
  })

  it('should keep the conversation when a signal carries no id', () => {
    expect(conversationAfter(first, { ptyId: 1, state: 'working' })).toBe(first)
  })

  it('should keep the conversation when it ended without the user ending it', () => {
    expect(conversationAfter(first, { ptyId: 1, state: 'ended', session: FIRST })).toEqual(first)
  })

  it('should forget the conversation when the user ended it', () => {
    const results = [
      conversationAfter(first, { ptyId: 1, state: 'ended', session: FIRST, closed: true }),
      conversationAfter(first, { ptyId: 1, state: 'ended', closed: true }),
    ]

    expect(results).toEqual([undefined, undefined])
  })

  it('should keep a newer conversation when an older one is reported closed', () => {
    const after = conversationAfter(second, {
      ptyId: 1,
      state: 'ended',
      session: FIRST,
      closed: true,
    })

    expect(after).toBe(second)
  })

  it('should keep the agent the signal names when it carries an id', () => {
    const after = conversationAfter(first, {
      ptyId: 1,
      state: 'working',
      session: SECOND,
      agent: 'codex',
    })

    expect(after).toEqual({ agent: 'codex', id: SECOND })
  })
})

describe('subagentSignalSchema', () => {
  it('should accept a subagent with its type, task and transcript when it starts', () => {
    const parsed = subagentSignalSchema.safeParse({
      ptyId: 1,
      id: 'a8965ee0a718ae967',
      running: true,
      type: 'Explore',
      task: 'List notes file',
      transcript: '/home/ana/.claude/projects/-home-ana/s/subagents/agent-a8965ee0a718ae967.jsonl',
    })

    expect(parsed.success).toBe(true)
  })

  it('should refuse an id that could reach outside its file name', () => {
    const parsed = subagentSignalSchema.safeParse({ ptyId: 1, id: '../../etc', running: false })

    expect(parsed.success).toBe(false)
  })
})
