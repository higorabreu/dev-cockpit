import type { ExtensionTheme, ThemeFiles, UserThemes } from '@dck/core'
import { describe, expect, it } from 'vitest'
import { combineThemeFiles } from './theme-files.ts'

const FOLDER = '/home/ana/.config/dev-cockpit/themes'

function source<T>(value: T) {
  let current = value
  const listeners = new Set<(next: T) => void>()
  return {
    list: async () => current,
    onChange(listener: (next: T) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    change(next: T) {
      current = next
      for (const listener of listeners) listener(next)
    },
    listening: () => listeners.size,
  }
}

const dusk: ExtensionTheme = {
  file: 'themes/dusk.json',
  path: '/home/ana/.config/dev-cockpit/extensions/acme.themes/themes/dusk.json',
  extension: { id: 'acme.themes', name: 'Acme Themes' },
  theme: { name: 'Dusk', type: 'dark', colors: {}, terminal: {}, syntax: {} },
  issues: [],
}

describe('combineThemeFiles', () => {
  it('should list the user folder with the extensions themes when asked', async () => {
    // Arrange
    const user = source<UserThemes>({ folder: FOLDER, themes: [] })
    const extensions = source<readonly ExtensionTheme[]>([dusk])

    // Act
    const files = await combineThemeFiles(user, extensions).list()

    // Assert
    expect(files).toEqual({ folder: FOLDER, themes: [], extensions: [dusk] })
  })

  it('should send both whole when either one changes', async () => {
    // Arrange
    const user = source<UserThemes>({ folder: FOLDER, themes: [] })
    const extensions = source<readonly ExtensionTheme[]>([])
    const heard: ThemeFiles[] = []
    combineThemeFiles(user, extensions).onChange((files) => heard.push(files))

    // Act
    extensions.change([dusk])
    await new Promise((resolve) => setImmediate(resolve))

    // Assert
    expect(heard).toEqual([{ folder: FOLDER, themes: [], extensions: [dusk] }])
  })

  it('should stop listening to both when unsubscribed', () => {
    // Arrange
    const user = source<UserThemes>({ folder: FOLDER, themes: [] })
    const extensions = source<readonly ExtensionTheme[]>([])
    const stop = combineThemeFiles(user, extensions).onChange(() => undefined)

    // Act
    stop()

    // Assert
    expect([user.listening(), extensions.listening()]).toEqual([0, 0])
  })
})
