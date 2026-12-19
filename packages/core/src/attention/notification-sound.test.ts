import { describe, expect, it } from 'vitest'
import { createSoundGate, wantsNotification } from './notification-sound.ts'
import type { AgentEvent } from './tracker.ts'

const needsYou: AgentEvent = { kind: 'needs-you', tabId: 'a', notify: true }
const finished: AgentEvent = {
  kind: 'finished',
  tabId: 'b',
  source: 'command',
  process: 'make',
  durationMs: 40_000,
  notify: true,
}

function clockAt(start = 1000) {
  let now = start
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms
    },
  }
}

describe('wantsNotification', () => {
  it('should follow the needs-you choice when an agent stopped to ask', () => {
    // Arrange
    const choice = { needsYou: false, finished: true }

    // Act
    const wanted = wantsNotification(needsYou, choice)

    // Assert
    expect(wanted).toBe(false)
  })

  it('should follow the finished choice when something long finished', () => {
    // Arrange
    const choice = { needsYou: true, finished: false }

    // Act
    const wanted = wantsNotification(finished, choice)

    // Assert
    expect(wanted).toBe(false)
  })
})

describe('createSoundGate', () => {
  it('should play the rising tone and silence the system when an agent needs the user with the cockpit sounds', () => {
    // Arrange
    const gate = createSoundGate(clockAt())

    // Act
    const plan = gate.plan(needsYou, 'dck')

    // Assert
    expect(plan).toEqual({ silent: true, chime: 'ask' })
  })

  it('should play the falling tone when something finished with the cockpit sounds', () => {
    // Arrange
    const gate = createSoundGate(clockAt())

    // Act
    const plan = gate.plan(finished, 'dck')

    // Assert
    expect(plan).toEqual({ silent: true, chime: 'done' })
  })

  it('should leave the sound to the system when the system sound is chosen', () => {
    // Arrange
    const gate = createSoundGate(clockAt())

    // Act
    const plan = gate.plan(finished, 'system')

    // Assert
    expect(plan).toEqual({ silent: false })
  })

  it('should play nothing when no sound is chosen', () => {
    // Arrange
    const gate = createSoundGate(clockAt())

    // Act
    const plan = gate.plan(needsYou, 'none')

    // Assert
    expect(plan).toEqual({ silent: true })
  })

  it('should sound once when several notifications come within the pause', () => {
    // Arrange
    const clock = clockAt()
    const gate = createSoundGate(clock, 5000)

    // Act
    const first = gate.plan(finished, 'dck')
    clock.advance(4999)
    const second = gate.plan(needsYou, 'system')
    clock.advance(1)
    const third = gate.plan(needsYou, 'dck')

    // Assert
    expect(first.chime).toBe('done')
    expect(second).toEqual({ silent: true })
    expect(third.chime).toBe('ask')
  })

  it('should not start the pause when no sound was chosen', () => {
    // Arrange
    const gate = createSoundGate(clockAt())

    // Act
    gate.plan(finished, 'none')
    const next = gate.plan(needsYou, 'dck')

    // Assert
    expect(next.chime).toBe('ask')
  })
})
