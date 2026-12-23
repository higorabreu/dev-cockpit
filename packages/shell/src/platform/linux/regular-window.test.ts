import { FakeScheduler } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import { createRegularWindow } from './regular-window.ts'

function setup(settings = { keptInFront: false }) {
  const calls: string[] = []
  const scheduler = new FakeScheduler()
  const focus = { granted: false }
  const window = {
    setAlwaysOnTop: (flag: boolean) => calls.push(flag ? 'front' : 'release'),
    isFocused: () => focus.granted,
  }
  const platform = createRegularWindow()
  const raise = () =>
    platform.raise?.(window, { keptInFront: () => settings.keptInFront, scheduler })
  return { raise, calls, scheduler, focus, settings }
}

const waitMs = (scheduler: FakeScheduler, milliseconds: number) => {
  for (let passed = 0; passed < milliseconds; passed += 100) scheduler.advance(100)
}

describe('createRegularWindow', () => {
  it('should release the window at the next check when the system gives it the focus', () => {
    // Arrange
    const { raise, calls, scheduler, focus } = setup()

    // Act
    raise()
    focus.granted = true
    waitMs(scheduler, 100)

    // Assert
    expect(calls).toEqual(['front', 'release'])
  })

  it('should keep the window in front for a second when the system refuses it the focus', () => {
    // Arrange
    const { raise, calls, scheduler } = setup()

    // Act
    raise()
    waitMs(scheduler, 900)
    const held = [...calls]
    waitMs(scheduler, 1000)

    // Assert
    expect(held).toEqual(['front'])
    expect(calls).toEqual(['front', 'release'])
  })

  it('should start the second again when the window is raised twice', () => {
    // Arrange
    const { raise, calls, scheduler } = setup()

    // Act
    raise()
    waitMs(scheduler, 900)
    raise()
    waitMs(scheduler, 900)

    // Assert
    expect(calls).toEqual(['front', 'front'])
  })

  it('should not touch the window when the setting already keeps it in front', () => {
    // Arrange
    const { raise, calls, scheduler } = setup({ keptInFront: true })

    // Act
    raise()
    waitMs(scheduler, 1000)

    // Assert
    expect(calls).toEqual([])
  })

  it('should leave the window in front when the setting is turned on before the release', () => {
    // Arrange
    const { raise, calls, scheduler, settings } = setup()

    // Act
    raise()
    settings.keptInFront = true
    waitMs(scheduler, 1000)

    // Assert
    expect(calls).toEqual(['front'])
  })
})
