import { z } from 'zod'
import { NOTIFICATION_OPENS, NOTIFICATION_SOUNDS } from '../attention/notification-sound.ts'
import { parseServerUrl } from '../connections/url.ts'
import { CONNECTOR_ID_PATTERN } from '../connectors/connector.ts'
import { isBaseRef } from '../diff/base.ts'
import { DEFAULT_REGISTRY } from '../extensions/install/npm.ts'
import { EXTENSION_ID_MAX, EXTENSION_ID_PATTERN } from '../extensions/manifest.ts'
import { isFontName } from '../fonts/fonts.ts'
import { PANE_RATIO, SPLIT_PREFERENCES } from '../panes/panes.ts'
import type { ConnectionFields } from '../ports/connections.ts'
import { colorLayerSchema, THEME_NAME_MAX } from '../themes/theme-file.ts'
import { UPDATE_MODES } from '../updates/updater.ts'
import { isHoldTrigger } from './hold-trigger.ts'
import type { SettingsFileState } from './settings-file.ts'
import { isShortcutId, parseChord, SHORTCUT_IDS, type ShortcutId } from './shortcut-keys.ts'

export const LANGUAGES = ['auto', 'pt-BR', 'en'] as const
export const THEMES = ['dark', 'light', 'system'] as const

export const LIMITS = {
  opacity: { min: 0.3, max: 1 },
  fontSize: { min: 10, max: 32 },
  heightRatio: { min: 0.3, max: 1 },
  depth: { min: 1, max: 4 },
  projectsRoot: { max: 1024 },
  notifyAfterSeconds: { min: 5, max: 600 },
  disabledExtensions: { max: 200 },
  connections: { max: 20 },
  email: { max: 254 },
  paneRatio: { min: PANE_RATIO.min, max: PANE_RATIO.max },
  reviewBases: { max: 100 },
  path: { max: 4096 },
} as const

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

// A value out of range is clamped to the limit; a wrong type goes back to the default
const bounded = (min: number, max: number, fallback: number, whole = false) =>
  z
    .number()
    .finite()
    .transform((value) => clamp(whole ? Math.round(value) : value, min, max))
    .catch(fallback)

const asObject = (value: unknown) =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}

const section = <T extends z.ZodRawShape>(shape: T) => z.preprocess(asObject, z.object(shape))

// An entry that could never match a manifest id is dropped
const isExtensionId = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= EXTENSION_ID_MAX && EXTENSION_ID_PATTERN.test(value)

// A set kept as a sorted list: bad entries are dropped one by one instead of losing the whole list
const extensionIds = z.preprocess(
  (value) =>
    Array.isArray(value)
      ? [...new Set(value.filter(isExtensionId))].sort().slice(0, LIMITS.disabledExtensions.max)
      : [],
  z.array(z.string()).readonly(),
)

// One connector's account. No default: these are the addresses of the user's environment
const connectionSchema = section({
  // A value that is not a safe address becomes null
  url: z
    .preprocess(
      (value) => (typeof value === 'string' ? (parseServerUrl(value) ?? null) : null),
      z.string().nullable(),
    )
    .catch(null),
  // Left out of the file when the connector does not ask for one
  email: z.string().trim().max(LIMITS.email.max).pipe(z.email()).optional().catch(undefined),
})

// Keyed by connector id; an entry with a bad key is dropped and the others are kept
const connectionsSchema = z.preprocess(
  (value) =>
    Object.fromEntries(
      Object.entries(asObject(value))
        .filter(([id]) => CONNECTOR_ID_PATTERN.test(id))
        .slice(0, LIMITS.connections.max),
    ),
  z.record(z.string(), connectionSchema),
)

// The base picked per repository folder; an entry that is not a branch name (null included) is dropped
const reviewBasesSchema = z.preprocess(
  (value) =>
    Object.fromEntries(
      Object.entries(asObject(value))
        .filter(
          ([folder, name]) =>
            folder.length > 0 &&
            folder.length <= LIMITS.path.max &&
            typeof name === 'string' &&
            isBaseRef(name),
        )
        .slice(0, LIMITS.reviewBases.max),
    ),
  z.record(z.string(), z.string()),
)

// The actions whose key the user changed, each as its chord's text, kept as written; an entry that names no
// action or holds no chord an interface shortcut can take is dropped and the action keeps its default keys
const shortcutKeysSchema = z.preprocess(
  (value) =>
    Object.fromEntries(
      Object.entries(asObject(value)).filter(
        ([id, text]) =>
          isShortcutId(id) && typeof text === 'string' && parseChord(text) !== undefined,
      ),
    ),
  z.partialRecord(z.enum(SHORTCUT_IDS), z.string()),
)

export const CURSOR_STYLES = ['block', 'bar', 'underline'] as const
export type CursorStyle = (typeof CURSOR_STYLES)[number]
// Which Option key the terminal reads as Meta on a Mac keyboard; the other one types characters
export const MAC_OPTION_AS_META = ['left', 'both', 'none'] as const
export type MacOptionAsMeta = (typeof MAC_OPTION_AS_META)[number]

// The theme a mode uses, by name; one that names no theme is kept and the window uses dck in its place
export const DEFAULT_COLOR_THEME = 'dck'
const themeName = z.string().trim().min(1).max(THEME_NAME_MAX).catch(DEFAULT_COLOR_THEME)

// A family name, or null for the default; anything else goes back to the default
const fontName = z.string().trim().refine(isFontName).nullable().catch(null)

export const settingsSchema = z.preprocess(
  asObject,
  z.object({
    language: z.enum(LANGUAGES).catch('auto'),
    theme: z.enum(THEMES).catch('dark'),
    // The theme of each mode, as VS Code's preferred dark and light themes
    colorTheme: section({ dark: themeName, light: themeName }),
    // Single colors over the theme in use, both modes; an entry that names no token or holds no #rrggbb is
    // dropped
    colorCustomizations: colorLayerSchema,
    opacity: bounded(LIMITS.opacity.min, LIMITS.opacity.max, 1),
    fontSize: bounded(LIMITS.fontSize.min, LIMITS.fontSize.max, 16, true),
    appearance: section({
      // Null is the cockpit's own: Inter for text, JetBrains Mono for keys, branches and the diff
      fontFamily: fontName,
      codeFontFamily: fontName,
    }),
    terminal: section({
      // Null follows the user's own terminal, else the system's monospace font
      fontFamily: fontName,
      cursorStyle: z.enum(CURSOR_STYLES).catch('block'),
      cursorBlink: z.boolean().catch(true),
      macOptionAsMeta: z.enum(MAC_OPTION_AS_META).catch('left'),
    }),
    window: section({
      heightRatio: bounded(LIMITS.heightRatio.min, LIMITS.heightRatio.max, 0.5),
      panelOnFullHeight: z.boolean().catch(true),
      // Off, a window the user clicks comes in front of dck instead of staying behind it
      alwaysOnTop: z.boolean().catch(true),
      // The tabs of the last run open again on start, each in its folder and with its name
      restoreTabs: z.boolean().catch(true),
      // A reopened tab that had an agent conversation resumes it at once
      resumeAgents: z.boolean().catch(true),
    }),
    shortcuts: section({
      toggleWindow: z.string().trim().min(1).max(64).catch('F12'),
      // Null follows the window's key, with Shift; 'off' leaves the preview without one (D113)
      preview: z.string().trim().min(1).max(64).nullable().catch(null),
      // Null until the user chooses one: the window holds its keyboard's own key (D51). A key that types
      // nothing or a side mouse button (D69)
      holdTrigger: z.string().refine(isHoldTrigger).nullable().catch(null),
      keys: shortcutKeysSchema,
    }),
    projects: section({
      // Null until the user chooses a folder: no folder name is assumed, and nothing is scanned
      root: z.string().trim().min(1).max(LIMITS.projectsRoot.max).nullable().catch(null),
      depth: bounded(LIMITS.depth.min, LIMITS.depth.max, 2, true),
    }),
    connections: connectionsSchema,
    system: section({
      notifyAfterSeconds: bounded(
        LIMITS.notifyAfterSeconds.min,
        LIMITS.notifyAfterSeconds.max,
        30,
        true,
      ),
      // Each kind of notice can be turned off on its own; both are on, as before they could be
      notifyNeedsYou: z.boolean().catch(true),
      notifyFinished: z.boolean().catch(true),
      // The cockpit's own tones: the system's sound is often none on Linux (D107)
      notificationSound: z.enum(NOTIFICATION_SOUNDS).catch('dck'),
      notificationOpens: z.enum(NOTIFICATION_OPENS).catch('preview'),
      // Claude Code in a cockpit terminal loads the dck plugin, read from the app's own folder (D99)
      agentConnect: z.boolean().catch(true),
      // Off until the user opts in: the cockpit never contacts GitHub by itself (D71)
      updates: z.enum(UPDATE_MODES).catch('off'),
    }),
    review: section({
      // How the review sits beside the terminal: by the tab's shape, or always one way while it fits
      layout: z.enum(SPLIT_PREFERENCES).catch('auto'),
      // The terminal's share of the width side by side and of the height stacked, kept by the divider
      sideRatio: bounded(LIMITS.paneRatio.min, LIMITS.paneRatio.max, PANE_RATIO.initial),
      stackedRatio: bounded(LIMITS.paneRatio.min, LIMITS.paneRatio.max, PANE_RATIO.initial),
      // The branch the user compares a repository with, by the repository's folder
      bases: reviewBasesSchema,
    }),
    files: section({
      // A pause in typing, leaving the file, the terminal or the window saves (VS Code's files.autoSave)
      autoSave: z.boolean().catch(true),
      // A change on disk away from the user's edited lines joins them instead of asking (D81)
      autoMerge: z.boolean().catch(true),
      // A file path Ctrl+clicked in a terminal opens over its tab; off, in the system's app as before (D84)
      openPathsInCockpit: z.boolean().catch(true),
    }),
    extensions: section({
      // Managed by `dck ext enable` and `dck ext disable`, not by the settings screen
      disabled: extensionIds,
      // Where `dck ext install` reads npm packages; read only by the CLI, so it has no row on the screen
      registry: z
        .preprocess(
          (value) => (typeof value === 'string' ? parseServerUrl(value) : undefined),
          z.string(),
        )
        .catch(DEFAULT_REGISTRY),
    }),
  }),
)

export type Settings = z.output<typeof settingsSchema>

export type DeepPartial<T> = {
  // A list is replaced as a whole, never merged by index
  readonly [K in keyof T]?: T[K] extends readonly unknown[]
    ? T[K]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K]
}

export type SettingsPatch = DeepPartial<Settings>

// The account a connector keeps in the settings, or null while it has no address
export function storedAccount(settings: Settings, id: string): ConnectionFields | null {
  const entry = settings.connections[id]
  if (!entry?.url) return null
  return entry.email === undefined ? { url: entry.url } : { url: entry.url, email: entry.email }
}

// Colors to set over the theme, or null to remove an override; null removes the entry when the patch is
// merged, as with the review bases
export function colorCustomizationsPatch(
  layer: Partial<Record<keyof Settings['colorCustomizations'], Record<string, string | null>>>,
): SettingsPatch {
  return { colorCustomizations: layer } as unknown as SettingsPatch
}

// The base picked for a repository, or undefined to go back to the one found; null removes the entry
// when the patch is merged, which a partial patch cannot say otherwise
export function reviewBasePatch(folder: string, name: string | undefined): SettingsPatch {
  return { review: { bases: { [folder]: name ?? null } } } as unknown as SettingsPatch
}

// Custom keys to set, or null to give an action its default keys back; null removes the entry when the
// patch is merged, as with the review bases
export function shortcutKeysPatch(keys: Partial<Record<ShortcutId, string | null>>): SettingsPatch {
  return { shortcuts: { keys } } as unknown as SettingsPatch
}

// The base picked for the repository that holds `cwd`: the deepest folder that contains it
export function reviewBaseFor(settings: Settings, cwd: string): string | undefined {
  let found: { folder: string; name: string } | undefined
  for (const [folder, name] of Object.entries(settings.review.bases)) {
    const inside = cwd === folder || cwd.startsWith(`${folder}/`) || cwd.startsWith(`${folder}\\`)
    if (inside && (found === undefined || folder.length > found.folder.length))
      found = { folder, name }
  }
  return found?.name
}

// Reads anything (old, hand-edited or corrupted file) and returns valid settings
export function parseSettings(raw: unknown): Settings {
  return settingsSchema.parse(raw)
}

export const defaultSettings: Settings = parseSettings({})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function deepMerge(base: unknown, patch: unknown): unknown {
  if (!isRecord(base) || !isRecord(patch)) return patch === undefined ? base : patch
  const merged: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(patch)) merged[key] = deepMerge(base[key], value)
  return merged
}

export function mergeSettings(current: Settings, patch: SettingsPatch): Settings {
  return parseSettings(deepMerge(current, patch))
}

// Parsing builds a new list every time, so lists are compared by content
const sameValue = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((item, index) => item === b[index])
    : a === b

// What changed between two settings, each as its list of keys: a folder used as a key may hold a dot
export function changedPaths(before: Settings, after: Settings): readonly (readonly string[])[] {
  const paths: string[][] = []
  const walk = (a: unknown, b: unknown, path: string[]) => {
    if (isRecord(a) && isRecord(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        walk(a[key], b[key], [...path, key])
      }
    } else if (!sameValue(a, b)) paths.push(path)
  }
  walk(before, after, [])
  return paths
}

// Keys (dotted) that changed between two settings, to react only to what matters
export function changedKeys(before: Settings, after: Settings): readonly string[] {
  return changedPaths(before, after).map((path) => path.join('.'))
}

export interface SettingsView {
  // With environment variables already applied on top: this is what the app uses
  readonly settings: Settings
  // Keys (dotted) pinned by an environment variable
  readonly locked: readonly string[]
  // There was no file: first run, when it is worth importing the old preferences
  readonly fresh: boolean
  // Whether the file could be read and which of its values were not used as written
  readonly file: SettingsFileState
  // Where settings.json is: the window never auto saves it, so a half-typed JSON is never applied
  readonly path: string
}

export interface SettingsUpdate extends SettingsView {
  // Keys whose change was refused, for example a shortcut another program already uses
  readonly rejected: readonly string[]
}
