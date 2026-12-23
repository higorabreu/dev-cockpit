import { describe, expect, it } from 'vitest'
import { createElectronDockWindow, type WindowApi } from '../../electron/dock-window.ts'
import { createRegularWindow } from './regular-window.ts'

function setup(keptInFront: boolean) {
  const calls: string[] = []
  const api: WindowApi = {
    on: () => {},
    isVisible: () => true,
    isFocused: () => false,
    getBounds: () => ({ x: 0, y: 0, width: 800, height: 400 }),
    setBounds: () => {},
    show: () => calls.push('show'),
    hide: () => calls.push('hide'),
    focus: () => calls.push('focus'),
  }
  const front = { setAlwaysOnTop: (flag: boolean) => calls.push(flag ? 'front' : 'release') }
  const window = createElectronDockWindow(api, {
    raise: () => createRegularWindow().raise?.(front, keptInFront),
  })
  return { window, calls }
}

describe('createRegularWindow', () => {
  it('should put the window in front and release it before the focus when it is not kept in front', () => {
    const { window, calls } = setup(false)

    window.focus()

    expect(calls).toEqual(['front', 'release', 'focus'])
  })

  it('should only focus when the setting already keeps the window in front', () => {
    const { window, calls } = setup(true)

    window.focus()

    expect(calls).toEqual(['focus'])
  })
})
