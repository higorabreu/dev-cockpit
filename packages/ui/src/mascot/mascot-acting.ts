import type { MascotState } from '@dck/core'
import { type Pose, sign, stillPose, type TerminalSide } from './mascot-pose.ts'
import { clamp } from './mascot-turn.ts'

// [seconds from the start, value], eased from one to the next
export type Track = readonly (readonly [number, number])[]

export interface Act {
  readonly seconds: number
  // How long the head takes from the pose it was caught in to this act's own
  readonly settle: number
  // Turns and looks are written for a terminal at the left; at the right they are mirrored
  readonly yaw: Track
  readonly pitch?: Track
  // Without these the eyes and the tilt follow the turn
  readonly look?: Track
  readonly roll?: Track
  readonly blinks?: readonly number[]
  // When it leaves the ground and lands
  readonly hop?: readonly [number, number]
}

// What a new state plays once
const ENTERING: Readonly<Record<MascotState, Act>> = {
  // Turns to the terminal and reads a line
  working: {
    seconds: 2.1,
    settle: 0.5,
    yaw: [
      [0.55, -44],
      [1.6, -18],
      [2.1, -30],
    ],
    pitch: [
      [0, -1],
      [1.6, -1],
      [2.1, 0],
    ],
    blinks: [1.75],
  },
  // Turns to the user at once and shakes its head
  'needs-you': {
    seconds: 1.7,
    settle: 0.3,
    yaw: [
      [0.1, 0],
      [0.32, 16],
      [0.5, -16],
      [0.68, 13],
      [0.86, -8],
      [1.06, 0],
    ],
    pitch: [
      [0, 0],
      [0.32, -1.4],
      [1.06, -1],
      [1.6, 0],
    ],
    blinks: [1.5],
  },
  // Looks to the side away from the terminal, back at the user, and nods
  'your-turn': {
    seconds: 2.4,
    settle: 0.35,
    yaw: [
      [0.1, 0],
      [0.75, 36],
      [1.3, 36],
      [1.9, -5],
      [2.15, 0],
    ],
    pitch: [
      [0.1, 0],
      [0.4, 1.4],
      [0.75, 0],
      [1.3, 0],
      [1.6, 1.6],
      [1.95, -0.8],
      [2.4, 0],
    ],
    blinks: [0.42, 1.62],
  },
  // Gathers, turns all the way around in a small hop, and nods twice
  done: {
    seconds: 2.4,
    settle: 0.28,
    yaw: [
      [0, 0],
      [0.28, -20],
      [1.18, 372],
      [1.42, 356],
      [1.6, 360],
    ],
    pitch: [
      [1.5, 0],
      [1.7, 1.8],
      [1.95, 0],
      [2.15, 1.4],
      [2.4, 0],
    ],
    hop: [0.3, 0.98],
  },
  // One slow, sleepy look around
  quiet: {
    seconds: 3.6,
    settle: 0.6,
    yaw: [
      [0.5, 0],
      [1.5, -22],
      [2.3, -22],
      [3.6, 0],
    ],
    pitch: [
      [0, 1.6],
      [1.5, 2.6],
      [2.3, 2.6],
      [3.6, 1.6],
    ],
  },
  command: { seconds: 0.4, settle: 0.4, yaw: [[0, 0]] },
  shell: { seconds: 0.4, settle: 0.4, yaw: [[0, 0]] },
}

// The eyes are this far ahead of the head
const EYES_LEAD_SECONDS = 0.11
const BLINK_SECONDS = 0.17

const ease = (t: number) => {
  const x = clamp(t, 0, 1)
  return x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2
}

const mix = (from: number, to: number, share: number) => from + (to - from) * share

// Up and down again once between two moments
const bump = (t: number, from: number, to: number) =>
  t <= from || t >= to ? 0 : Math.sin(((t - from) / (to - from)) * Math.PI)

function valueAt(track: Track, t: number): number {
  let previous = track[0]
  if (!previous) return 0
  for (const next of track) {
    if (t < next[0] && next !== previous)
      return mix(previous[1], next[1], ease((t - previous[0]) / (next[0] - previous[0])))
    previous = next
  }
  return previous[1]
}

// The same direction, written within half a turn of another
const nearest = (yaw: number, to: number) => yaw - 360 * Math.round((yaw - to) / 360)

export interface Play {
  readonly seconds: number
  at(seconds: number): Pose
}

// Any act starts from the pose the head is in, whatever it was doing: it is carried to the act's own
export function playAct(act: Act, from: Pose, rest: Pose, side: TerminalSide): Play {
  const toward = sign(side)
  const start = nearest(from.yaw, valueAt(act.yaw, 0) * toward)
  const share = (t: number) => ease(t / act.settle)
  const yawAt = (t: number) => mix(start, valueAt(act.yaw, t) * toward, share(t))
  return {
    seconds: act.seconds,
    at(t) {
      const yaw = yawAt(t)
      const speed = yawAt(t + EYES_LEAD_SECONDS) - yaw
      const carried = (value: number, last: number) => mix(last, value, share(t))
      const [up, down] = act.hop ?? [0, 0]
      const gathering = act.hop
        ? 0.09 * bump(t, 0, up + 0.04) + 0.1 * bump(t, down - 0.03, down + 0.2)
        : 0
      const height = bump(t, up, down)
      const blink = Math.max(
        0,
        ...(act.blinks ?? []).map((when) =>
          bump(t, when - BLINK_SECONDS / 2, when + BLINK_SECONDS / 2),
        ),
      )
      return {
        yaw,
        pitch: carried(act.pitch ? valueAt(act.pitch, t) : rest.pitch, from.pitch),
        roll: carried(act.roll ? valueAt(act.roll, t) : clamp(-speed * 0.09, -5, 5), from.roll),
        hop: carried(11 * height, from.hop),
        squash: carried(1 - gathering + 0.05 * height, from.squash),
        lids: carried(1 - 0.94 * blink, from.lids),
        look: carried(
          act.look ? valueAt(act.look, t) * toward : rest.look + clamp(speed * 0.05, -0.8, 0.5),
          from.look,
        ),
        glass: carried(rest.glass, from.glass),
      }
    },
  }
}

export function enteringPlay(
  state: MascotState,
  from: Pose,
  side: TerminalSide,
  grounded = false,
): Play {
  const { hop, ...onTheGround } = ENTERING[state]
  const act = hop && !grounded ? { ...onTheGround, hop } : onTheGround
  return playAct(act, from, stillPose(state, side), side)
}
