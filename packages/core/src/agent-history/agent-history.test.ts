import { describe, expect, it } from 'vitest'
import { MemoryTranscriptFiles } from '../testing/fakes.ts'
import { createAgentHistory } from './agent-history.ts'

const CLAUDE = '/home/ana/.claude/projects'
const CODEX = '/home/ana/.codex/sessions'
const sources = [
  { agent: 'claude-code', root: CLAUDE, levels: 1 },
  { agent: 'codex', root: CODEX, levels: 3 },
] as const

const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const claudeText = (n: number, cwd = '/home/ana/acme/backend') =>
  `${JSON.stringify({ type: 'user', sessionId: idOf(n), cwd, message: { role: 'user', content: `Task ${n}` } })}\n`

function withClaude(count: number) {
  const files = new MemoryTranscriptFiles()
  for (let n = 1; n <= count; n++)
    files.put(`${CLAUDE}/-home-ana-acme/${idOf(n)}.jsonl`, claudeText(n), n)
  return files
}

describe('createAgentHistory', () => {
  it('should list the newest conversations of every agent first when both have transcripts', async () => {
    // Arrange
    const files = withClaude(2)
    const codex = `${JSON.stringify({ type: 'session_meta', payload: { id: idOf(9), cwd: '/home/ana/acme/web' } })}\n${JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'Codex task' } })}\n`
    files.put(`${CODEX}/2025/05/07/rollout-2025-05-07T17-24-21-${idOf(9)}.jsonl`, codex, 5)
    const history = createAgentHistory(files, sources)

    // Act
    const page = await history.list({ search: '', limit: 20 })

    // Assert
    expect(page.items.map((item) => [item.agent, item.title, item.updatedAt])).toEqual([
      ['codex', 'Codex task', 5],
      ['claude-code', 'Task 2', 2],
      ['claude-code', 'Task 1', 1],
    ])
    expect(page.more).toBe(false)
  })

  it('should read only enough files to fill the page when no search is given', async () => {
    // Arrange
    const files = withClaude(100)
    const history = createAgentHistory(files, sources)

    // Act
    const page = await history.list({ search: '', limit: 20 })

    // Assert
    expect(page.items).toHaveLength(20)
    expect(page.items[0]?.title).toBe('Task 100')
    expect(page.more).toBe(true)
    expect(files.slices.length).toBeLessThanOrEqual(24)
  })

  it('should not read a file again when it kept its size and time', async () => {
    // Arrange
    const files = withClaude(3)
    const history = createAgentHistory(files, sources)
    await history.list({ search: '', limit: 20 })
    files.slices.length = 0

    // Act
    await history.list({ search: 'task', limit: 20 })

    // Assert
    expect(files.slices).toEqual([])
  })

  it('should read a file again when the agent wrote to it', async () => {
    // Arrange
    const files = withClaude(1)
    const history = createAgentHistory(files, sources)
    await history.list({ search: '', limit: 20 })
    files.put(
      `${CLAUDE}/-home-ana-acme/${idOf(1)}.jsonl`,
      claudeText(1).replace('Task 1', 'Renamed'),
      7,
    )

    // Act
    const page = await history.list({ search: '', limit: 20 })

    // Assert
    expect(page.items.map((item) => item.title)).toEqual(['Renamed'])
  })

  it('should read only the head and the tail when the transcript is long', async () => {
    // Arrange
    const files = new MemoryTranscriptFiles()
    const filler = `${JSON.stringify({ type: 'assistant', text: 'x'.repeat(1000) })}\n`.repeat(500)
    const path = `${CLAUDE}/-home-ana-acme/${idOf(1)}.jsonl`
    files.put(path, `${claudeText(1)}${filler}`, 1)
    const history = createAgentHistory(files, sources)

    // Act
    const page = await history.list({ search: '', limit: 20 })

    // Assert
    expect(page.items).toHaveLength(1)
    const size = files.files.get(path)?.bytes.length ?? 0
    expect(files.slices).toEqual([`${path}@0`, `${path}@${size - 64 * 1024}`])
  })

  it('should keep only the conversations of the folder when one is given', async () => {
    // Arrange
    const files = withClaude(2)
    files.put(`${CLAUDE}/-home-ana-other/${idOf(3)}.jsonl`, claudeText(3, '/home/ana/other'), 3)
    const history = createAgentHistory(files, sources)

    // Act
    const page = await history.list({ within: '/home/ana/other', search: '', limit: 20 })

    // Assert
    expect(page.items.map((item) => item.title)).toEqual(['Task 3'])
  })

  it('should drop a deleted transcript from the list when the agent removed its file', async () => {
    // Arrange
    const files = withClaude(2)
    const history = createAgentHistory(files, sources)
    await history.list({ search: '', limit: 20 })
    files.files.delete(`${CLAUDE}/-home-ana-acme/${idOf(2)}.jsonl`)

    // Act
    const page = await history.list({ search: '', limit: 20 })

    // Assert
    expect(page.items.map((item) => item.title)).toEqual(['Task 1'])
  })

  it('should show a conversation once when two files carry its id', async () => {
    // Arrange
    const files = withClaude(1)
    files.put(`${CLAUDE}/-home-ana-copy/${idOf(1)}.jsonl`, claudeText(1), 9)
    const history = createAgentHistory(files, sources)

    // Act
    const page = await history.list({ search: '', limit: 20 })

    // Assert
    expect(page.items).toHaveLength(1)
    expect(page.items[0]?.updatedAt).toBe(9)
  })
})
