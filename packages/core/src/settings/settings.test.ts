import { describe, expect, it } from 'vitest'
import { EXTENSION_ID_MAX, parseManifest } from '../extensions/manifest.ts'
import { acceleratorFromEvent } from './accelerator.ts'
import {
  changedKeys,
  changedPaths,
  colorCustomizationsPatch,
  defaultSettings,
  LIMITS,
  mergeSettings,
  parseSettings,
  reviewBaseFor,
  reviewBasePatch,
  shortcutKeysPatch,
  storedAccount,
} from './settings.ts'

describe('parseSettings', () => {
  it('should return the defaults when there is nothing to read', () => {
    expect(parseSettings(undefined)).toEqual(defaultSettings)
    expect(parseSettings(null)).toEqual(defaultSettings)
    expect(parseSettings('oops')).toEqual(defaultSettings)
    expect(parseSettings([])).toEqual(defaultSettings)
  })

  it('should use the documented defaults when the file is empty', () => {
    expect(defaultSettings).toEqual({
      language: 'auto',
      theme: 'dark',
      colorTheme: { dark: 'dck', light: 'dck' },
      colorCustomizations: { colors: {}, terminal: {}, syntax: {} },
      opacity: 1,
      fontSize: 16,
      appearance: { fontFamily: null, codeFontFamily: null },
      terminal: {
        fontFamily: null,
        cursorStyle: 'block',
        cursorBlink: true,
        macOptionAsMeta: 'left',
      },
      window: {
        heightRatio: 0.5,
        panelOnFullHeight: true,
        alwaysOnTop: true,
        restoreTabs: true,
        resumeAgents: true,
      },
      shortcuts: { toggleWindow: 'F12', preview: null, holdTrigger: null, keys: {} },
      projects: { root: null, depth: 2 },
      connections: {},
      system: {
        notifyAfterSeconds: 30,
        notifyNeedsYou: true,
        notifyFinished: true,
        notificationSound: 'dck',
        notificationOpens: 'preview',
        agentConnect: true,
        updates: 'off',
      },
      review: { layout: 'auto', sideRatio: 0.5, stackedRatio: 0.5, bases: {} },
      files: { autoSave: true, autoMerge: true, openPathsInCockpit: true },
      extensions: { disabled: [], registry: 'https://registry.npmjs.org' },
    })
  })

  it('should keep a font name and send an unsafe one back to the default', () => {
    // Act
    const settings = parseSettings({
      terminal: { fontFamily: 'MesloLGS NF', cursorStyle: 'bar' },
      appearance: { fontFamily: "Inter'; } body {", codeFontFamily: 'Fira Code' },
    })

    // Assert
    expect(settings.terminal).toEqual({
      fontFamily: 'MesloLGS NF',
      cursorStyle: 'bar',
      cursorBlink: true,
      macOptionAsMeta: 'left',
    })
    expect(settings.appearance).toEqual({ fontFamily: null, codeFontFamily: 'Fira Code' })
  })

  it('should send an unknown Option mode back to the left Option when the file holds one', () => {
    expect(parseSettings({ terminal: { macOptionAsMeta: 'right' } }).terminal.macOptionAsMeta).toBe(
      'left',
    )
    expect(parseSettings({ terminal: { macOptionAsMeta: 'none' } }).terminal.macOptionAsMeta).toBe(
      'none',
    )
  })

  it('should send an unknown cursor style back to the block', () => {
    expect(parseSettings({ terminal: { cursorStyle: 'beam' } }).terminal.cursorStyle).toBe('block')
  })

  it('should keep the valid fields and reset only the invalid one when a field has the wrong type', () => {
    const settings = parseSettings({ language: 'en', theme: 42, opacity: 'x', fontSize: 20 })

    expect(settings).toMatchObject({ language: 'en', theme: 'dark', opacity: 1, fontSize: 20 })
  })

  it('should cut numbers at the limits when they are out of range', () => {
    const settings = parseSettings({ opacity: 5, fontSize: 2, window: { heightRatio: -1 } })

    expect(settings.opacity).toBe(1)
    expect(settings.fontSize).toBe(10)
    expect(settings.window.heightRatio).toBe(0.3)
  })

  it('should keep the window in front unless the file turns it off when it reads the window', () => {
    // Arrange
    const raw = [{ window: { alwaysOnTop: false } }, { window: { alwaysOnTop: 'no' } }, {}]

    // Act
    const values = raw.map((value) => parseSettings(value).window.alwaysOnTop)

    // Assert
    expect(values).toEqual([false, true, true])
  })

  it('should round whole number fields when they have decimals', () => {
    expect(parseSettings({ fontSize: 15.6 }).fontSize).toBe(16)
  })

  it('should fall back to the defaults when a section is not an object', () => {
    const settings = parseSettings({ window: 'big', shortcuts: [] })

    expect(settings.window).toEqual(defaultSettings.window)
    expect(settings.shortcuts).toEqual(defaultSettings.shortcuts)
  })

  it('should leave the projects root unset instead of assuming a folder when the file names none', () => {
    expect(parseSettings({ projects: { depth: 3 } }).projects.root).toBeNull()
    expect(
      parseSettings({ projects: { root: `/${'a'.repeat(LIMITS.projectsRoot.max)}` } }).projects
        .root,
    ).toBeNull()
  })

  it('should keep a chosen projects root and drop an empty one when reading', () => {
    expect(parseSettings({ projects: { root: '/work' } }).projects.root).toBe('/work')
    expect(parseSettings({ projects: { root: '   ' } }).projects.root).toBeNull()
  })

  it('should keep agents connecting on their own unless it was turned off when reading', () => {
    expect(parseSettings({ system: { agentConnect: false } }).system.agentConnect).toBe(false)
    expect(parseSettings({ system: { agentConnect: 'no' } }).system.agentConnect).toBe(true)
  })

  it('should drop the old connect hint switch when reading a file that still has it', () => {
    expect(parseSettings({ system: { agentConnectHint: false } }).system).not.toHaveProperty(
      'agentConnectHint',
    )
  })

  it('should keep saving and merging files on unless a boolean turned them off when reading', () => {
    // Act
    const off = parseSettings({
      files: { autoSave: false, autoMerge: false, openPathsInCockpit: false },
    }).files
    const invalid = parseSettings({
      files: { autoSave: 'no', autoMerge: 0, openPathsInCockpit: 'yes' },
    }).files

    // Assert
    expect(off).toEqual({ autoSave: false, autoMerge: false, openPathsInCockpit: false })
    expect(invalid).toEqual({ autoSave: true, autoMerge: true, openPathsInCockpit: true })
  })

  it('should keep updates off unless a known mode was chosen when reading', () => {
    expect(defaultSettings.system.updates).toBe('off')
    expect(parseSettings({ system: { updates: 'install' } }).system.updates).toBe('install')
    expect(parseSettings({ system: { updates: 'always' } }).system.updates).toBe('off')
  })

  it('should keep a known review layout and go back to auto when it is unknown', () => {
    expect(parseSettings({ review: { layout: 'stacked' } }).review.layout).toBe('stacked')
    expect(parseSettings({ review: { layout: 'diagonal' } }).review.layout).toBe('auto')
  })

  it('should clamp the kept divider shares when they pass the limits', () => {
    const settings = parseSettings({ review: { sideRatio: 0.05, stackedRatio: 3 } })

    expect(settings.review.sideRatio).toBe(LIMITS.paneRatio.min)
    expect(settings.review.stackedRatio).toBe(LIMITS.paneRatio.max)
  })

  it('should ignore unknown fields when reading', () => {
    expect(parseSettings({ surprise: true })).toEqual(defaultSettings)
  })

  it('should keep a hold trigger that types nothing or a side mouse button when reading', () => {
    const trigger = (value: unknown) =>
      parseSettings({ shortcuts: { holdTrigger: value } }).shortcuts.holdTrigger

    expect(trigger('AltRight')).toBe('AltRight')
    expect(trigger('MetaRight')).toBe('MetaRight')
    expect(trigger('F13')).toBe('F13')
    expect(trigger('Mouse1')).toBe('Mouse1')
  })

  it('should leave the hold trigger open when the file holds a typing key or a main button', () => {
    const trigger = (value: unknown) =>
      parseSettings({ shortcuts: { holdTrigger: value } }).shortcuts.holdTrigger

    expect(trigger('KeyQ')).toBeNull()
    expect(trigger('Mouse0')).toBeNull()
    expect(trigger(3)).toBeNull()
  })
})

describe('parseSettings, shortcuts.keys', () => {
  it('should keep the custom keys as written when each names an action and a chord', () => {
    // Act
    const settings = parseSettings({ shortcuts: { keys: { newTab: 'ctrl+t', fullHeight: 'F10' } } })

    // Assert
    expect(settings.shortcuts.keys).toEqual({ newTab: 'ctrl+t', fullHeight: 'F10' })
  })

  it('should drop an entry and keep the others when it names no action or holds no chord', () => {
    // Act
    const settings = parseSettings({
      shortcuts: { keys: { newTab: 'Ctrl+T', openAll: 'Ctrl+O', closeTab: 'W', theme: 5 } },
    })

    // Assert
    expect(settings.shortcuts.keys).toEqual({ newTab: 'Ctrl+T' })
  })

  it('should give an action its default keys back when the patch sets it to null', () => {
    // Arrange
    const custom = mergeSettings(
      defaultSettings,
      shortcutKeysPatch({ newTab: 'Ctrl+T', theme: 'F8' }),
    )

    // Act
    const back = mergeSettings(custom, shortcutKeysPatch({ newTab: null }))

    // Assert
    expect(back.shortcuts.keys).toEqual({ theme: 'F8' })
  })
})

describe('parseSettings, extensions.registry', () => {
  it('should use the public npm registry when the file sets none', () => {
    expect(parseSettings({}).extensions.registry).toBe('https://registry.npmjs.org')
  })

  it('should keep a company registry with its path when the address is secure', () => {
    const settings = parseSettings({
      extensions: { registry: 'https://npm.example.com/api/npm/remote/' },
    })

    expect(settings.extensions.registry).toBe('https://npm.example.com/api/npm/remote')
  })

  it('should accept plain http when the registry runs on the local machine', () => {
    const settings = parseSettings({ extensions: { registry: 'http://localhost:4873' } })

    expect(settings.extensions.registry).toBe('http://localhost:4873')
  })

  it.each([
    ['plain http to another machine', 'http://npm.example.com'],
    ['a user and password', 'https://ana:secret@npm.example.com'],
    ['a query', 'https://npm.example.com?token=1'],
    ['not an address', 'npm.example.com'],
    ['not a text', 42],
  ])('should fall back to the public registry when the value has %s', (_label, registry) => {
    expect(parseSettings({ extensions: { registry } }).extensions.registry).toBe(
      'https://registry.npmjs.org',
    )
  })
})

describe('parseSettings, extensions.disabled', () => {
  it('should keep the valid ids when the list is well formed', () => {
    const settings = parseSettings({ extensions: { disabled: ['acme.commits', 'acme.reviews'] } })

    expect(settings.extensions.disabled).toEqual(['acme.commits', 'acme.reviews'])
  })

  it('should fall back to the empty list when the value is not a list', () => {
    expect(parseSettings({ extensions: { disabled: 'acme.commits' } }).extensions.disabled).toEqual(
      [],
    )
    expect(parseSettings({ extensions: { disabled: { 0: 'acme.commits' } } })).toEqual(
      defaultSettings,
    )
    expect(parseSettings({ extensions: ['acme.commits'] })).toEqual(defaultSettings)
  })

  it('should drop only the bad entries when the list mixes valid and invalid ones', () => {
    const disabled = ['acme.commits', 42, null, '', 'Acme.Commits', 'no-owner', ' acme.x ', ['a.b']]

    const settings = parseSettings({ extensions: { disabled } })

    expect(settings.extensions.disabled).toEqual(['acme.commits'])
  })

  it('should accept exactly the ids a manifest may have when filtering the entries', () => {
    const manifest = (id: string) => ({
      id,
      name: 'Fixture',
      version: '1.0.0',
      apiVersion: 1,
      engines: { dck: '>=0.3.0' },
    })
    const ids = ['acme.commits', 'a1.b-2', 'acme', 'acme.commits.extra', '1acme.commits', 'a.B']

    const kept = parseSettings({ extensions: { disabled: ids } }).extensions.disabled

    expect(kept).toEqual(ids.filter((id) => parseManifest(manifest(id)).ok).sort())
  })

  it('should keep one copy in a stable order when an id is repeated', () => {
    const disabled = ['acme.reviews', 'acme.commits', 'acme.reviews']

    const settings = parseSettings({ extensions: { disabled } })

    expect(settings.extensions.disabled).toEqual(['acme.commits', 'acme.reviews'])
  })

  it('should cut the list and drop an overlong id when they pass the limits', () => {
    const many = Array.from({ length: LIMITS.disabledExtensions.max + 50 }, (_, i) => `acme.e${i}`)
    const long = `acme.${'x'.repeat(EXTENSION_ID_MAX)}`

    const settings = parseSettings({ extensions: { disabled: [long, ...many] } })

    expect(settings.extensions.disabled).toHaveLength(LIMITS.disabledExtensions.max)
    expect(settings.extensions.disabled).not.toContain(long)
  })
})

describe('review bases', () => {
  it('should keep a branch per repository folder and drop an entry that is not a branch name', () => {
    const settings = parseSettings({
      review: { bases: { '/home/ana/acme': 'develop', '/home/ana/web': '--output=x', '': 'main' } },
    })

    expect(settings.review.bases).toEqual({ '/home/ana/acme': 'develop' })
  })

  it('should find the base of the deepest repository that holds the folder', () => {
    const settings = parseSettings({
      review: { bases: { '/home/ana/acme': 'develop', '/home/ana/acme/vendor/lib': 'main' } },
    })

    expect(reviewBaseFor(settings, '/home/ana/acme/src')).toBe('develop')
    expect(reviewBaseFor(settings, '/home/ana/acme/vendor/lib/src')).toBe('main')
    expect(reviewBaseFor(settings, '/home/ana/acme-web')).toBeUndefined()
  })

  it('should add a choice and remove it when the found base is picked again', () => {
    const chosen = mergeSettings(defaultSettings, reviewBasePatch('/home/ana/acme', 'main'))
    const back = mergeSettings(chosen, reviewBasePatch('/home/ana/acme', undefined))

    expect(chosen.review.bases).toEqual({ '/home/ana/acme': 'main' })
    expect(back.review.bases).toEqual({})
  })
})

describe('mergeSettings', () => {
  it('should change only the given field and keep the rest when merging a patch', () => {
    const merged = mergeSettings(defaultSettings, { window: { heightRatio: 0.7 } })

    expect(merged.window).toEqual({
      heightRatio: 0.7,
      panelOnFullHeight: true,
      alwaysOnTop: true,
      restoreTabs: true,
      resumeAgents: true,
    })
    expect(merged.theme).toBe('dark')
  })

  it('should clamp a patched value when it is out of range', () => {
    expect(mergeSettings(defaultSettings, { opacity: 0.1 }).opacity).toBe(0.3)
  })

  it('should allow clearing the projects root when merging null', () => {
    const withRoot = mergeSettings(defaultSettings, { projects: { root: '/work' } })

    expect(mergeSettings(withRoot, { projects: { root: null } }).projects.root).toBeNull()
  })

  it('should replace the whole list when a patch brings disabled extensions', () => {
    const current = mergeSettings(defaultSettings, {
      extensions: { disabled: ['acme.commits', 'acme.reviews', 'acme.themes'] },
    })

    const shorter = mergeSettings(current, { extensions: { disabled: ['acme.themes'] } })
    const empty = mergeSettings(current, { extensions: { disabled: [] } })

    expect(shorter.extensions.disabled).toEqual(['acme.themes'])
    expect(empty.extensions.disabled).toEqual([])
  })

  it('should keep the disabled extensions when a patch touches another field', () => {
    const current = mergeSettings(defaultSettings, { extensions: { disabled: ['acme.commits'] } })

    const merged = mergeSettings(current, { theme: 'light', extensions: {} })

    expect(merged.extensions.disabled).toEqual(['acme.commits'])
  })

  it('should not change the current settings object when merging', () => {
    const before = structuredClone(defaultSettings)

    mergeSettings(defaultSettings, { theme: 'light' })

    expect(defaultSettings).toEqual(before)
  })
})

describe('changedPaths', () => {
  it('should keep a folder with a dot as one key when a review base changes', () => {
    const after = mergeSettings(
      defaultSettings,
      reviewBasePatch('/home/ana/acme.backend', 'origin/dev'),
    )

    expect(changedPaths(defaultSettings, after)).toEqual([
      ['review', 'bases', '/home/ana/acme.backend'],
    ])
  })
})

describe('changedKeys', () => {
  it('should list the dotted keys that differ between two settings', () => {
    const after = mergeSettings(defaultSettings, { theme: 'light', window: { heightRatio: 0.8 } })

    expect([...changedKeys(defaultSettings, after)].sort()).toEqual(['theme', 'window.heightRatio'])
  })

  it('should list the disabled extensions once when the list changes', () => {
    const after = mergeSettings(defaultSettings, { extensions: { disabled: ['acme.commits'] } })

    expect(changedKeys(defaultSettings, after)).toEqual(['extensions.disabled'])
  })

  it('should list nothing when the disabled extensions are the same in another order', () => {
    const before = parseSettings({ extensions: { disabled: ['acme.commits', 'acme.reviews'] } })
    const after = parseSettings({ extensions: { disabled: ['acme.reviews', 'acme.commits'] } })

    expect(changedKeys(before, after)).toEqual([])
  })

  it('should list nothing when the settings are the same', () => {
    expect(changedKeys(defaultSettings, parseSettings({}))).toEqual([])
  })
})

const press = (
  key: string,
  modifiers: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>> & {
    code?: string
  } = {},
) =>
  acceleratorFromEvent({
    key,
    code: '',
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...modifiers,
  })

describe('acceleratorFromEvent', () => {
  it('should accept a function key alone when it is pressed', () => {
    expect(press('F12')).toEqual({ type: 'accelerator', value: 'F12' })
  })

  it('should join the modifiers in a fixed order when several are held', () => {
    expect(press(' ', { shiftKey: true, ctrlKey: true, altKey: true })).toEqual({
      type: 'accelerator',
      value: 'Ctrl+Alt+Shift+Space',
    })
  })

  it('should uppercase letters and require a modifier when a letter is pressed', () => {
    expect(press('k', { ctrlKey: true })).toEqual({ type: 'accelerator', value: 'Ctrl+K' })
    expect(press('k')).toEqual({ type: 'invalid', reason: 'needsModifier' })
  })

  it('should wait when only modifiers are held', () => {
    expect(press('Control', { ctrlKey: true })).toEqual({ type: 'pending' })
    expect(press('Shift', { shiftKey: true })).toEqual({ type: 'pending' })
  })

  it('should cancel when escape is pressed', () => {
    expect(press('Escape')).toEqual({ type: 'cancel' })
  })

  it('should name the arrow keys the way the system expects', () => {
    expect(press('ArrowUp', { altKey: true })).toEqual({ type: 'accelerator', value: 'Alt+Up' })
  })

  it('should refuse keys that cannot be a global shortcut', () => {
    expect(press('Dead', { ctrlKey: true })).toEqual({ type: 'invalid', reason: 'unsupported' })
  })

  it('should name the physical key when Option on a Mac turns 1 into another character', () => {
    expect(press('¡', { altKey: true, code: 'Digit1' })).toEqual({
      type: 'accelerator',
      value: 'Alt+1',
    })
  })

  it('should name the space when Option on a Mac turns it into a non-breaking space', () => {
    expect(press('\u00a0', { altKey: true, code: 'Space' })).toEqual({
      type: 'accelerator',
      value: 'Alt+Space',
    })
  })

  it('should call the windows key Super when it is held', () => {
    expect(press('d', { metaKey: true })).toEqual({ type: 'accelerator', value: 'Super+D' })
  })
})

describe('connections.gitlab.url', () => {
  it('should default to no address when the settings are empty', () => {
    expect(parseSettings({}).connections.gitlab?.url ?? null).toBeNull()
  })

  it('should keep the normalized address when it is https', () => {
    const settings = parseSettings({ connections: { gitlab: { url: 'https://gl.test/' } } })

    expect(settings.connections.gitlab?.url).toBe('https://gl.test')
  })

  it.each(['http://gl.test', 'gitlab', 42, 'https://u:p@gl.test'])(
    'should fall back to no address when the value is %s',
    (value) => {
      const settings = parseSettings({ connections: { gitlab: { url: value } } })

      expect(settings.connections.gitlab?.url).toBeNull()
    },
  )
})

describe('connections, per connector', () => {
  it('should read back an existing file entry exactly when it only has the address', () => {
    const file = { connections: { gitlab: { url: 'https://gitlab.example.com' } } }

    const settings = parseSettings(file)

    expect(settings.connections).toEqual(file.connections)
    expect(JSON.stringify(settings.connections)).toBe(JSON.stringify(file.connections))
  })

  it('should keep the e-mail when the connector asks for one', () => {
    const settings = parseSettings({
      connections: { jira: { url: 'https://acme.example.com', email: ' ana@example.com ' } },
    })

    expect(settings.connections.jira).toEqual({
      url: 'https://acme.example.com',
      email: 'ana@example.com',
    })
  })

  it('should drop only the e-mail when it is not an address', () => {
    const settings = parseSettings({
      connections: { jira: { url: 'https://acme.example.com', email: 'ana' } },
    })

    expect(settings.connections.jira).toEqual({ url: 'https://acme.example.com' })
  })

  it.each([
    ['an id with capitals', 'GitLab'],
    ['an id with a dot', 'acme.tracker'],
    ['an empty id', ''],
  ])('should drop the entry and keep the others when it has %s', (_label, id) => {
    const settings = parseSettings({
      connections: { [id]: { url: 'https://a.example.com' }, gitlab: { url: 'https://gl.test' } },
    })

    expect(settings.connections).toEqual({ gitlab: { url: 'https://gl.test' } })
  })

  it('should go back to no connections when the value is not an object', () => {
    expect(parseSettings({ connections: ['gitlab'] }).connections).toEqual({})
  })

  it('should leave no e-mail behind when a patch erases the account with an empty one', () => {
    const before = parseSettings({
      connections: { jira: { url: 'https://acme.example.com', email: 'ana@example.com' } },
    })

    const after = mergeSettings(before, { connections: { jira: { url: null, email: '' } } })

    expect(after.connections.jira).toEqual({ url: null })
    expect(JSON.stringify(after.connections)).not.toContain('ana@example.com')
  })

  it('should read the stored account with its e-mail only when it has an address', () => {
    const settings = parseSettings({
      connections: {
        jira: { url: 'https://acme.example.com', email: 'ana@example.com' },
        gitlab: { url: 'https://gl.test' },
        other: { url: null },
      },
    })

    expect(storedAccount(settings, 'jira')).toEqual({
      url: 'https://acme.example.com',
      email: 'ana@example.com',
    })
    expect(storedAccount(settings, 'gitlab')).toEqual({ url: 'https://gl.test' })
    expect(storedAccount(settings, 'other')).toBeNull()
    expect(storedAccount(settings, 'missing')).toBeNull()
  })

  it('should name the address of one connector when only it changed', () => {
    const before = parseSettings({ connections: { gitlab: { url: 'https://a.example.com' } } })
    const after = mergeSettings(before, { connections: { gitlab: { url: null } } })

    expect(changedKeys(before, after)).toEqual(['connections.gitlab.url'])
  })
})

describe('color themes in the settings', () => {
  it('should keep a theme name as written when it is a short text', () => {
    const settings = parseSettings({ colorTheme: { dark: ' Dracula ', light: 'GitHub' } })

    expect(settings.colorTheme).toEqual({ dark: 'Dracula', light: 'GitHub' })
  })

  it('should go back to dck when a mode names no theme', () => {
    const settings = parseSettings({ colorTheme: { dark: '', light: 42 } })

    expect(settings.colorTheme).toEqual({ dark: 'dck', light: 'dck' })
  })

  it('should keep only known tokens with a hex color when reading the color customizations', () => {
    const settings = parseSettings({
      colorCustomizations: {
        colors: { bg: '#101010', fg: 'white', nope: '#ffffff' },
        terminal: { red: '#FF8080' },
        syntax: { comment: '#999999', bracket4: '#123456' },
      },
    })

    expect(settings.colorCustomizations).toEqual({
      colors: { bg: '#101010' },
      terminal: { red: '#FF8080' },
      syntax: { comment: '#999999' },
    })
  })

  it('should remove an override when a patch sets it to null', () => {
    const before = parseSettings({
      colorCustomizations: { colors: { bg: '#101010', fg: '#eeeeee' } },
    })

    const after = mergeSettings(before, colorCustomizationsPatch({ colors: { bg: null } }))

    expect(after.colorCustomizations.colors).toEqual({ fg: '#eeeeee' })
  })
})
