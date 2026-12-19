import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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

const until = async (check: () => boolean, tries = 100) => {
  for (let n = 0; n < tries && !check(); n++)
    await new Promise((resolve) => setTimeout(resolve, 20))
}

describe('createNodeTranscriptFiles, following one file', () => {
  it('should give the size of a file and nothing for a missing one', async () => {
    // Arrange
    const path = join(folder, 'one.jsonl')
    await writeFile(path, '{}\n')
    const files = createNodeTranscriptFiles()

    // Act
    const sizes = [await files.size(path), await files.size(join(folder, 'gone.jsonl'))]

    // Assert
    expect(sizes).toEqual([3, undefined])
  })

  it('should call back when the file is written and stop once unwatched', async () => {
    // Arrange
    const path = join(folder, 'agent-a1.jsonl')
    await writeFile(path, '')
    let changes = 0
    const stop = createNodeTranscriptFiles().watch(path, () => {
      changes++
    })

    // Act: macOS may miss a write made before its watch stream starts, so write until one is seen
    for (let n = 0; n < 100 && changes === 0; n++) {
      await appendFile(path, '{}\n')
      await until(() => changes > 0, 1)
    }
    stop()
    const seen = changes
    await appendFile(path, '{}\n')
    await new Promise((resolve) => setTimeout(resolve, 100))

    // Assert
    expect(seen).toBeGreaterThan(0)
    expect(changes).toBe(seen)
  })

  it('should notice the file once it appears when its folder does not exist yet', async () => {
    // Arrange
    const path = join(folder, 'session', 'subagents', 'agent-a1.jsonl')
    let changes = 0
    const stop = createNodeTranscriptFiles({ pollMs: 20 }).watch(path, () => {
      changes++
    })

    // Act
    await mkdir(join(folder, 'session', 'subagents'), { recursive: true })
    await writeFile(path, '{}\n')
    await until(() => changes > 0)
    stop()

    // Assert
    expect(changes).toBeGreaterThan(0)
  })
})
