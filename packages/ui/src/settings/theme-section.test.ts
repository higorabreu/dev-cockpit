// @vitest-environment happy-dom
import {
  createTranslator,
  defaultSettings,
  type ExtensionTheme,
  type Locale,
  mergeSettings,
  type Settings,
  type SettingsFileLocation,
  type SettingsPatch,
  type ThemeFile,
  type UserThemes,
} from '@dck/core'
import { describe, expect, it } from 'vitest'
import { h } from '../panel/dom.ts'
import { fixedThemes, type ThemesClient } from '../themes/themes-client.ts'
import type { SettingsClient } from './settings-client.ts'
import { clearOverridesPatch, createThemeSection, overrideCount } from './theme-section.ts'

const FOLDER = '/home/ana/.config/dck/themes'

const EXTENSION = '/home/ana/.config/dck/extensions/acme.themes'

const dusk: ThemeFile = { name: 'Dusk', type: 'dark', colors: {}, terminal: {}, syntax: {} }

const acme = (file: string, theme: ThemeFile = dusk): ExtensionTheme => ({
  file,
  path: `${EXTENSION}/${file}`,
  extension: { id: 'acme.themes', name: 'Acme Themes' },
  theme,
  issues: [],
})

const glare: ThemeFile = {
  name: 'Glare',
  type: 'dark',
  colors: { bg: '#777777' },
  terminal: {},
  syntax: {},
}

function setup(
  initial: Settings = defaultSettings,
  user: UserThemes = { folder: FOLDER, themes: [] },
  issues: readonly string[] = [],
  extensions: readonly ExtensionTheme[] = [],
  locale: Locale = 'en',
) {
  let current = initial
  const patches: SettingsPatch[] = []
  const created: ThemeFile[] = []
  const opened: { location: SettingsFileLocation | undefined; name: string }[] = []
  let settingsFileOpens = 0
  const fixed = fixedThemes(user, extensions)
  const themes: ThemesClient = {
    ...fixed,
    async create(theme) {
      created.push(theme)
      return { path: `${FOLDER}/glare-copy.json`, folder: FOLDER }
    },
  }
  const settings = {
    current: () => current,
    locked: () => [],
    async update(patch: SettingsPatch) {
      patches.push(patch)
      current = mergeSettings(current, patch)
      return { settings: current, locked: [], fresh: false, rejected: [] }
    },
  } as unknown as SettingsClient
  const section = createThemeSection({
    settings,
    themes,
    i18n: createTranslator(locale),
    row: (key, label, control, _hint, more) =>
      h('div', { 'data-setting': key }, h('span', {}, label), control, more),
    labelId: (key) => `label-${key}`,
    disabled: () => false,
    commit: (patch) => settings.update(patch),
    render: () => undefined,
    openThemeFile: async (location, name) => {
      opened.push({ location, name })
      return true
    },
    openSettingsFile: () => {
      settingsFileOpens += 1
    },
    hasIssue: (key) => issues.includes(key),
  })
  const draw = () => {
    document.body.replaceChildren(...section.pickers(), section.overrides())
    return document.body
  }
  const labels = () =>
    [...document.body.querySelectorAll('[data-setting^="colorTheme."]')].map((row) => [
      row.getAttribute('data-setting'),
      row.querySelector('span')?.textContent,
    ])
  return { draw, labels, patches, created, opened, settingsFileOpens: () => settingsFileOpens }
}

describe('createThemeSection', () => {
  it('should list the built-in themes of each type in its picker when the screen is drawn', () => {
    // Arrange
    const { draw } = setup(mergeSettings(defaultSettings, { theme: 'light' }))

    // Act
    const body = draw()
    body.querySelector<HTMLElement>('[data-setting="colorTheme.light"] .select')?.click()

    // Assert
    const options = [...body.querySelectorAll('[data-setting="colorTheme.light"] [role="option"]')]
    expect(options.map((option) => option.textContent)).toContain('GitHub')
    expect(options.map((option) => option.textContent)).not.toContain('Dracula')
  })

  it('should count the pairs below AA in one quiet line with the pairs in its tooltip when a user theme is too dim', () => {
    // Arrange
    const user = {
      folder: FOLDER,
      themes: [{ file: 'glare.json', path: `${FOLDER}/glare.json`, theme: glare, issues: [] }],
    }
    const settings = mergeSettings(defaultSettings, { colorTheme: { dark: 'Glare' } })
    const { draw } = setup(settings, user)

    // Act
    const body = draw()

    // Assert
    const line = body.querySelector<HTMLElement>(
      '[data-setting="colorTheme.dark"] .stheme-contrast',
    )
    expect(line?.textContent).toMatch(/^Low contrast in \d+ color pairs$/)
    expect(line?.getAttribute('tabindex')).toBe('0')
    expect(line?.dataset.tip?.split('\n')[0]).toMatch(/^.+ on .+: \d(\.\d)? of (4\.5|3)$/)
    expect(line?.hasAttribute('title')).toBe(false)
    expect(body.querySelector('[data-setting="colorTheme.dark"] .snote')).toBeNull()
    expect(
      body.querySelector('[data-setting="colorTheme.dark"] [data-current="true"]')?.textContent,
    ).toBe('Glare')
  })

  it('should say a theme file has bad values when the theme in use has some', () => {
    // Arrange
    const user = {
      folder: FOLDER,
      themes: [
        {
          file: 'glare.json',
          path: `${FOLDER}/glare.json`,
          theme: { ...glare, colors: {} },
          issues: [{ key: 'colors.bg', kind: 'ignored' as const, found: '"grey"' }],
        },
      ],
    }
    const { draw } = setup(mergeSettings(defaultSettings, { colorTheme: { dark: 'Glare' } }), user)

    // Act
    const body = draw()

    // Assert
    expect(body.textContent).toContain('In glare.json: colors.bg is not valid')
  })

  it('should say dck is used when a mode names no theme', () => {
    // Arrange
    const { draw } = setup(
      mergeSettings(defaultSettings, { theme: 'light', colorTheme: { light: 'Gone' } }),
    )

    // Act
    const body = draw()

    // Assert
    expect(body.textContent).toContain('No theme is named Gone; dck is used')
  })

  it('should show the successor in the picker and say so when a mode names a merged theme', () => {
    // Arrange
    const { draw } = setup(mergeSettings(defaultSettings, { colorTheme: { dark: 'Sálvia' } }))

    // Act
    const body = draw()

    // Assert
    expect(body.querySelector('.snote-quiet')?.textContent).toBe('Sálvia is now part of Grafite')
    expect(body.textContent).not.toContain('No theme is named')
    expect(
      body.querySelector('[data-setting="colorTheme.dark"] [data-current="true"]')?.textContent,
    ).toBe('Grafite')
  })

  it("should write a copy of the mode's theme, use it and open it in a tab when asked for a new theme", async () => {
    // Arrange
    const { draw, created, patches, opened } = setup(
      mergeSettings(defaultSettings, { colorTheme: { dark: 'Dracula' } }),
    )

    // Act
    draw().querySelector<HTMLElement>('[data-focus="set-theme-new-dark"]')?.click()
    await new Promise((resolve) => setTimeout(resolve, 0))

    // Assert
    expect(created.map((theme) => theme.name)).toEqual(['Dracula copy'])
    expect(patches).toEqual([{ colorTheme: { dark: 'Dracula copy' } }])
    expect(opened).toEqual([
      { location: { path: `${FOLDER}/glare-copy.json`, folder: FOLDER }, name: 'Theme' },
    ])
  })

  it('should offer to open the theme file when the theme in use is a user theme', () => {
    // Arrange
    const user = {
      folder: FOLDER,
      themes: [{ file: 'glare.json', path: `${FOLDER}/glare.json`, theme: glare, issues: [] }],
    }
    const { draw, opened } = setup(
      mergeSettings(defaultSettings, { colorTheme: { dark: 'Glare' } }),
      user,
    )

    // Act
    const edit = draw().querySelector<HTMLElement>('[data-focus="set-theme-open-dark"]')
    edit?.click()

    // Assert
    expect(edit?.textContent).toBe('Edit')
    expect(edit?.dataset.tip).toBe('Open the theme file')
    expect(opened).toEqual([
      { location: { path: `${FOLDER}/glare.json`, folder: FOLDER }, name: 'Theme' },
    ])
  })
})

describe('theme origins', () => {
  const darkOptions = (body: HTMLElement) => {
    body.querySelector<HTMLElement>('[data-setting="colorTheme.dark"] .select')?.click()
    return [
      ...body.querySelectorAll<HTMLElement>('[data-setting="colorTheme.dark"] [role="option"]'),
    ]
  }

  it('should draw the built-in options with no detail and no tooltip when there is no user or extension theme', () => {
    // Arrange
    const { draw } = setup()

    // Act
    const options = darkOptions(draw())

    // Assert
    expect(options.length).toBeGreaterThan(1)
    expect(options.every((option) => !option.hasAttribute('data-tip'))).toBe(true)
    expect(options.every((option) => option.querySelector('.select-detail') === null)).toBe(true)
    expect(document.querySelector('#set-colorTheme-dark')?.hasAttribute('data-tip')).toBe(false)
  })

  it.each([
    ['en', 'Your theme, in themes/glare.json', 'From the extension Acme Themes (acme.themes)'],
    ['pt-BR', 'Seu tema, em themes/glare.json', 'Da extensão Acme Themes (acme.themes)'],
  ] as const)(
    'should name where each theme comes from in its detail and tooltip when the language is %s',
    (locale, userTip, extensionTip) => {
      // Arrange
      const user = {
        folder: FOLDER,
        themes: [{ file: 'glare.json', path: `${FOLDER}/glare.json`, theme: glare, issues: [] }],
      }
      const { draw } = setup(defaultSettings, user, [], [acme('themes/dusk.json')], locale)

      // Act
      const options = darkOptions(draw())

      // Assert
      const described = options
        .slice(-2)
        .map((option) => [
          option.querySelector('.select-label')?.textContent,
          option.querySelector('.select-detail')?.textContent,
          option.dataset.tip,
        ])
      expect(described).toEqual([
        ['Glare', 'glare.json', userTip],
        ['Dusk', 'Acme Themes', extensionTip],
      ])
      expect(options[0]?.hasAttribute('data-tip')).toBe(false)
    },
  )

  it("should offer Copy and not Edit and show the origin on the closed picker when an extension's theme is in use", () => {
    // Arrange
    const { draw } = setup(
      mergeSettings(defaultSettings, { colorTheme: { dark: 'Dusk' } }),
      undefined,
      [],
      [acme('themes/dusk.json')],
    )

    // Act
    const body = draw()

    // Assert
    expect(body.querySelector('[data-focus="set-theme-new-dark"]')).not.toBeNull()
    expect(body.querySelector('[data-focus="set-theme-open-dark"]')).toBeNull()
    expect(body.querySelector<HTMLElement>('#set-colorTheme-dark')?.dataset.tip).toBe(
      'From the extension Acme Themes (acme.themes)',
    )
  })

  it("should write the copy of an extension's theme into the user's folder when asked for a new theme", async () => {
    // Arrange
    const { draw, created, patches, opened } = setup(
      mergeSettings(defaultSettings, { colorTheme: { dark: 'Dusk' } }),
      undefined,
      [],
      [acme('themes/dusk.json')],
    )

    // Act
    draw().querySelector<HTMLElement>('[data-focus="set-theme-new-dark"]')?.click()
    await new Promise((resolve) => setTimeout(resolve, 0))

    // Assert
    expect(created.map((theme) => theme.name)).toEqual(['Dusk copy'])
    expect(patches).toEqual([{ colorTheme: { dark: 'Dusk copy' } }])
    expect(opened.map(({ location }) => location?.folder)).toEqual([FOLDER])
  })

  it.each([
    [
      'en',
      'themes/glare.json from Acme Themes is left out: a theme of its type already has the name Glare',
    ],
    [
      'pt-BR',
      'themes/glare.json, da extensão Acme Themes, ficou de fora: um tema do mesmo tipo já se chama Glare',
    ],
  ] as const)(
    "should say an extension's theme is left out when its name and type are taken and the language is %s",
    (locale, note) => {
      // Arrange
      const user = {
        folder: FOLDER,
        themes: [{ file: 'glare.json', path: `${FOLDER}/glare.json`, theme: glare, issues: [] }],
      }
      const { draw } = setup(defaultSettings, user, [], [acme('themes/glare.json', glare)], locale)

      // Act
      const body = draw()

      // Assert
      const notes = [...body.querySelectorAll('[data-setting="colorTheme.dark"] .snote')]
      expect(notes.map((line) => line.textContent)).toEqual([note])
    },
  )

  it("should name an extension's file with its extension when the theme in use has bad values", () => {
    // Arrange
    const theirs = {
      ...acme('themes/dusk.json'),
      issues: [{ key: 'colors.panel', kind: 'unknown' as const }],
    }
    const { draw } = setup(
      mergeSettings(defaultSettings, { colorTheme: { dark: 'Dusk' } }),
      undefined,
      [],
      [theirs],
    )

    // Act
    const body = draw()

    // Assert
    expect(body.querySelector('[data-setting="colorTheme.dark"] .snote')?.textContent).toBe(
      'In acme.themes/themes/dusk.json: colors.panel is not a theme color',
    )
  })
})

describe('theme pickers by mode', () => {
  it('should show only the dark picker named Theme when the mode is Dark', () => {
    // Arrange
    const { draw, labels } = setup(mergeSettings(defaultSettings, { theme: 'dark' }))

    // Act
    draw()

    // Assert
    expect(labels()).toEqual([['colorTheme.dark', 'Theme']])
  })

  it('should show only the light picker named Theme when the mode is Light', () => {
    // Arrange
    const { draw, labels } = setup(mergeSettings(defaultSettings, { theme: 'light' }))

    // Act
    draw()

    // Assert
    expect(labels()).toEqual([['colorTheme.light', 'Theme']])
  })

  it('should show both pickers named by mode when the mode is System', () => {
    // Arrange
    const { draw, labels } = setup(mergeSettings(defaultSettings, { theme: 'system' }))

    // Act
    draw()

    // Assert
    expect(labels()).toEqual([
      ['colorTheme.dark', 'Dark theme'],
      ['colorTheme.light', 'Light theme'],
    ])
  })

  it('should also show the other mode picker when settings.json holds it wrongly', () => {
    // Arrange
    const { draw, labels } = setup(mergeSettings(defaultSettings, { theme: 'dark' }), undefined, [
      'colorTheme.light',
    ])

    // Act
    draw()

    // Assert
    expect(labels()).toEqual([
      ['colorTheme.dark', 'Dark theme'],
      ['colorTheme.light', 'Light theme'],
    ])
  })

  it('should put a short Copy button beside the picker with its full meaning in the tooltip when drawn', () => {
    // Arrange
    const { draw } = setup()

    // Act
    const body = draw()

    // Assert
    const copy = body.querySelector<HTMLElement>('[data-focus="set-theme-new-dark"]')
    expect(copy?.textContent).toBe('Copy')
    expect(copy?.dataset.tip).toBe('New theme from this one')
    expect(copy?.classList.contains('srecord')).toBe(true)
    expect(copy?.closest('.stheme-control')?.querySelector('[role="combobox"]')).not.toBeNull()
    expect(copy?.hasAttribute('title')).toBe(false)
    expect(body.querySelector('[data-focus="set-theme-open-dark"]')).toBeNull()
  })
})

describe('color overrides', () => {
  it('should open settings.json in its own tab when Edit is pressed beside the overrides', () => {
    // Arrange
    const { draw, settingsFileOpens } = setup()

    // Act
    const edit = draw().querySelector<HTMLElement>('[data-focus="set-overrides-edit"]')
    edit?.click()

    // Assert
    expect(edit?.textContent).toBe('Edit')
    expect(edit?.dataset.tip).toBe('Open the settings file')
    expect(settingsFileOpens()).toBe(1)
  })

  it('should count every override and clear each one when reset', () => {
    // Arrange
    const layer = { colors: { bg: '#000000' }, terminal: { red: '#ff0000' }, syntax: {} }

    // Act
    const count = overrideCount(layer)
    const cleared = mergeSettings(
      mergeSettings(defaultSettings, { colorCustomizations: layer }),
      clearOverridesPatch(layer),
    )

    // Assert
    expect(count).toBe(2)
    expect(cleared.colorCustomizations).toEqual({ colors: {}, terminal: {}, syntax: {} })
  })
})
