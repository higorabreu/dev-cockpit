import { describe, expect, it } from 'vitest'
import { readClaudeEntries } from './transcript-entries.ts'

const line = (record: unknown) => JSON.stringify(record)

// The shapes Claude Code 2.1.352 writes to `<session>/subagents/agent-<id>.jsonl`, seen in a real run
const prompt = line({
  type: 'user',
  isSidechain: true,
  agentId: 'a8965ee0a718ae967',
  message: { role: 'user', content: 'List the files in acme/backend and read notes.txt.' },
})
const attachment = line({ type: 'attachment', attachment: { type: 'date', date: '2026-12-18' } })
const toolUse = line({
  type: 'assistant',
  message: {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: 'secret plan' },
      {
        type: 'tool_use',
        id: 'toolu_1',
        name: 'Bash',
        input: { command: 'ls -la /home/ana/backend', description: 'List the folder' },
      },
    ],
  },
})
const toolResult = line({
  type: 'user',
  message: {
    role: 'user',
    content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'notes.txt\nREADME.md' }],
  },
})
const answer = line({
  type: 'assistant',
  message: { role: 'assistant', content: [{ type: 'text', text: 'The folder holds two files.' }] },
})

describe('readClaudeEntries', () => {
  it('should read the request, the tool call, its result and the answer when reading a subagent transcript', () => {
    const entries = readClaudeEntries([prompt, attachment, toolUse, toolResult, answer])

    expect(entries).toEqual([
      { kind: 'request', text: 'List the files in acme/backend and read notes.txt.' },
      { kind: 'tool', tool: 'Bash', text: 'ls -la /home/ana/backend' },
      { kind: 'result', text: 'notes.txt\nREADME.md' },
      { kind: 'text', text: 'The folder holds two files.' },
    ])
  })

  it('should mark a result as an error when the tool failed', () => {
    const failed = line({
      type: 'user',
      message: {
        content: [
          {
            type: 'tool_result',
            is_error: true,
            content: [{ type: 'text', text: 'No such file' }],
          },
        ],
      },
    })

    expect(readClaudeEntries([failed])).toEqual([
      { kind: 'result', text: 'No such file', error: true },
    ])
  })

  it('should cut a long result to its first lines when a tool printed a lot', () => {
    const long = Array.from({ length: 40 }, (_, n) => `line ${n}`).join('\n')
    const result = line({
      type: 'user',
      message: { content: [{ type: 'tool_result', content: long }] },
    })

    const [entry] = readClaudeEntries([result])

    expect(entry?.text.split('\n')).toHaveLength(13)
    expect(entry?.text.endsWith('…')).toBe(true)
  })

  it('should skip a line that is cut or not JSON', () => {
    expect(readClaudeEntries(['{"type":"assistant","mess', 'garbage', ''])).toEqual([])
  })

  it('should name the first text input when a tool has none of the known fields', () => {
    const custom = line({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Lookup', input: { ticket: 'ABC-1' } }] },
    })

    expect(readClaudeEntries([custom])).toEqual([{ kind: 'tool', tool: 'Lookup', text: 'ABC-1' }])
  })
})
