import { describe, expect, it } from 'vitest'
import { recordCrash } from './supervision.ts'

const minute = 60_000

describe('recordCrash', () => {
  it('should restart after 0.5, 2 and then 5 seconds when the crashes come within 5 minutes', () => {
    // Arrange
    let crashes: readonly number[] = []
    const delays: unknown[] = []

    // Act
    for (const now of [0, minute, 2 * minute]) {
      const recorded = recordCrash(crashes, now)
      crashes = recorded.crashes
      delays.push(recorded.next)
    }

    // Assert
    expect(delays).toEqual([
      { kind: 'restart', delayMs: 500 },
      { kind: 'restart', delayMs: 2_000 },
      { kind: 'restart', delayMs: 5_000 },
    ])
  })

  it('should stop when the 4th crash comes within 5 minutes of the first', () => {
    // Act
    const recorded = recordCrash([0, minute, 2 * minute], 4 * minute)

    // Assert
    expect(recorded.next).toEqual({ kind: 'stop' })
  })

  it('should forget the crashes older than 5 minutes when another one comes', () => {
    // Act
    const recorded = recordCrash([0, minute, 2 * minute], 7.5 * minute)

    // Assert
    expect(recorded.crashes).toEqual([7.5 * minute])
    expect(recorded.next).toEqual({ kind: 'restart', delayMs: 500 })
  })
})
