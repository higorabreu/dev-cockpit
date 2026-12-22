import { describe, expect, it } from 'vitest'
import { createTranslator } from '../i18n/translator.ts'
import { connectorText, parseExtensionL10n, resolveExtensionTexts } from './texts.ts'

describe('resolveExtensionTexts', () => {
  it('should replace every %key% with its texts when the files have them', () => {
    const declaration = [{ title: '%tasks%', views: [{ empty: '%tasks.empty%' }], kind: 'issue' }]
    const l10n = {
      en: { tasks: 'Tasks', 'tasks.empty': 'No tasks' },
      'pt-BR': { tasks: 'Tarefas' },
    }

    const result = resolveExtensionTexts(declaration, l10n)

    expect(result).toEqual({
      kind: 'resolved',
      value: [
        {
          title: { en: 'Tasks', 'pt-BR': 'Tarefas' },
          views: [{ empty: { en: 'No tasks' } }],
          kind: 'issue',
        },
      ],
    })
  })

  it('should keep a string as it is when it is not a %key%', () => {
    const result = resolveExtensionTexts({ title: 'views.review', name: '50% off' }, undefined)

    expect(result).toEqual({
      kind: 'resolved',
      value: { title: 'views.review', name: '50% off' },
    })
  })

  it('should fail naming the key when the English file does not have it', () => {
    const result = resolveExtensionTexts({ title: '%tasks%' }, { en: {}, 'pt-BR': { tasks: 'T' } })

    expect(result).toEqual({ kind: 'refused', reason: '%tasks% is not in l10n/en.json' })
  })

  it('should fail when a file is not a map of texts', () => {
    const result = resolveExtensionTexts(
      { title: '%tasks%' },
      { en: { tasks: 'Tasks' }, 'pt-BR': '{' },
    )

    expect(result).toEqual({
      kind: 'refused',
      reason: 'l10n/pt-BR.json must map each key to a text',
    })
  })
})

describe('parseExtensionL10n', () => {
  it('should read the files that exist and keep the text of one that is not JSON', () => {
    const files: Record<string, string> = {
      'l10n/en.json': '\uFEFF{"tasks":"Tasks"}',
      'l10n/pt-BR.json': '{"tasks":',
    }

    const l10n = parseExtensionL10n((path) => files[path])

    expect(l10n).toEqual({ en: { tasks: 'Tasks' }, 'pt-BR': '{"tasks":' })
  })

  it('should be empty when the extension has no text files', () => {
    expect(parseExtensionL10n(() => undefined)).toEqual({})
  })
})

describe('connectorText', () => {
  it('should translate a key of the catalogs when the text is one', () => {
    const text = connectorText(createTranslator('en'), 'views.review')

    expect(text).toBe(createTranslator('en').t('views.review'))
  })

  it('should use the text of the language when the extension has it', () => {
    const text = connectorText(createTranslator('pt-BR'), { en: 'Tasks', 'pt-BR': 'Tarefas' })

    expect(text).toBe('Tarefas')
  })

  it('should fall back to English and fill the parameters when the language is missing', () => {
    const text = connectorText(createTranslator('pt-BR'), { en: 'Open {key}' }, { key: 'ACME-7' })

    expect(text).toBe('Open ACME-7')
  })
})
