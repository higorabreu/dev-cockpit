import {
  type ExtensionTheme,
  type Settings,
  type ThemeFile,
  themeKey,
  type UserTheme,
  type UserThemes,
} from '@dck/core'
import {
  builtinThemes,
  type ContrastCheck,
  contrastChecks,
  DEFAULT_THEME_NAME,
  mergedThemes,
  resolveTheme,
  type ThemeDefinition,
  type ThemeName,
  type ThemeTokens,
  tokens,
  withTheme,
} from '@dck/design'

export interface ThemeEntry {
  readonly definition: ThemeDefinition
  // The file a user theme comes from; undefined for a built-in one
  readonly user?: UserTheme
  // The installed extension's file a theme comes from, read-only
  readonly extension?: ExtensionTheme
}

export interface ThemeCatalog {
  // Where user themes live, beside settings.json
  readonly folder: string
  // The themes of a type: the built-in ones first, then the user's by name, then the extensions' by
  // extension and name
  of(type: ThemeName): readonly ThemeEntry[]
  find(name: string, type: ThemeName): ThemeEntry | undefined
  // Themes left out because a theme of their type already has their name
  readonly taken: readonly (UserTheme | ExtensionTheme)[]
}

const byName = (a: ThemeEntry, b: ThemeEntry) => a.definition.name.localeCompare(b.definition.name)

const byExtension = (a: ThemeEntry, b: ThemeEntry) =>
  (a.extension?.extension.name ?? '').localeCompare(b.extension?.extension.name ?? '') ||
  (a.extension?.extension.id ?? '').localeCompare(b.extension?.extension.id ?? '') ||
  byName(a, b)

const builtIn = (entry: ThemeEntry) => !entry.user && !entry.extension

export const isExtensionTheme = (file: UserTheme | ExtensionTheme): file is ExtensionTheme =>
  'extension' in file

// A name and type taken keeps the first: built-in, then the user's files, then the extensions in the
// loader's order, so installing an extension never changes a theme the user picked (D110)
export function createThemeCatalog(
  user: UserThemes,
  extensions: readonly ExtensionTheme[] = [],
): ThemeCatalog {
  const entries = new Map<string, ThemeEntry>()
  for (const definition of builtinThemes) entries.set(themeKey(definition), { definition })
  const taken: (UserTheme | ExtensionTheme)[] = []
  const add = (file: UserTheme | ExtensionTheme, entry: (theme: ThemeFile) => ThemeEntry) => {
    if (!file.theme) return
    const key = themeKey(file.theme)
    if (entries.has(key)) taken.push(file)
    else entries.set(key, entry(file.theme))
  }
  for (const file of user.themes) add(file, (theme) => ({ definition: theme, user: file }))
  for (const file of extensions) add(file, (theme) => ({ definition: theme, extension: file }))
  const all = [...entries.values()]
  return {
    folder: user.folder,
    of: (type) => {
      const ofType = all.filter((entry) => entry.definition.type === type)
      return [
        ...ofType.filter(builtIn),
        ...ofType.filter((entry) => entry.user).sort(byName),
        ...ofType.filter((entry) => entry.extension).sort(byExtension),
      ]
    },
    find: (name, type) => entries.get(themeKey({ name, type })),
    taken,
  }
}

export interface ActiveTheme {
  readonly entry: ThemeEntry
  // The theme's own type, which a mode normally matches
  readonly type: ThemeName
  // The name the settings give this mode matches no theme: dck is in its place
  readonly missing: boolean
  // The name is a built-in theme merged into this one, which is in its place
  readonly mergedInto?: string
  // dck's own colors for the type, then the theme, then the user's overrides
  readonly tokens: ThemeTokens
}

type ThemeSettings = Pick<Settings, 'colorTheme' | 'colorCustomizations'>

// A mode's theme; one of the other type named by hand is used as it is
export function activeTheme(
  catalog: ThemeCatalog,
  settings: ThemeSettings,
  mode: ThemeName,
): ActiveTheme {
  const lookup = (name: string) =>
    catalog.find(name, mode) ?? catalog.find(name, mode === 'dark' ? 'light' : 'dark')
  const name = settings.colorTheme[mode]
  const found = lookup(name)
  const successor = found ? undefined : mergedThemes[name]
  const merged = successor === undefined ? undefined : lookup(successor)
  const entry = found ??
    merged ??
    catalog.find(DEFAULT_THEME_NAME, mode) ?? {
      definition: { name: DEFAULT_THEME_NAME, type: mode },
    }
  const { type } = entry.definition
  return {
    entry,
    type,
    missing: found === undefined && merged === undefined,
    ...(merged ? { mergedInto: merged.definition.name } : {}),
    tokens: resolveTheme(tokens, type, [entry.definition, settings.colorCustomizations]),
  }
}

// The pairs below their minimum, each pair of colors once with its weakest reading: the screen names the
// tokens to change, and several checks often read the same two
export function contrastFailures(type: ThemeName, theme: ThemeTokens): readonly ContrastCheck[] {
  const weakest = new Map<string, ContrastCheck>()
  for (const check of contrastChecks(withTheme(tokens, type, theme), type)) {
    if (check.passes) continue
    const key = `${check.foreground}|${check.background}`
    const seen = weakest.get(key)
    if (!seen || check.ratio < seen.ratio) weakest.set(key, check)
  }
  return [...weakest.values()].sort((a, b) => a.ratio - b.ratio)
}

// A free name for a copy of a theme: "<name> copy", then "<name> copy 2" and on
export function copyName(catalog: ThemeCatalog, name: string, type: ThemeName): string {
  for (let index = 1; ; index += 1) {
    const candidate = index === 1 ? `${name} copy` : `${name} copy ${index}`
    if (!catalog.find(candidate, type)) return candidate
  }
}

// The whole theme, without the user's overrides, so the new file shows every color there is to change
export function themeCopy(catalog: ThemeCatalog, entry: ThemeEntry): ThemeFile {
  const { name, type } = entry.definition
  const resolved = resolveTheme(tokens, type, [entry.definition])
  return {
    name: copyName(catalog, name, type),
    type,
    colors: { ...resolved.color },
    terminal: { ...resolved.terminal },
    syntax: { ...resolved.syntax },
  }
}
