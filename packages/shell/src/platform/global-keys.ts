import { type GlobalShortcutSettings, type Logger, PREVIEW_KEY_OFF, previewKey } from '@dck/core'
import type { GlobalKeyBinder } from '../electron/global-key-binder.ts'

const WINDOW = 'shortcuts.toggleWindow'
const PREVIEW = 'shortcuts.preview'

export interface GlobalKeys {
  start(shortcuts: GlobalShortcutSettings): Promise<void>
  // Takes the keys the settings now ask for; returns the settings the system refused, whose key stays as it was
  change(next: GlobalShortcutSettings, changed: readonly string[]): Promise<readonly string[]>
  // The preview's key once the system accepted it, so nothing promises a key that does not answer
  preview(): Promise<string | undefined>
  release(): void
}

export interface GlobalKeysDependencies {
  readonly window: GlobalKeyBinder
  readonly preview: GlobalKeyBinder
  readonly logger: Logger
}

export function createGlobalKeys({ window, preview, logger }: GlobalKeysDependencies): GlobalKeys {
  let current: GlobalShortcutSettings = { toggleWindow: '', preview: PREVIEW_KEY_OFF }
  let held: string | undefined
  // One change at a time: on GNOME both keys rewrite the same list
  let last: Promise<unknown> = Promise.resolve()
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = last.then(task, task)
    last = run
    return run
  }

  async function bindWindow(key: string) {
    const bound = await window.bind(key)
    if (bound) logger.info('shortcut registered', { key })
    else logger.warn('shortcut refused, another program owns it', { key })
    return bound
  }

  // A key refused leaves none: the one before may follow a window key no longer in use
  async function bindPreview(key: string | undefined) {
    if (key !== undefined && key === held) return true
    held = undefined
    if (key !== undefined && (await preview.bind(key))) {
      held = key
      logger.info('preview shortcut registered', { key })
      return true
    }
    if (key !== undefined) logger.warn('preview shortcut refused', { key })
    await preview.unbind()
    return key === undefined
  }

  async function changeKeys(next: GlobalShortcutSettings, changed: readonly string[]) {
    const before = current
    const rejected: string[] = []
    current = next
    if (changed.includes(WINDOW)) {
      // The two keys may be trading places
      if (held === next.toggleWindow) await bindPreview(undefined)
      if (!(await bindWindow(next.toggleWindow))) {
        rejected.push(WINDOW)
        current = { ...next, toggleWindow: before.toggleWindow }
      }
    }
    const wanted = previewKey(current)
    const chosen =
      changed.includes(PREVIEW) && next.preview !== null && next.preview !== PREVIEW_KEY_OFF
    const bound = await bindPreview(wanted)
    if (chosen && !(wanted && bound)) {
      rejected.push(PREVIEW)
      current = { ...current, preview: before.preview }
      await bindPreview(previewKey(current))
    }
    return rejected
  }

  return {
    start: (shortcuts) =>
      serial(async () => {
        current = shortcuts
        await bindWindow(shortcuts.toggleWindow)
        await bindPreview(previewKey(shortcuts))
      }),
    change: async (next, changed) =>
      changed.includes(WINDOW) || changed.includes(PREVIEW)
        ? serial(() => changeKeys(next, changed))
        : [],
    preview: () => serial(async () => held),
    release() {
      window.release()
      preview.release()
    },
  }
}
