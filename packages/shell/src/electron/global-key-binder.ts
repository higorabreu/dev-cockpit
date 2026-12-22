import type { DesktopShortcut, GlobalShortcuts } from '@dck/core'

export interface GlobalKeyBinder {
  bind(key: string): Promise<boolean>
  // The user turned the key off
  unbind(): Promise<void>
  // The app quits: the system's own shortcut stays, for the next start
  release(): void
}

export interface GlobalKeyBinderDependencies {
  // When there is one, it is the main path: the system restores the key on every login
  readonly desktop?: DesktopShortcut
  readonly electron: GlobalShortcuts
  readonly onPress: () => void
  readonly onInvalid: (key: string, error: unknown) => void
}

export function createGlobalKeyBinder(dependencies: GlobalKeyBinderDependencies): GlobalKeyBinder {
  const { desktop, electron, onPress, onInvalid } = dependencies
  let electronKey: string | undefined

  const registerElectron = (key: string) => {
    try {
      return electron.register(key, onPress)
    } catch (error) {
      // A malformed accelerator makes Electron throw instead of returning false
      onInvalid(key, error)
      return false
    }
  }

  const release = () => {
    if (electronKey) electron.unregister(electronKey)
    electronKey = undefined
  }

  return {
    async bind(key) {
      if (desktop) {
        const bound = await desktop.bind(key)
        if (bound && electronKey) {
          electron.unregister(electronKey)
          electronKey = undefined
        }
        return bound
      }
      const previous = electronKey
      if (previous) electron.unregister(previous)
      if (registerElectron(key)) {
        electronKey = key
        return true
      }
      if (previous && registerElectron(previous)) electronKey = previous
      else electronKey = undefined
      return false
    },
    async unbind() {
      if (desktop) await desktop.unbind()
      release()
    },
    release,
  }
}
