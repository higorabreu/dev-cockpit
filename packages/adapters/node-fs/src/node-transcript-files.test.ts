import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createNodeTranscriptFiles } from './node-transcript-files.ts'

let folder = ''

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'dck-transcripts-'))
})

afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

describe('createNodeTranscriptFiles', () => {
  it('should list the transcripts at the given depth when other files sit beside them', async () => {
    // Arrange
    await mkdir(join(folder, 'acme', 'subagents'), { recursive: true })
    await writeFile(join(folder, 'acme', 'one.jsonl'), '{}\n')
    await writeFile(join(folder, 'acme', 'notes.txt'), 'x')
    await writeFile(join(folder, 'acme', 'subagents', 'deeper.jsonl'), '{}\n')
    await writeFile(join(folder, 'top.jsonl'), '{}\n')

    // Act
    const files = await createNodeTranscriptFiles().list(folder, 1)

    // Assert
    expect(files.map((file) => [file.path, file.size])).toEqual([
      [join(folder, 'acme', 'one.jsonl'), 3],
    ])
  })

  it('should list nothing when the agent never created its folder', async () => {
    // Arrange, Act
    const files = await createNodeTranscriptFiles().list(join(folder, 'missing'), 3)

    // Assert
    expect(files).toEqual([])
  })

  it('should read only the asked bytes when a slice is taken from the middle', async () => {
    // Arrange
    const path = join(folder, 'one.jsonl')
    await writeFile(path, 'abcdefghij')

    // Act
    const bytes = await createNodeTranscriptFiles().slice(path, 6, 10)

    // Assert
    expect(new TextDecoder().decode(bytes)).toBe('ghij')
  })

  it('should give nothing when the file is gone', async () => {
    // Arrange, Act
    const bytes = await createNodeTranscriptFiles().slice(join(folder, 'gone.jsonl'), 0, 10)

    // Assert
    expect(bytes).toBeUndefined()
  })
})
