import {
  type Logger,
  parseThemeFile,
  type SettingsText,
  type StateFiles,
  type TextPosition,
  type ThemeFile,
  type ThemeIssue,
} from '@dck/core'

export interface ThemeReaderOptions {
  readonly text: SettingsText
  readonly files: StateFiles
  readonly logger: Logger
}

export interface ThemeRead {
  // Undefined while the file never read as JSON with comments
  readonly theme?: ThemeFile
  readonly issues: readonly ThemeIssue[]
  // Where the text stops being valid; the theme is then the last good one read, if any
  readonly invalid?: TextPosition
}

// A theme is a few kilobytes; past this the file is something else
export const THEME_MAX_BYTES = 256 * 1024

// Reads theme files one by one, keeping each one's last good version while a save leaves it broken. Logs
// name the file and the reason, never its content
export function createThemeReader(options: ThemeReaderOptions) {
  const { text, files, logger } = options
  const lastGood = new Map<string, ThemeFile>()

  return {
    // `label` names the file in the logs. With no `fallbackName` the file was declared, by an extension: it
    // must exist, name itself and give its type
    async read(path: string, label: string, fallbackName?: string): Promise<ThemeRead | undefined> {
      const size = await files.size(path)
      if (size.ok && size.value !== undefined && size.value > THEME_MAX_BYTES) {
        logger.warn('theme file too large, left out', { file: label })
        return undefined
      }
      const content = size.ok ? await files.read(path) : size
      if (!content.ok) {
        logger.warn('theme file unreadable', { file: label, error: content.error.message })
        return undefined
      }
      if (content.value === undefined) {
        // A listed file removed before the read is no news; a declared one is missing
        if (fallbackName === undefined) logger.warn('theme file missing, left out', { file: label })
        return undefined
      }
      const read = text.read(content.value)
      if (read.kind === 'invalid') {
        const kept = lastGood.get(path)
        return kept
          ? { theme: kept, issues: [], invalid: read.at }
          : { issues: [], invalid: read.at }
      }
      const { theme, issues } = parseThemeFile(read.value, fallbackName ?? '')
      const unnamed = theme.name === '' || issues.some((issue) => issue.key === 'type')
      if (fallbackName === undefined && unnamed) {
        logger.warn('theme file without a valid name and type, left out', { file: label })
        return undefined
      }
      lastGood.set(path, theme)
      return { theme, issues }
    },
    // Forgets the files no longer listed
    keep(paths: ReadonlySet<string>) {
      for (const path of lastGood.keys()) if (!paths.has(path)) lastGood.delete(path)
    },
  }
}

export type ThemeReader = ReturnType<typeof createThemeReader>
