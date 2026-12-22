import { mascotStates } from '@dck/core'
import { describe, expect, it } from 'vitest'
import { enteringPlay } from './mascot-acting.ts'
import { type Pose, stillPose } from './mascot-pose.ts'

const caught: Pose = {
  yaw: 212,
  pitch: 1.2,
  roll: -4,
  hop: 6,
  squash: 1.03,
  lids: 0.4,
  look: -0.2,
  glass: 0.7,
}
const PICTURE = 1 / 30

const rounded = (pose: Pose) =>
  Object.fromEntries(Object.entries(pose).map(([key, value]) => [key, Number(value.toFixed(3))]))
// The same direction whole turns away
const direction = (yaw: number) => Math.round((((yaw % 360) + 360) % 360) * 10) / 10

describe('enteringPlay', () => {
  it.each([...mascotStates])(
    'should start at the pose the head is in when the state becomes %s in the middle of a turn',
    (state) => {
      const { at } = enteringPlay(state, caught, 'left')

      const first = at(0)

      expect(rounded({ ...first, yaw: direction(first.yaw) })).toEqual(rounded(caught))
    },
  )

  it.each([...mascotStates])('should end at the still pose when the act of %s is over', (state) => {
    const { at, seconds } = enteringPlay(state, caught, 'left')
    const still = stillPose(state, 'left')

    const last = at(seconds)

    expect(direction(last.yaw)).toBe(direction(still.yaw))
    expect(last.pitch).toBeCloseTo(still.pitch, 1)
    expect(last.glass).toBeCloseTo(still.glass, 3)
    expect([last.hop, last.lids]).toEqual([0, 1])
  })

  it('should turn all the way around on the ground when nothing above it can be drawn', () => {
    const { at, seconds } = enteringPlay('done', stillPose('done'), 'right', true)
    const poses = Array.from({ length: Math.ceil(seconds / PICTURE) }, (_, i) => at(i * PICTURE))

    expect(poses.every((pose) => pose.hop === 0 && pose.squash <= 1)).toBe(true)
    expect(Math.max(...poses.map((pose) => Math.abs(pose.yaw)))).toBeGreaterThan(355)
  })

  it('should turn all the way around once and leave the ground when the agent finished', () => {
    const { at, seconds } = enteringPlay('done', stillPose('working'), 'left')
    const poses = Array.from({ length: Math.ceil(seconds / PICTURE) }, (_, i) => at(i * PICTURE))

    const yaws = poses.map((pose) => pose.yaw)

    expect(Math.max(...yaws) - Math.min(...yaws)).toBeGreaterThan(360)
    expect(Math.max(...yaws)).toBeLessThan(400)
    expect(Math.max(...poses.map((pose) => pose.hop))).toBeGreaterThan(8)
  })

  it('should turn to the side the terminal is on when the agent works', () => {
    const atLeft = enteringPlay('working', stillPose('your-turn'), 'left').at(0.6)
    const atRight = enteringPlay('working', stillPose('your-turn'), 'right').at(0.6)

    expect(atLeft.yaw).toBeLessThan(-30)
    expect(atRight.yaw).toBeCloseTo(-atLeft.yaw)
  })

  it('should move the eyes before the head when it turns', () => {
    const still = stillPose('needs-you')
    const { at } = enteringPlay('working', still, 'left')

    const early = at(0.17)

    expect(early.yaw).toBeGreaterThan(-12)
    expect(early.look).toBeLessThan(still.look - 0.05)
  })
})
