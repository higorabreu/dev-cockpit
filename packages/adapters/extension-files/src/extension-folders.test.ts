import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Logger, PACKAGE_LIMITS, type PackageFile } from '@dck/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createExtensionFolders,
  type ExtensionFoldersOptions,
  type FolderSystem,
  nodeFolderSystem,
} from './extension-folders.ts'

let root = ''
let extensions = ''

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dck-folders-'))
  extensions = join(root, 'config', 'extensions')
})

afterEach(() => rm(root, { recursive: true, force: true }))

const text = (value: string) => new TextEncoder().encode(value)
const files = (version: string): PackageFile[] => [
  { path: 'dck-extension.json', bytes: text(`{"version":"${version}"}`) },
  { path: 'themes/nord.json', bytes: text('{}') },
]

async function source(layout: Record<string, string>) {
  const folder = join(root, 'src', 'nord')
  for (const [path, content] of Object.entries(layout)) {
    await mkdir(join(folder, path, '..'), { recursive: true })
    await writeFile(join(folder, path), content)
  }
  return folder
}

function recordingLogger() {
  const lines: { level: string; message: string; context: unknown }[] = []
  const at = (level: string) => (message: string, context?: unknown) =>
    void lines.push({ level, message, context })
  const logger: Logger = { info: at('info'), warn: at('warn'), error: at('error') }
  return { logger, lines }
}

const folders = (overrides: Partial<ExtensionFoldersOptions> = {}) =>
  createExtensionFolders({
    installedDir: extensions,
    cwd: join(root, 'src'),
    home: root,
    pid: 4242,
    isAlive: (pid) => pid === 4242,
    ...overrides,
  })

const codeOf = (result: { ok: boolean; error?: { data?: { code: string } } }) =>
  result.ok ? undefined : result.error?.data?.code

const versionAt = async (folder: string) =>
  JSON.parse(await readFile(join(folder, 'dck-extension.json'), 'utf8')).version

describe('createExtensionFolders read', () => {
  it('should read every file with its relative path when the folder is given relative to the current one', async () => {
    await source({ 'dck-extension.json': '{}', 'themes/nord.json': '{"a":1}' })

    const result = await folders().read('./nord')

    expect(result.ok && result.value.location).toBe(join(root, 'src', 'nord'))
    expect(result.ok && result.value.entries.map((entry) => [entry.kind, entry.path])).toEqual([
      ['file', 'dck-extension.json'],
      ['directory', 'themes'],
      ['file', 'themes/nord.json'],
    ])
  })

  it('should read the folder under the home folder when the path starts with a tilde', async () => {
    await source({ 'dck-extension.json': '{}' })

    const result = await folders().read('~/src/nord')

    expect(result.ok && result.value.location).toBe(join(root, 'src', 'nord'))
  })

  it('should report a link without following it when the folder holds one', async () => {
    const folder = await source({ 'dck-extension.json': '{}' })
    await symlink('/etc/passwd', join(folder, 'passwd'))

    const result = await folders().read(folder)

    expect(result.ok && result.value.entries).toContainEqual({ kind: 'link', path: 'passwd' })
  })

  it('should leave the repository data out when the folder is a git checkout', async () => {
    const folder = await source({
      'dck-extension.json': '{}',
      '.git/HEAD': 'ref',
      '.github/a.yml': '',
    })

    const result = await folders().read(folder)

    expect(result.ok && result.value.entries.map((entry) => entry.path)).toEqual([
      '.github',
      '.github/a.yml',
      'dck-extension.json',
    ])
  })

  it('should stop before reading the files when the folder holds more than the limit', async () => {
    const layout = Object.fromEntries(
      Array.from({ length: PACKAGE_LIMITS.files + 1 }, (_, index) => [`f${index}.json`, '{}']),
    )
    const folder = await source(layout)
    let reads = 0
    const system: FolderSystem = {
      ...nodeFolderSystem,
      read: (path) => {
        reads += 1
        return nodeFolderSystem.read(path)
      },
    }

    const result = await folders({ system }).read(folder)

    expect(codeOf(result)).toBe('DCK-EXT-006')
    expect(reads).toBe(PACKAGE_LIMITS.files)
  })

  it('should stop before reading a file when the sizes add up to more than the limit', async () => {
    const folder = await source({ 'dck-extension.json': '{}' })
    await writeFile(join(folder, 'big.bin'), new Uint8Array(PACKAGE_LIMITS.bytes + 1))

    const result = await folders().read(folder)

    expect(codeOf(result)).toBe('DCK-EXT-006')
  })

  it('should be not found when the folder does not exist', async () => {
    expect(codeOf(await folders().read('./missing'))).toBe('DCK-EXT-004')
  })

  it('should be not found when the path is a file', async () => {
    await source({ 'dck-extension.json': '{}' })

    expect(codeOf(await folders().read('./nord/dck-extension.json'))).toBe('DCK-EXT-004')
  })
})

describe('createExtensionFolders install', () => {
  it('should write the files into the extensions folder without an executable mode when installing', async () => {
    const result = await folders().install('acme.nord', files('1.0.0'))

    const target = join(extensions, 'acme.nord')
    expect(result).toEqual({ ok: true, value: target })
    expect(await versionAt(target)).toBe('1.0.0')
    expect((await stat(join(target, 'themes', 'nord.json'))).mode & 0o111).toBe(0)
    expect((await stat(join(target, 'themes'))).mode & 0o700).toBe(0o700)
    expect(await readdir(join(extensions, '.staging'))).toEqual([])
  })

  it('should end with the rename into the extensions folder when it replaces a copy', async () => {
    await folders().install('acme.nord', files('1.0.0'))
    const steps: string[] = []
    const system: FolderSystem = {
      ...nodeFolderSystem,
      rename: async (from, to) => {
        steps.push(`rename ${from.replace(root, '')} -> ${to.replace(root, '')}`)
        await nodeFolderSystem.rename(from, to)
      },
      remove: async (path) => {
        steps.push(`remove ${path.replace(root, '')}`)
        await nodeFolderSystem.remove(path)
      },
    }

    await folders({ system, random: () => 'r1' }).install(
      'acme.nord',
      files('1.1.0'),
      join(extensions, 'acme.nord'),
    )

    // Only renames reach the extensions folder itself; the old copy is deleted inside the hidden staging
    expect(steps).toEqual([
      'rename /config/extensions/acme.nord -> /config/extensions/.staging/remove-4242-r1',
      'rename /config/extensions/.staging/install-4242-r1 -> /config/extensions/acme.nord',
      'remove /config/extensions/.staging/remove-4242-r1',
    ])
    expect(await versionAt(join(extensions, 'acme.nord'))).toBe('1.1.0')
  })

  it('should put the old copy back and remove the stage when the rename into place fails', async () => {
    await folders().install('acme.nord', files('1.0.0'))
    const system: FolderSystem = {
      ...nodeFolderSystem,
      rename: async (from, to) => {
        if (from.includes('install-')) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
        await nodeFolderSystem.rename(from, to)
      },
    }

    const result = await folders({ system }).install(
      'acme.nord',
      files('1.1.0'),
      join(extensions, 'acme.nord'),
    )

    expect(codeOf(result)).toBe('DCK-EXT-008')
    expect(await versionAt(join(extensions, 'acme.nord'))).toBe('1.0.0')
    expect(await readdir(join(extensions, '.staging'))).toEqual([])
  })

  it('should leave the installed copy untouched when writing the stage fails', async () => {
    await folders().install('acme.nord', files('1.0.0'))
    const system: FolderSystem = {
      ...nodeFolderSystem,
      write: async () => {
        throw Object.assign(new Error('full'), { code: 'ENOSPC' })
      },
    }

    const result = await folders({ system }).install(
      'acme.nord',
      files('1.1.0'),
      join(extensions, 'acme.nord'),
    )

    expect(codeOf(result)).toBe('DCK-EXT-008')
    expect(result.ok ? '' : result.error.message).toContain('ENOSPC')
    expect(await versionAt(join(extensions, 'acme.nord'))).toBe('1.0.0')
    expect(await readdir(join(extensions, '.staging'))).toEqual([])
  })

  it('should refuse to replace a folder when it is outside the extensions folder', async () => {
    const result = await folders().install('acme.nord', files('1.0.0'), join(root, 'src'))

    expect(codeOf(result)).toBe('DCK-EXT-008')
  })

  it('should remove and log what a crashed install left when its process is gone', async () => {
    const stale = join(extensions, '.staging', 'install-77-dead')
    const live = join(extensions, '.staging', 'install-88-live')
    await mkdir(stale, { recursive: true })
    await mkdir(live, { recursive: true })
    const { logger, lines } = recordingLogger()

    await folders({ logger, isAlive: (pid) => pid === 88 }).install('acme.nord', files('1.0.0'))

    expect(await readdir(join(extensions, '.staging'))).toEqual(['install-88-live'])
    expect(lines).toEqual([
      { level: 'info', message: 'stale extension staging removed', context: { folder: stale } },
    ])
  })

  it('should keep one whole copy when two installs of the same id run at once', async () => {
    let turn = 0
    const make = () => folders({ random: () => `r${++turn}` })

    const results = await Promise.all([
      make().install('acme.nord', files('1.0.0')),
      make().install('acme.nord', files('2.0.0')),
    ])

    expect(results.some((result) => result.ok)).toBe(true)
    expect(['1.0.0', '2.0.0']).toContain(await versionAt(join(extensions, 'acme.nord')))
    expect(await readdir(join(extensions, 'acme.nord'))).toEqual(['dck-extension.json', 'themes'])
    expect(await readdir(join(extensions, '.staging'))).toEqual([])
  })

  it('should install both when two installs of different ids run at once', async () => {
    let turn = 0
    const make = () => folders({ random: () => `r${++turn}` })

    const results = await Promise.all([
      make().install('acme.nord', files('1.0.0')),
      make().install('acme.dusk', files('1.0.0')),
    ])

    expect(results.every((result) => result.ok)).toBe(true)
    expect((await readdir(extensions)).sort()).toEqual(['.staging', 'acme.dusk', 'acme.nord'])
    expect((await lstat(join(extensions, 'acme.dusk'))).isDirectory()).toBe(true)
  })
})

describe('createExtensionFolders remove', () => {
  it('should rename the folder out of the extensions folder before deleting it when removing', async () => {
    await folders().install('acme.nord', files('1.0.0'))
    const steps: string[] = []
    const system: FolderSystem = {
      ...nodeFolderSystem,
      rename: async (from, to) => {
        steps.push(`rename ${from.replace(root, '')} -> ${to.replace(root, '')}`)
        await nodeFolderSystem.rename(from, to)
      },
      remove: async (path) => {
        steps.push(`remove ${path.replace(root, '')}`)
        await nodeFolderSystem.remove(path)
      },
    }

    const result = await folders({ system, random: () => 'r1' }).remove(
      join(extensions, 'acme.nord'),
    )

    expect(result).toEqual({ ok: true, value: undefined })
    // The one change the extensions folder itself sees is the rename of the extension's folder
    expect(steps).toEqual([
      'rename /config/extensions/acme.nord -> /config/extensions/.staging/remove-4242-r1',
      'remove /config/extensions/.staging/remove-4242-r1',
    ])
    expect(await readdir(extensions)).toEqual(['.staging'])
    expect(await readdir(join(extensions, '.staging'))).toEqual([])
  })

  it('should succeed when the folder is already gone', async () => {
    const result = await folders().remove(join(extensions, 'acme.nord'))

    expect(result).toEqual({ ok: true, value: undefined })
  })

  it.each([
    ['outside the extensions folder', () => join(root, 'src', 'nord')],
    ['the extensions folder itself', () => extensions],
    ['the hidden staging folder', () => join(extensions, '.staging')],
    ['nested in an extension', () => join(extensions, 'acme.nord', 'themes')],
  ])('should refuse and delete nothing when the folder is %s', async (_name, location) => {
    await folders().install('acme.nord', files('1.0.0'))

    const result = await folders().remove(location())

    expect(codeOf(result)).toBe('DCK-EXT-008')
    expect(await versionAt(join(extensions, 'acme.nord'))).toBe('1.0.0')
  })

  it('should keep the extension and fail with DCK-EXT-008 when the rename fails', async () => {
    await folders().install('acme.nord', files('1.0.0'))
    const system: FolderSystem = {
      ...nodeFolderSystem,
      rename: async () => {
        throw Object.assign(new Error('denied'), { code: 'EACCES' })
      },
    }

    const result = await folders({ system }).remove(join(extensions, 'acme.nord'))

    expect(codeOf(result)).toBe('DCK-EXT-008')
    expect(result.ok ? '' : result.error.message).toContain('EACCES')
    expect(await versionAt(join(extensions, 'acme.nord'))).toBe('1.0.0')
  })

  it('should log and still succeed when the renamed copy cannot be deleted', async () => {
    await folders().install('acme.nord', files('1.0.0'))
    const { logger, lines } = recordingLogger()
    const system: FolderSystem = {
      ...nodeFolderSystem,
      remove: async () => {
        throw Object.assign(new Error('busy'), { code: 'EBUSY' })
      },
    }

    const result = await folders({ system, logger, random: () => 'r1' }).remove(
      join(extensions, 'acme.nord'),
    )

    expect(result.ok).toBe(true)
    expect(await readdir(extensions)).toEqual(['.staging'])
    expect(lines.map((line) => line.message)).toEqual(['removed extension not deleted'])
  })

  it('should remove what a crashed run left when it removes an extension', async () => {
    await folders().install('acme.nord', files('1.0.0'))
    await mkdir(join(extensions, '.staging', 'remove-77-dead'), { recursive: true })

    await folders().remove(join(extensions, 'acme.nord'))

    expect(await readdir(join(extensions, '.staging'))).toEqual([])
  })
})
