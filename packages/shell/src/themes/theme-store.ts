import { join } from 'node:path'
import {
  type Logger,
  noUserThemes,
  parseThemeFile,
  type SettingsFileLocation,
  type SettingsText,
  type StateFiles,
  type ThemeFile,
  themeFileBase,
  type UserTheme,
  type UserThemes,
} from '@dck/core'

export interface ThemeStoreOptions {
  // The themes folder beside settings.json; created by the first theme written
  readonly folder: string
  readonly text: SettingsText
  readonly files: StateFiles
  readonly logger: Logger
}

// A theme is a few kilobytes; past these the folder holds something else
const MAX_THEMES = 100
const MAX_BYTES = 256 * 1024
const EXTENSION = '.json'

const stem = (file: string) => file.slice(0, -EXTENSION.length)

export function createThemeStore(options: ThemeStoreOptions) {
  const { folder, text, files: disk, logger } = options
  let current: UserThemes = noUserThemes(folder)
  let loaded: Promise<UserThemes> | undefined
  // The last version of each file that read as JSON with comments, kept while a save leaves it broken
  const lastGood = new Map<string, ThemeFile>()
  const listeners = new Set<(themes: UserThemes) => void>()
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task)
    queue = run.catch(() => undefined)
    return run
  }

  async function files(): Promise<string[]> {
    const names = await disk.list(folder)
    if (!names.ok) {
      logger.warn('themes folder unreadable', { folder, error: names.error.message })
      return []
    }
    return names.value
      .filter((name) => name.endsWith(EXTENSION))
      .sort()
      .slice(0, MAX_THEMES)
  }

  async function readOne(file: string): Promise<UserTheme | undefined> {
    const path = join(folder, file)
    const size = await disk.size(path)
    if (size.ok && size.value !== undefined && size.value > MAX_BYTES) {
      logger.warn('theme file too large, left out', { file })
      return undefined
    }
    const content = size.ok ? await disk.read(path) : size
    if (!content.ok) {
      logger.warn('theme file unreadable', { file, error: content.error.message })
      return undefined
    }
    // Removed between the listing and the read
    if (content.value === undefined) return undefined
    const read = text.read(content.value)
    if (read.kind === 'invalid') {
      const kept = lastGood.get(file)
      return kept
        ? { file, path, theme: kept, issues: [], invalid: read.at }
        : { file, path, issues: [], invalid: read.at }
    }
    const { theme, issues } = parseThemeFile(read.value, stem(file))
    lastGood.set(file, theme)
    return { file, path, theme, issues }
  }

  async function read(): Promise<UserThemes> {
    const names = await files()
    for (const file of lastGood.keys()) if (!names.includes(file)) lastGood.delete(file)
    const themes = (await Promise.all(names.map(readOne))).filter(
      (theme): theme is UserTheme => theme !== undefined,
    )
    return { folder, themes }
  }

  async function freeName(theme: ThemeFile): Promise<string> {
    const base = themeFileBase(theme.name)
    for (let index = 1; ; index += 1) {
      const name = `${index === 1 ? base : `${base}-${index}`}${EXTENSION}`
      const taken = await disk.size(join(folder, name))
      // A name that cannot be checked is tried: the write then says why it failed
      if (!taken.ok || taken.value === undefined) return name
    }
  }

  function adopt(next: UserThemes) {
    const changed = JSON.stringify(next) !== JSON.stringify(current)
    current = next
    if (changed) for (const listener of listeners) listener(current)
  }

  // Started once, on start; every list waits for it
  const load = (): Promise<UserThemes> => {
    loaded ??= serial(async () => {
      current = await read()
      return current
    })
    return loaded
  }

  return {
    load,
    list: (): Promise<UserThemes> => load().then(() => current),
    // The folder changed on disk: a save, a new file, a removal
    reload(): Promise<void> {
      return serial(async () => adopt(await read()))
    },
    // A new file named after the theme, never over another; written beside it and renamed
    create(theme: ThemeFile): Promise<SettingsFileLocation | undefined> {
      return serial(async () => {
        const path = join(folder, await freeName(theme))
        const written = await disk.write(path, `${JSON.stringify(theme, null, 2)}\n`)
        if (!written.ok) {
          logger.error('could not write theme', { folder, error: written.error.message })
          return undefined
        }
        logger.info('theme written', { file: path })
        adopt(await read())
        return { path, folder }
      })
    },
    onChange(listener: (themes: UserThemes) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
