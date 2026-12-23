import { FakeScheduler } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import { createRegularWindow } from './regular-window.ts'

function setup(settings = { keptInFront: false }) {
  const calls: string[] = []
  const scheduler = new FakeScheduler()
  const state = { visible: true, focused: true }
  const window = {
    setAlwaysOnTop: (flag: boolean) => calls.push(flag ? 'front' : 'release'),
    isVisible: () => state.visible,
    isFocused: () => state.focused,
    focus: () => calls.push('focus'),
  }
  const platform = createRegularWindow()
  const hold = () => platform.hold?.(window, { keptInFront: () => settings.keptInFront, scheduler })
  const wait = (milliseconds: number) => {
    for (let passed = 0; passed < milliseconds; passed += 100) scheduler.advance(100)
  }
  return { hold, wait, calls, state, settings }
}

describe('createRegularWindow', () => {
  it('should keep the window in front for a second when it has the focus', () => {
    // Arrange
    const { hold, wait, calls } = setup()

    // Act
    hold()
    wait(900)
    const held = [...calls]
    wait(1000)

    // Assert
    expect(held).toEqual(['front'])
    expect(calls).toEqual(['front', 'release'])
  })

  it('should take the focus again when the desktop gives it to another window', () => {
    // Arrange
    const { hold, wait, calls, state } = setup()

    // Act
    hold()
    wait(200)
    state.focused = false
    wait(100)
    state.focused = true
    wait(700)

    // Assert
    expect(calls).toEqual(['front', 'focus', 'release'])
  })

  it('should ask for the focus once when the desktop refuses it', () => {
    // Arrange
    const { hold, wait, calls, state } = setup()
    state.focused = false

    // Act
    hold()
    wait(1000)

    // Assert
    expect(calls).toEqual(['front', 'focus', 'release'])
  })

  it('should only take the focus again when the setting already keeps the window in front', () => {
    // Arrange
    const { hold, wait, calls, state } = setup({ keptInFront: true })
    state.focused = false

    // Act
    hold()
    wait(1000)

    // Assert
    expect(calls).toEqual(['focus'])
  })

  it('should leave the window in front when the setting is turned on before the release', () => {
    // Arrange
    const { hold, wait, calls, settings } = setup()

    // Act
    hold()
    settings.keptInFront = true
    wait(1000)

    // Assert
    expect(calls).toEqual(['front'])
  })

  it('should release the window without taking the focus when the user hides it', () => {
    // Arrange
    const { hold, wait, calls, state } = setup()

    // Act
    hold()
    state.visible = false
    state.focused = false
    wait(1000)

    // Assert
    expect(calls).toEqual(['front', 'release'])
  })

  it('should start the second again when the window is brought forward twice', () => {
    // Arrange
    const { hold, wait, calls } = setup()

    // Act
    hold()
    wait(900)
    hold()
    wait(900)

    // Assert
    expect(calls).toEqual(['front', 'front'])
  })
})
