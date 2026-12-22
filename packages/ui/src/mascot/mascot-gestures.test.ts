import { mascotStates } from '@dck/core'
import { describe, expect, it } from 'vitest'
import { createGestures } from './mascot-gestures.ts'
import { type Pose, stillPose } from './mascot-pose.ts'

// A generator with a seed, so a long run of chances is the same on every run
function seeded(seed: number) {
  let state = seed
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 2 ** 32
    return state / 2 ** 32
  }
}

const MINUTE = 60_000
const run = (count: number, seed = 7) => {
  const gestures = createGestures('working', 'left', seeded(seed))
  return Array.from({ length: count }, () => gestures.next())
}
const pauses = (lasted: number) => {
  const gestures = createGestures('working', 'left', seeded(3))
  return Array.from({ length: 300 }, () => (gestures.pauseMs(lasted) ?? 0) / 1000)
}
const rounded = (pose: Pose | undefined) =>
  Object.values(pose ?? {}).map((value) => Math.round(value * 10) / 10 + 0)

describe('createGestures', () => {
  it('should never make the same gesture twice in a row when an agent works for long', () => {
    const names = run(500).map((gesture) => gesture.name)

    expect(names.filter((name, index) => name === names[index - 1])).toEqual([])
    expect(new Set(names)).toEqual(new Set(['read', 'eyes', 'blink', 'nod', 'tilt', 'user']))
  })

  it('should look at the user at most once in six gestures when an agent works', () => {
    const names = run(600).map((gesture) => gesture.name)

    const looks = names.flatMap((name, index) => (name === 'user' ? [index] : []))
    const gaps = looks.slice(1).map((look, index) => look - (looks[index] ?? 0))

    expect(looks.length).toBeGreaterThan(20)
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(6)
  })

  it('should last between 0.6 and 2 seconds and start and end at rest when it makes a gesture', () => {
    const still = rounded(stillPose('working'))

    for (const { play } of run(200)) {
      expect(play.seconds).toBeGreaterThanOrEqual(0.6)
      expect(play.seconds).toBeLessThanOrEqual(2)
      expect(rounded(play.at(0))).toEqual(still)
      expect(rounded(play.at(play.seconds))).toEqual(still)
    }
  })

  it('should read each line in its own way when it reads twice', () => {
    const readings = run(60).filter((gesture) => gesture.name === 'read')

    const lengths = readings.map((gesture) => gesture.play.seconds)

    expect(new Set(lengths).size).toBe(readings.length)
  })

  it('should rest from 6 to 14 seconds when the agent has just started', () => {
    const drawn = pauses(0)

    expect(Math.min(...drawn)).toBeGreaterThanOrEqual(6)
    expect(Math.max(...drawn)).toBeLessThanOrEqual(14)
    expect(Math.max(...drawn) - Math.min(...drawn)).toBeGreaterThan(6)
  })

  it('should rest from 20 to 30 seconds when the agent has worked for minutes', () => {
    const drawn = pauses(5 * MINUTE)

    expect(Math.min(...drawn)).toBeGreaterThanOrEqual(20)
    expect(Math.max(...drawn)).toBeLessThanOrEqual(30)
  })

  it('should remind the user once and then rest when an agent keeps waiting', () => {
    const gestures = createGestures('needs-you', 'left', seeded(1))

    const first = gestures.pauseMs(0)
    const reminder = gestures.next().name
    const second = gestures.pauseMs(MINUTE)

    expect(first).toBeGreaterThanOrEqual(45_000)
    expect(reminder).toBe('reminder')
    expect(second).toBeUndefined()
  })

  it('should make no gesture when the state is neither at work nor waiting for an answer', () => {
    const resting = mascotStates.filter(
      (state) => createGestures(state, 'left', seeded(1)).pauseMs(0) === undefined,
    )

    expect(resting).toEqual(['your-turn', 'done', 'quiet', 'command', 'shell'])
  })
})
