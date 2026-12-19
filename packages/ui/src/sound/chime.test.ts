import { describe, expect, it } from 'vitest'
import { CHIMES, createChimePlayer, type ToneContext, type ToneOscillator } from './chime.ts'

function fakeContext() {
  const oscillators: Array<
    ToneOscillator & { hz: number; startAt: number; stopAt: number; ended?: () => void }
  > = []
  let closed = 0
  let resumed = 0
  const param = () => ({
    setValueAtTime: () => undefined,
    linearRampToValueAtTime: () => undefined,
    setTargetAtTime: () => undefined,
  })
  const context: ToneContext = {
    currentTime: 10,
    destination: {},
    createOscillator() {
      const oscillator = {
        hz: 0,
        startAt: 0,
        stopAt: 0,
        ended: undefined as (() => void) | undefined,
        addEventListener: (_type: 'ended', listener: () => void) => {
          oscillator.ended = listener
        },
        frequency: {
          ...param(),
          setValueAtTime: (value: number) => {
            oscillator.hz = value
          },
        },
        connect: () => undefined,
        start: (time: number) => {
          oscillator.startAt = time
        },
        stop: (time: number) => {
          oscillator.stopAt = time
        },
      }
      oscillators.push(oscillator)
      return oscillator
    },
    createGain: () => ({ gain: param(), connect: () => undefined }),
    createDelay: () => ({ delayTime: param(), connect: () => undefined }),
    resume: async () => {
      resumed += 1
    },
    close: async () => {
      closed += 1
    },
  }
  return { context, oscillators, closed: () => closed, resumed: () => resumed }
}

describe('createChimePlayer', () => {
  it('should rise when an agent asks and fall when something finished', () => {
    // Arrange
    const ask = CHIMES.ask.map((note) => note.hz)
    const done = CHIMES.done.map((note) => note.hz)

    // Act
    const rising = (ask[1] ?? 0) > (ask[0] ?? 0)
    const falling = (done[1] ?? 0) < (done[0] ?? 0)

    // Assert
    expect(rising).toBe(true)
    expect(falling).toBe(true)
  })

  it('should strike each note with its wooden partials from the current time when the tone plays', () => {
    // Arrange
    const fake = fakeContext()
    const player = createChimePlayer(() => fake.context)

    // Act
    player.play('ask')

    // Assert
    expect(fake.oscillators.map((oscillator) => oscillator.hz)).toEqual([
      659.25, 2637, 6592.5, 880, 3520, 8800,
    ])
    expect(fake.oscillators[3]?.startAt).toBeCloseTo(10.12)
    expect(fake.resumed()).toBe(1)
  })

  it('should end within two seconds so a notice never rings on', () => {
    // Arrange
    const fake = fakeContext()
    const player = createChimePlayer(() => fake.context)

    // Act
    player.play('done')

    // Assert
    const last = Math.max(...fake.oscillators.map((oscillator) => oscillator.stopAt))
    expect(last - 10).toBeLessThan(2)
  })

  it('should close the engine once every note ended', () => {
    // Arrange
    const fake = fakeContext()
    const player = createChimePlayer(() => fake.context)
    player.play('done')

    // Act
    const [first, ...rest] = fake.oscillators
    first?.ended?.()
    const afterOne = fake.closed()
    for (const oscillator of rest) oscillator.ended?.()

    // Assert
    expect(afterOne).toBe(0)
    expect(fake.closed()).toBe(1)
  })

  it('should play nothing when the system has no audio engine', () => {
    // Arrange
    const player = createChimePlayer(() => undefined)

    // Act
    const play = () => player.play('ask')

    // Assert
    expect(play).not.toThrow()
  })
})
