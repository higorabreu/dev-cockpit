import { type GlobalShortcuts, silentLogger } from '@dck/core'
import { describe, expect, it } from 'vitest'
import { createGlobalKeyBinder } from '../electron/global-key-binder.ts'
import { createGlobalKeys } from './global-keys.ts'

const WINDOW = 'shortcuts.toggleWindow'
const PREVIEW = 'shortcuts.preview'

// One system for both keys, which refuses a key someone holds
function setup(taken: readonly string[] = []) {
  const active = new Map<string, string>()
  const binder = (name: string) => {
    const electron: GlobalShortcuts = {
      register(key) {
        if (taken.includes(key) || active.has(key)) return false
        active.set(key, name)
        return true
      },
      unregister: (key) => void active.delete(key),
    }
    return createGlobalKeyBinder({ electron, onPress: () => {}, onInvalid: () => {} })
  }
  const keys = createGlobalKeys({
    window: binder('window'),
    preview: binder('preview'),
    logger: silentLogger,
  })
  return { keys, active: () => Object.fromEntries(active) }
}

describe('createGlobalKeys', () => {
  it('should hold the window key and the one that follows it when it starts', async () => {
    const { keys, active } = setup()

    await keys.start({ toggleWindow: 'F12', preview: null })

    expect(active()).toEqual({ F12: 'window', 'Shift+F12': 'preview' })
    expect(await keys.preview()).toBe('Shift+F12')
  })

  it('should name no preview key when the system refused it', async () => {
    const { keys, active } = setup(['Shift+F12'])

    await keys.start({ toggleWindow: 'F12', preview: null })

    expect(active()).toEqual({ F12: 'window' })
    expect(await keys.preview()).toBeUndefined()
  })

  it('should move the preview key along when the window key changes', async () => {
    const { keys, active } = setup()
    await keys.start({ toggleWindow: 'F12', preview: null })

    const rejected = await keys.change({ toggleWindow: 'F9', preview: null }, [WINDOW])

    expect(rejected).toEqual([])
    expect(active()).toEqual({ F9: 'window', 'Shift+F9': 'preview' })
  })

  it('should leave the preview without a key when it is turned off', async () => {
    const { keys, active } = setup()
    await keys.start({ toggleWindow: 'F12', preview: null })

    const rejected = await keys.change({ toggleWindow: 'F12', preview: 'off' }, [PREVIEW])

    expect(rejected).toEqual([])
    expect(active()).toEqual({ F12: 'window' })
  })

  it('should trade the two keys when each takes the other one', async () => {
    const { keys, active } = setup()
    await keys.start({ toggleWindow: 'F12', preview: null })

    const next = { toggleWindow: 'Shift+F12', preview: 'F12' }
    const rejected = await keys.change(next, [WINDOW, PREVIEW])

    expect(rejected).toEqual([])
    expect(active()).toEqual({ 'Shift+F12': 'window', F12: 'preview' })
  })

  it('should keep the preview key when the one chosen is refused', async () => {
    const { keys, active } = setup(['F8'])
    await keys.start({ toggleWindow: 'F12', preview: null })

    const rejected = await keys.change({ toggleWindow: 'F12', preview: 'F8' }, [PREVIEW])

    expect(rejected).toEqual([PREVIEW])
    expect(active()).toEqual({ F12: 'window', 'Shift+F12': 'preview' })
  })

  it('should keep both keys when the window key is refused', async () => {
    const { keys, active } = setup(['F9'])
    await keys.start({ toggleWindow: 'F12', preview: null })

    const rejected = await keys.change({ toggleWindow: 'F9', preview: null }, [WINDOW])

    expect(rejected).toEqual([WINDOW])
    expect(active()).toEqual({ F12: 'window', 'Shift+F12': 'preview' })
  })

  it('should refuse the preview key when it is the one of the window', async () => {
    const { keys, active } = setup()
    await keys.start({ toggleWindow: 'F12', preview: null })

    const rejected = await keys.change({ toggleWindow: 'F12', preview: 'F12' }, [PREVIEW])

    expect(rejected).toEqual([PREVIEW])
    expect(active()).toEqual({ F12: 'window', 'Shift+F12': 'preview' })
  })

  it('should accept the window key when only the preview that follows it is refused', async () => {
    const { keys, active } = setup(['Shift+F9'])
    await keys.start({ toggleWindow: 'F12', preview: null })

    const rejected = await keys.change({ toggleWindow: 'F9', preview: null }, [WINDOW])

    expect(rejected).toEqual([])
    expect(active()).toEqual({ F9: 'window' })
    expect(await keys.preview()).toBeUndefined()
  })
})
