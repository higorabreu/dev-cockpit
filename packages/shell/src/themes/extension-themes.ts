import { join } from 'node:path'
import {
  CONTRIBUTION_POINTS,
  contributionsFor,
  EXTENSION_API_VERSION,
  type ExtensionFinder,
  type ExtensionTheme,
  type LoadedExtension,
  type Logger,
  loadExtensions,
  type ThemeContribution,
  themesPoint,
} from '@dck/core'
import type { ThemeReader } from './theme-reader.ts'

export interface ExtensionThemesOptions {
  readonly finder: ExtensionFinder
  readonly reader: ThemeReader
  readonly appVersion: string
  // The `extensions.disabled` setting, read on every load; the first waits for the settings, read meanwhile
  disabled(): Promise<ReadonlySet<string>>
  readonly logger: Logger
}

// The user's folder holds up to as many; past this an extension holds something else
export const EXTENSION_THEMES_TOTAL_MAX = 100

interface Declared {
  readonly extension: LoadedExtension
  readonly entry: ThemeContribution
}

// The themes the active installed extensions declare, read like the user's files
export function createExtensionThemes(options: ExtensionThemesOptions) {
  const { finder, reader, logger } = options
  let current: readonly ExtensionTheme[] = []
  let loaded: Promise<readonly ExtensionTheme[]> | undefined
  const listeners = new Set<(themes: readonly ExtensionTheme[]) => void>()
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task)
    queue = run.catch(() => undefined)
    return run
  }

  async function declared(): Promise<readonly Declared[]> {
    const [found, disabled] = await Promise.all([finder.find(), options.disabled()])
    // Built-in extensions bring no themes, and their reserved owner keeps them apart from installed ids
    const report = loadExtensions({
      candidates: found,
      points: CONTRIBUTION_POINTS,
      disabled,
      apiVersion: EXTENSION_API_VERSION,
      appVersion: options.appVersion,
    })
    const all = contributionsFor(report, themesPoint).flatMap(({ extension, declaration }) =>
      declaration.map((entry) => ({ extension, entry })),
    )
    if (all.length > EXTENSION_THEMES_TOTAL_MAX)
      logger.warn('too many extension themes, the rest left out', {
        count: all.length,
        max: EXTENSION_THEMES_TOTAL_MAX,
      })
    return all.slice(0, EXTENSION_THEMES_TOTAL_MAX)
  }

  const pathOf = ({ extension, entry }: Declared) =>
    join(extension.location, ...entry.path.split('/'))

  async function readOne(item: Declared): Promise<ExtensionTheme | undefined> {
    const { id, name } = item.extension.manifest
    const label = `${id}/${item.entry.path}`
    const read = await reader.read(pathOf(item), label)
    if (read === undefined) return undefined
    if (read.theme === undefined) {
      logger.warn('extension theme is not valid JSON, left out', { file: label, ...read.invalid })
      return undefined
    }
    return {
      file: item.entry.path,
      path: pathOf(item),
      extension: { id, name },
      theme: read.theme,
      // The value found stays out: the file is third-party and only the key and the reason are shown
      issues: read.issues.map(({ key, kind }) => ({ key, kind })),
      ...(read.invalid ? { invalid: read.invalid } : {}),
    }
  }

  async function read(): Promise<readonly ExtensionTheme[]> {
    const items = await declared()
    reader.keep(new Set(items.map(pathOf)))
    const themes = await Promise.all(items.map(readOne))
    return themes.filter((theme): theme is ExtensionTheme => theme !== undefined)
  }

  function adopt(next: readonly ExtensionTheme[]) {
    const changed = JSON.stringify(next) !== JSON.stringify(current)
    current = next
    if (changed) for (const listener of listeners) listener(current)
  }

  // Started once, on start, beside the user's folder
  const load = (): Promise<readonly ExtensionTheme[]> => {
    loaded ??= serial(async () => {
      current = await read()
      return current
    })
    return loaded
  }

  return {
    load,
    list: (): Promise<readonly ExtensionTheme[]> => load().then(() => current),
    // An extension came, went or was replaced, or the disabled list changed
    reload(): Promise<void> {
      return serial(async () => adopt(await read()))
    },
    onChange(listener: (themes: readonly ExtensionTheme[]) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
