import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFileExtensionFinder } from '@dck/adapter-extension-files'
import { createJsoncSettingsText } from '@dck/adapter-jsonc'
import { createNodeStateFiles } from '@dck/adapter-node-fs'
import { EXTENSION_API_VERSION, type Logger } from '@dck/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createExtensionThemes, EXTENSION_THEMES_TOTAL_MAX } from './extension-themes.ts'
import { createThemeReader } from './theme-reader.ts'

const APP_VERSION = '0.18.0'
const SECRET = 'token-abc123'

let directory = ''
let extensionsDir = ''

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dck-extension-themes-'))
  extensionsDir = join(directory, 'extensions')
})

afterEach(() => rm(directory, { recursive: true, force: true }))

function recordingLogger() {
  const lines: unknown[][] = []
  const logger: Logger = {
    info: (...args) => void lines.push(args),
    warn: (...args) => void lines.push(args),
    error: (...args) => void lines.push(args),
  }
  return { logger, lines }
}

function make(disabled: readonly string[] = [], logger = recordingLogger().logger) {
  const finder = createFileExtensionFinder({
    installedDir: extensionsDir,
    globalDir: directory,
    implicit: { apiVersion: EXTENSION_API_VERSION, appVersion: APP_VERSION, points: {} },
  })
  const reader = createThemeReader({
    text: createJsoncSettingsText(),
    files: createNodeStateFiles(),
    logger,
  })
  return createExtensionThemes({
    finder,
    reader,
    appVersion: APP_VERSION,
    disabled: async () => new Set(disabled),
    logger,
  })
}

async function extension(id: string, name: string, themes: Record<string, string>) {
  const folder = join(extensionsDir, id)
  await mkdir(join(folder, 'themes'), { recursive: true })
  const manifest = {
    id,
    name,
    version: '1.0.0',
    apiVersion: EXTENSION_API_VERSION,
    engines: { dck: '>=0.3.0' },
    contributes: { themes: Object.keys(themes).map((path) => ({ path })) },
  }
  await writeFile(join(folder, 'dck-extension.json'), JSON.stringify(manifest))
  for (const [path, content] of Object.entries(themes))
    await writeFile(join(folder, ...path.split('/')), content)
  return folder
}

const theme = (name: string, type: 'dark' | 'light', extra: Record<string, unknown> = {}) =>
  JSON.stringify({ name, type, colors: { bg: '#101418' }, ...extra })

describe('createExtensionThemes', () => {
  it('should list no theme when no extension is installed', async () => {
    // Arrange
    const themes = make()

    // Act
    const listed = await themes.list()

    // Assert
    expect(listed).toEqual([])
  })

  it('should read each declared file with its extension when an installed extension declares themes', async () => {
    // Arrange
    const folder = await extension('acme.themes', 'Acme Themes', {
      'themes/dusk-dark.json': `// Dusk\n${theme('Dusk', 'dark', { colors: { bg: '#101418', panel: '#000000' } })}`,
      'themes/dusk-light.json': theme('Dusk', 'light'),
    })

    // Act
    const listed = await make().list()

    // Assert
    expect(listed).toEqual([
      {
        file: 'themes/dusk-dark.json',
        path: join(folder, 'themes', 'dusk-dark.json'),
        extension: { id: 'acme.themes', name: 'Acme Themes' },
        theme: { name: 'Dusk', type: 'dark', colors: { bg: '#101418' }, terminal: {}, syntax: {} },
        issues: [{ key: 'colors.panel', kind: 'unknown' }],
      },
      {
        file: 'themes/dusk-light.json',
        path: join(folder, 'themes', 'dusk-light.json'),
        extension: { id: 'acme.themes', name: 'Acme Themes' },
        theme: { name: 'Dusk', type: 'light', colors: { bg: '#101418' }, terminal: {}, syntax: {} },
        issues: [],
      },
    ])
  })

  it('should contribute nothing when the extension is disabled', async () => {
    // Arrange
    await extension('acme.themes', 'Acme Themes', { 'themes/dusk.json': theme('Dusk', 'dark') })

    // Act
    const listed = await make(['acme.themes']).list()

    // Assert
    expect(listed).toEqual([])
  })

  it('should leave a file out and warn when it is missing, broken or names no theme', async () => {
    // Arrange
    const { logger, lines } = recordingLogger()
    await extension('acme.themes', 'Acme Themes', {
      'themes/broken.json': '{ "name": "Broken", ',
      'themes/nameless.json': JSON.stringify({ type: 'dark' }),
      'themes/typeless.json': JSON.stringify({ name: 'Typeless' }),
      'themes/dusk.json': theme('Dusk', 'dark'),
    })
    await writeFile(
      join(extensionsDir, 'acme.themes', 'dck-extension.json'),
      JSON.stringify({
        id: 'acme.themes',
        name: 'Acme Themes',
        version: '1.0.0',
        apiVersion: EXTENSION_API_VERSION,
        engines: { dck: '>=0.3.0' },
        contributes: {
          themes: [
            { path: 'themes/missing.json' },
            { path: 'themes/broken.json' },
            { path: 'themes/nameless.json' },
            { path: 'themes/typeless.json' },
            { path: 'themes/dusk.json' },
          ],
        },
      }),
    )

    // Act
    const listed = await make([], logger).list()

    // Assert
    expect(listed.map((entry) => entry.file)).toEqual(['themes/dusk.json'])
    // The files are read in parallel, so the order of the warnings is not fixed
    expect(lines.map(([, context]) => (context as { file: string }).file).sort()).toEqual([
      'acme.themes/themes/broken.json',
      'acme.themes/themes/missing.json',
      'acme.themes/themes/nameless.json',
      'acme.themes/themes/typeless.json',
    ])
  })

  it('should leave a linked file out quietly with no content in the logs when it points outside the extension', async () => {
    // Arrange
    const { logger, lines } = recordingLogger()
    const outside = join(directory, 'outside')
    await mkdir(outside)
    await writeFile(join(outside, 'id_ed25519'), `-----BEGIN KEY-----\n${SECRET}\n`)
    await writeFile(join(outside, 'config.json'), JSON.stringify({ token: SECRET }))
    const folder = await extension('acme.themes', 'Acme Themes', {
      'themes/dusk.json': theme('Dusk', 'dark'),
    })
    await symlink(join(outside, 'id_ed25519'), join(folder, 'themes', 'key.json'))
    await symlink(join(outside, 'config.json'), join(folder, 'themes', 'config.json'))
    await writeFile(
      join(folder, 'dck-extension.json'),
      JSON.stringify({
        id: 'acme.themes',
        name: 'Acme Themes',
        version: '1.0.0',
        apiVersion: EXTENSION_API_VERSION,
        engines: { dck: '>=0.3.0' },
        contributes: {
          themes: [
            { path: 'themes/key.json' },
            { path: 'themes/config.json' },
            { path: 'themes/dusk.json' },
          ],
        },
      }),
    )

    // Act
    const listed = await make([], logger).list()

    // Assert
    expect(listed.map((entry) => entry.file)).toEqual(['themes/dusk.json'])
    expect(lines).toHaveLength(2)
    expect(lines.every(([, context]) => JSON.stringify(context).includes('acme.themes/'))).toBe(
      true,
    )
    expect(JSON.stringify(lines)).not.toContain(SECRET)
    expect(JSON.stringify(listed)).not.toContain(SECRET)
  })

  it('should keep the value found out of the issues when a theme has values it does not use', async () => {
    // Arrange
    await extension('acme.themes', 'Acme Themes', {
      'themes/dusk.json': theme('Dusk', 'dark', { token: SECRET, colors: { bg: SECRET } }),
    })

    // Act
    const listed = await make().list()

    // Assert
    expect(listed[0]?.issues).toEqual([
      { key: 'token', kind: 'unknown' },
      { key: 'colors.bg', kind: 'ignored' },
    ])
    expect(JSON.stringify(listed)).not.toContain(SECRET)
  })

  it('should read no more than the total limit when extensions declare more themes', async () => {
    // Arrange
    const { logger, lines } = recordingLogger()
    for (let index = 0; index < 6; index += 1) {
      const files = Object.fromEntries(
        Array.from({ length: 20 }, (_, item) => [
          `themes/t${item}.json`,
          theme(`T${index}-${item}`, 'dark'),
        ]),
      )
      await extension(`acme.pack${index}`, `Pack ${index}`, files)
    }

    // Act
    const listed = await make([], logger).list()

    // Assert
    expect(listed).toHaveLength(EXTENSION_THEMES_TOTAL_MAX)
    expect(listed.at(-1)?.extension.id).toBe('acme.pack4')
    expect(lines).toEqual([
      ['too many extension themes, the rest left out', { count: 120, max: 100 }],
    ])
  })

  it('should tell its listeners when a reload finds an extension added or disabled', async () => {
    // Arrange
    const disabled = new Set<string>()
    const finder = createFileExtensionFinder({
      installedDir: extensionsDir,
      globalDir: directory,
      implicit: { apiVersion: EXTENSION_API_VERSION, appVersion: APP_VERSION, points: {} },
    })
    const { logger } = recordingLogger()
    const themes = createExtensionThemes({
      finder,
      reader: createThemeReader({
        text: createJsoncSettingsText(),
        files: createNodeStateFiles(),
        logger,
      }),
      appVersion: APP_VERSION,
      disabled: async () => disabled,
      logger,
    })
    await themes.load()
    const heard: string[][] = []
    themes.onChange((list) => heard.push(list.map((entry) => entry.theme?.name ?? '')))

    // Act
    await extension('acme.themes', 'Acme Themes', { 'themes/dusk.json': theme('Dusk', 'dark') })
    await themes.reload()
    await themes.reload()
    disabled.add('acme.themes')
    await themes.reload()

    // Assert
    expect(heard).toEqual([['Dusk'], []])
  })
})
