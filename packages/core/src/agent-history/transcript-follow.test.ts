import { describe, expect, it } from 'vitest'
import type { TranscriptUpdate } from '../ports/agent-history.ts'
import { MemoryTranscriptFiles } from '../testing/fakes.ts'
import { createTranscriptFollower } from './transcript-follow.ts'

const PATH = '/home/ana/.claude/projects/-home-ana-backend/s/subagents/agent-a1.jsonl'

const text = (value: string) =>
  `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: value }] } })}\n`

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

function follow(files: MemoryTranscriptFiles, options = {}) {
  const updates: TranscriptUpdate[] = []
  const stop = createTranscriptFollower(files, options).follow(PATH, (update) =>
    updates.push(update),
  )
  const said = () => updates.flatMap((update) => update.entries.map((entry) => entry.text))
  return { updates, stop, said }
}

describe('createTranscriptFollower', () => {
  it('should send what the transcript holds when it starts following', async () => {
    // Arrange
    const files = new MemoryTranscriptFiles()
    files.put(PATH, text('one') + text('two'), 1)

    // Act
    const { said, updates } = follow(files)
    await settle()

    // Assert
    expect(said()).toEqual(['one', 'two'])
    expect(updates[0]?.cut).toBe(false)
  })

  it('should read only the appended bytes when the transcript grows', async () => {
    // Arrange
    const files = new MemoryTranscriptFiles()
    files.put(PATH, text('one'), 1)
    const { said } = follow(files)
    await settle()
    files.slices.length = 0

    // Act
    files.append(PATH, text('two'))
    await settle()

    // Assert
    const start = new TextEncoder().encode(text('one')).length
    expect(said()).toEqual(['one', 'two'])
    expect(files.slices).toEqual([`${PATH}@${start}`])
  })

  it('should wait for the rest of a line when an append ends in the middle of it', async () => {
    // Arrange
    const files = new MemoryTranscriptFiles()
    files.put(PATH, '', 1)
    const { said } = follow(files)
    const whole = text('slow')

    // Act
    files.append(PATH, whole.slice(0, 20))
    await settle()
    const before = said()
    files.append(PATH, whole.slice(20))
    await settle()

    // Assert
    expect(before).toEqual([])
    expect(said()).toEqual(['slow'])
  })

  it('should start near the end and say so when the transcript is long', async () => {
    // Arrange
    const files = new MemoryTranscriptFiles()
    files.put(PATH, Array.from({ length: 50 }, (_, n) => text(`line ${n}`)).join(''), 1)

    // Act
    const { said, updates } = follow(files, { startBytes: 300 })
    await settle()

    // Assert
    expect(updates[0]?.cut).toBe(true)
    expect(said().at(-1)).toBe('line 49')
    expect(said().length).toBeLessThan(50)
    expect(said().every((entry) => entry.startsWith('line '))).toBe(true)
  })

  it('should start over when the transcript shrinks', async () => {
    // Arrange
    const files = new MemoryTranscriptFiles()
    files.put(PATH, text('one') + text('two'), 1)
    const { updates } = follow(files)
    await settle()

    // Act
    files.put(PATH, text('new'), 2)
    files.changed(PATH)
    await settle()

    // Assert
    expect(updates.at(-1)).toEqual({
      entries: [{ kind: 'text', text: 'new' }],
      reset: true,
      cut: false,
    })
  })

  it('should send nothing until the transcript exists, then its lines', async () => {
    // Arrange
    const files = new MemoryTranscriptFiles()
    const { said, updates } = follow(files)
    await settle()
    const before = updates.length

    // Act
    files.append(PATH, text('first'))
    await settle()

    // Assert
    expect(before).toBe(0)
    expect(said()).toEqual(['first'])
  })

  it('should stop watching and reading when it is stopped', async () => {
    // Arrange
    const files = new MemoryTranscriptFiles()
    files.put(PATH, text('one'), 1)
    const { stop, said } = follow(files)
    await settle()

    // Act
    stop()
    files.append(PATH, text('two'))
    await settle()

    // Assert
    expect(files.watching(PATH)).toBe(0)
    expect(said()).toEqual(['one'])
  })

  it('should skip a line longer than the limit and go on with the next', async () => {
    // Arrange
    const files = new MemoryTranscriptFiles()
    files.put(PATH, '', 1)
    const { said } = follow(files, { lineBytes: 50, chunkBytes: 40 })

    // Act
    files.append(PATH, text('x'.repeat(200)) + text('after'))
    await settle()

    // Assert
    expect(said()).toEqual(['after'])
  })
})
