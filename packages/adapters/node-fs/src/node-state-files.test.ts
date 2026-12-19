import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ErrorBody, Result } from '@dck/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createNodeStateFiles } from './node-state-files.ts'

let folder = ''

function value<T>(result: Result<T, ErrorBody>): T {
  if (!result.ok) throw new Error(`invariant: ${JSON.stringify(result)}`)
  return result.value
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'dck-state-'))
})

afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

describe('createNodeStateFiles', () => {
  it('should read nothing when the file or its folder is missing', async () => {
    // Arrange
    const files = createNodeStateFiles()

    // Act
    const missing = value(await files.read(join(folder, 'tabs.json')))
    const noFolder = value(await files.read(join(folder, 'gone', 'tabs.json')))

    // Assert
    expect(missing).toBeUndefined()
    expect(noFolder).toBeUndefined()
  })

  it('should fail with the system code when a file exists but cannot be read', async () => {
    // Arrange
    const files = createNodeStateFiles()
    const path = join(folder, 'tabs.json')
    await mkdir(path)

    // Act
    const read = await files.read(path)

    // Assert
    expect(read.ok).toBe(false)
    if (!read.ok) expect(read.error.data?.code).toBe('DCK-FIL-002')
    if (!read.ok) expect(read.error.message).toContain('EISDIR')
  })

  it('should create the folder and leave only the file when writing', async () => {
    // Arrange
    const files = createNodeStateFiles()
    const path = join(folder, 'deep', 'settings.json')

    // Act
    const written = await files.write(path, '{"a":1}')

    // Assert
    expect(written.ok).toBe(true)
    expect(value(await files.read(path))).toBe('{"a":1}')
    expect(await readdir(join(folder, 'deep'))).toEqual(['settings.json'])
  })

  it('should keep one whole write when two write the same file at once', async () => {
    // Arrange
    const files = createNodeStateFiles()
    const path = join(folder, 'cache.json')
    const first = 'a'.repeat(200_000)
    const second = 'b'.repeat(200_000)

    // Act
    const results = await Promise.all([files.write(path, first), files.write(path, second)])

    // Assert
    expect(results.every((result) => result.ok)).toBe(true)
    expect([first, second]).toContain(value(await files.read(path)))
    expect(await readdir(folder)).toEqual(['cache.json'])
  })

  it.skipIf(process.platform === 'win32')(
    'should let only the user read a private file and its folder when written private',
    async () => {
      // Arrange
      const files = createNodeStateFiles()
      const path = join(folder, 'state', 'views-cache.json')

      // Act
      await files.write(path, '{}', { private: true })

      // Assert
      expect((await stat(path)).mode & 0o777).toBe(0o600)
      expect((await stat(join(folder, 'state'))).mode & 0o777).toBe(0o700)
    },
  )

  it('should fail and leave no temporary file when the folder cannot be written', async () => {
    // Arrange
    const files = createNodeStateFiles()
    const path = join(folder, 'file-in-the-way', 'settings.json')
    await writeFile(join(folder, 'file-in-the-way'), '')

    // Act
    const written = await files.write(path, '{}')

    // Assert
    expect(written.ok).toBe(false)
    if (!written.ok) expect(written.error.data?.code).toBe('DCK-FIL-003')
    expect(await readdir(folder)).toEqual(['file-in-the-way'])
  })

  it('should list the files of a folder without its sub folders when listing', async () => {
    // Arrange
    const files = createNodeStateFiles()
    await writeFile(join(folder, 'dusk.json'), '{}')
    await mkdir(join(folder, 'nested.json'))

    // Act
    const names = value(await files.list(folder))
    const missing = value(await files.list(join(folder, 'gone')))

    // Assert
    expect(names).toEqual(['dusk.json'])
    expect(missing).toEqual([])
  })

  it('should give the size in bytes, and nothing when the file is missing', async () => {
    // Arrange
    const files = createNodeStateFiles()
    await writeFile(join(folder, 'theme.json'), 'ação')

    // Act
    const size = value(await files.size(join(folder, 'theme.json')))
    const missing = value(await files.size(join(folder, 'gone.json')))

    // Assert
    expect(size).toBe(6)
    expect(missing).toBeUndefined()
  })
})
