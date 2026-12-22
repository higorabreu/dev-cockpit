import { z } from 'zod'
import type { MessageKey } from '../i18n/pt-BR.ts'
import { interpolate, type Locale, type Params, type Translator } from '../i18n/translator.ts'

export const EXTENSION_TEXT_MAX = 300

// Third-party text reaches the interface and the terminal: a control character could forge a line
const hasControl = (text: string) => [...text].some((char) => char < ' ' || char === '\u007f')

const line = z
  .string()
  .min(1)
  .max(EXTENSION_TEXT_MAX)
  .refine((text) => !hasControl(text), 'must not hold control characters')

// An installed extension's own text, in the languages it ships; English is always one of them
export const extensionTextSchema = z.strictObject({ en: line, 'pt-BR': line.optional() })
export type ExtensionText = z.output<typeof extensionTextSchema>

// What a connector shows: a key of the app's catalogs, or the text of the extension that declared it
export type ConnectorText = MessageKey | ExtensionText

// The extension's `l10n/<locale>.json` files as read from its folder, unchecked
export type ExtensionL10n = Readonly<Partial<Record<Locale, unknown>>>

// Where an extension keeps its texts, relative to its folder
export const EXTENSION_L10N_FILES: Readonly<Record<Locale, string>> = {
  en: 'l10n/en.json',
  'pt-BR': 'l10n/pt-BR.json',
}

// The texts of every file that exists; text that is not JSON stays in, to be refused with its file's name
export function parseExtensionL10n(read: (path: string) => string | undefined): ExtensionL10n {
  const l10n: Partial<Record<Locale, unknown>> = {}
  for (const [locale, path] of Object.entries(EXTENSION_L10N_FILES) as [Locale, string][]) {
    const text = read(path)
    if (text === undefined) continue
    try {
      // Editors on Windows save a byte order mark that JSON.parse refuses
      l10n[locale] = JSON.parse(text.replace(/^\uFEFF/, ''))
    } catch {
      l10n[locale] = text
    }
  }
  return l10n
}

const PLACEHOLDER = /^%([A-Za-z0-9._-]{1,100})%$/
const l10nFile = z.record(z.string(), z.string())

// What the loader gets back: the declaration with its texts, or why its texts are refused
export type ResolvedTexts =
  | { readonly kind: 'resolved'; readonly value: unknown }
  | { readonly kind: 'refused'; readonly reason: string }

type Catalog = Readonly<Record<string, string>>

// The file's texts, undefined when the extension has no such file, or why the file is refused
function catalogOf(l10n: ExtensionL10n | undefined, locale: Locale): Catalog | string | undefined {
  const raw = l10n?.[locale]
  if (raw === undefined) return undefined
  const parsed = l10nFile.safeParse(raw)
  return parsed.success
    ? parsed.data
    : `${EXTENSION_L10N_FILES[locale]} must map each key to a text`
}

// Replaces every `%key%` string of a declaration with the extension's text for that key, VS Code's
// package.nls.json pattern: English is required, another language falls back to it
export function resolveExtensionTexts(
  declaration: unknown,
  l10n: ExtensionL10n | undefined,
): ResolvedTexts {
  const english = catalogOf(l10n, 'en')
  if (typeof english === 'string') return { kind: 'refused', reason: english }
  const portuguese = catalogOf(l10n, 'pt-BR')
  if (typeof portuguese === 'string') return { kind: 'refused', reason: portuguese }
  let missing: string | undefined
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') {
      const key = PLACEHOLDER.exec(value)?.[1]
      if (key === undefined) return value
      const en = english?.[key]
      if (en === undefined) {
        missing ??=
          english === undefined ? 'l10n/en.json is missing' : `%${key}% is not in l10n/en.json`
        return value
      }
      const pt = portuguese?.[key]
      return pt === undefined ? { en } : { en, 'pt-BR': pt }
    }
    if (Array.isArray(value)) return value.map(walk)
    if (typeof value === 'object' && value !== null) {
      return Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, walk(inner)]))
    }
    return value
  }
  const value = walk(declaration)
  return missing === undefined ? { kind: 'resolved', value } : { kind: 'refused', reason: missing }
}

// The text in the interface's language, with its `{name}` parameters filled
export function connectorText(
  translator: Pick<Translator, 'locale' | 't'>,
  text: ConnectorText,
  params?: Params,
): string {
  if (typeof text === 'string') return translator.t(text, params)
  return interpolate(text[translator.locale] ?? text.en, params)
}
