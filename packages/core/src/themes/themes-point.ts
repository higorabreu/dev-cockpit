import { z } from 'zod'
import { defineContributionPoint } from '../extensions/contribution-points.ts'

export const EXTENSION_THEMES_MAX = 20
export const THEME_PATH_MAX = 200

// Each folder or file name starts with a letter or a digit, so `..`, `.` and hidden names cannot appear
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

// Relative to the extension's folder, `/` between folders, and only lexically confined: the installer
// refuses links
export const isThemePath = (path: string): boolean =>
  path.endsWith('.json') && path.split('/').every((segment) => SEGMENT.test(segment))

const themeEntrySchema = z.strictObject({
  path: z
    .string()
    .min(1)
    .max(THEME_PATH_MAX)
    .refine(isThemePath, 'must be a .json file inside the extension, with / between folders'),
})

export type ThemeContribution = z.infer<typeof themeEntrySchema>

// Theme files of D93's format inside the extension; a cloned repository may not restyle the cockpit, and
// the global folder's themes are the user's own (D110)
export const themesPoint = defineContributionPoint(
  'themes',
  z
    .array(themeEntrySchema)
    .min(1)
    .max(EXTENSION_THEMES_MAX)
    .refine(
      (entries) => new Set(entries.map((entry) => entry.path)).size === entries.length,
      'the same path is declared twice',
    ),
  { sources: ['installed'] },
)
