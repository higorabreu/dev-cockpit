import type { MascotState } from '@dck/core'
import { type Act, type Play, playAct } from './mascot-acting.ts'
import { stillPose, type TerminalSide } from './mascot-pose.ts'
import { clamp } from './mascot-turn.ts'

// What a mascot does between the changes of its state. An agent at work makes a small gesture from time to
// time, never on a beat: which one, how it goes and how long it rests before are drawn by chance

// From 0 up to 1, as Math.random
export type Random = () => number

const REST = stillPose('working')
const between = (random: Random, low: number, high: number) => low + random() * (high - low)
const either = (random: Random, value: number) => (random() < 0.5 ? -value : value)

const WORKING = {
  // A slow turn along the terminal and back
  read(random) {
    const far = between(random, 0.35, 0.45)
    const near = far + between(random, 0.7, 0.95)
    const seconds = near + between(random, 0.4, 0.55)
    const height = between(random, -1, 0.6)
    return {
      seconds,
      settle: 0.2,
      yaw: [
        [0, REST.yaw],
        [far, between(random, -47, -40)],
        [near, between(random, -23, -15)],
        [seconds, REST.yaw],
      ],
      pitch: [
        [0, 0],
        [far, height],
        [near, height],
        [seconds, 0],
      ],
    }
  },
  // The eyes alone look back over the visor
  eyes(random) {
    const back = between(random, 0.6, 1.1)
    const seconds = back + 0.18
    const side = between(random, 0.25, 0.42)
    return {
      seconds,
      settle: 0.05,
      yaw: [[0, REST.yaw]],
      look: [
        [0, REST.look],
        [0.16, side],
        [back, side],
        [seconds, REST.look],
      ],
    }
  },
  blink(random) {
    const first = between(random, 0.15, 0.3)
    const twice = random() < 0.4
    return {
      seconds: twice ? 0.75 : 0.6,
      settle: 0.05,
      yaw: [[0, REST.yaw]],
      blinks: twice ? [first, first + between(random, 0.22, 0.3)] : [first],
    }
  },
  // Agrees with what it read
  nod(random) {
    const down = between(random, 0.22, 0.32)
    const seconds = down + between(random, 0.4, 0.6)
    return {
      seconds,
      settle: 0.05,
      yaw: [[0, REST.yaw]],
      pitch: [
        [0, 0],
        [down, between(random, 2.2, 3)],
        [seconds, 0],
      ],
    }
  },
  // Tilts the head, thinking
  tilt(random) {
    const over = between(random, 0.35, 0.5)
    const back = over + between(random, 0.4, 0.9)
    const seconds = back + between(random, 0.4, 0.55)
    const angle = either(random, between(random, 5, 8))
    return {
      seconds,
      settle: 0.05,
      yaw: [
        [0, REST.yaw],
        [over, REST.yaw + between(random, -4, 5)],
        [back, REST.yaw + between(random, -4, 5)],
        [seconds, REST.yaw],
      ],
      roll: [
        [0, 0],
        [over, angle],
        [back, angle],
        [seconds, 0],
      ],
    }
  },
  // Looks at the user for a moment
  user(random) {
    const there = between(random, 0.4, 0.5)
    const back = there + between(random, 0.5, 0.85)
    const seconds = back + between(random, 0.5, 0.65)
    const facing = between(random, 0, 7)
    return {
      seconds,
      settle: 0.2,
      yaw: [
        [0, REST.yaw],
        [there, facing],
        [back, facing],
        [seconds, REST.yaw],
      ],
      pitch: [
        [0, 0],
        [there, -0.6],
        [back, -0.6],
        [seconds, 0],
      ],
      blinks: [0.2],
    }
  },
} satisfies Readonly<Record<string, (random: Random) => Act>>

export type WorkingGesture = keyof typeof WORKING

// How often each comes up beside the others
const CHANCES: Readonly<Record<WorkingGesture, number>> = {
  read: 3,
  eyes: 3,
  blink: 3,
  nod: 2,
  tilt: 2,
  user: 2,
}
// A look at the user comes only after this many of the others
const BEFORE_USER = 5

// One small shake for a user who has not come yet
const REMINDER: Act = {
  seconds: 0.95,
  settle: 0.05,
  yaw: [
    [0, 0],
    [0.2, 10],
    [0.42, -10],
    [0.64, 6],
    [0.95, 0],
  ],
}

// Seconds of rest before a gesture: at first, and once it has worked for long
const PAUSE = { low: 6, high: 14 }
const CALM_PAUSE = { low: 20, high: 30 }
const CALMS_AFTER_MS = 60_000
const CALM_AFTER_MS = 180_000
const REMINDS_AFTER = { low: 45, high: 75 }

export function createGestures(state: MascotState, side: TerminalSide, random: Random) {
  const rest = stillPose(state, side)
  let last: WorkingGesture | undefined
  let sinceUser = 0
  let reminded = false

  function pick(): WorkingGesture {
    const drawable = (Object.keys(WORKING) as WorkingGesture[])
      .filter((name) => name !== last && (name !== 'user' || sinceUser >= BEFORE_USER))
      .flatMap((name) => Array<WorkingGesture>(CHANCES[name]).fill(name))
    const name = drawable[Math.floor(random() * drawable.length)] ?? 'blink'
    sinceUser = name === 'user' ? 0 : sinceUser + 1
    last = name
    return name
  }

  return {
    // The rest before the next gesture, from how long the state has lasted; none when it rests for good
    pauseMs(lasted: number): number | undefined {
      if (state === 'working') {
        const calm = clamp((lasted - CALMS_AFTER_MS) / (CALM_AFTER_MS - CALMS_AFTER_MS), 0, 1)
        const grown = (key: 'low' | 'high') => PAUSE[key] + (CALM_PAUSE[key] - PAUSE[key]) * calm
        return between(random, grown('low'), grown('high')) * 1000
      }
      if (state === 'needs-you' && !reminded)
        return between(random, REMINDS_AFTER.low, REMINDS_AFTER.high) * 1000
      return undefined
    },
    next(): { readonly name: WorkingGesture | 'reminder'; readonly play: Play } {
      if (state !== 'working') {
        reminded = true
        return { name: 'reminder', play: playAct(REMINDER, rest, rest, side) }
      }
      const name = pick()
      return { name, play: playAct(WORKING[name](random), rest, rest, side) }
    },
  }
}
