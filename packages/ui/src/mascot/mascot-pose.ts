import type { MascotState } from '@dck/core'

// How the head is held at one moment
export interface Pose {
  // The turn in degrees: 0 looks at the user, negative at the user's left
  readonly yaw: number
  // Down, in the art's units
  readonly pitch: number
  // The tilt in degrees
  readonly roll: number
  // Up, in the art's units
  readonly hop: number
  // The height's share of itself while it lands or gathers for a hop
  readonly squash: number
  // How open the eyes are
  readonly lids: number
  // Where the eyes' highlight sits, from -1 to 1 across the eye
  readonly look: number
  // The share of the visor the glass covers
  readonly glass: number
}

const FRONT: Pose = { yaw: 0, pitch: 0, roll: 0, hop: 0, squash: 1, lids: 1, look: 0.32, glass: 0 }

// Which side of the mascot the terminal is on, as the user sees it
export type TerminalSide = 'left' | 'right'
export const sign = (side: TerminalSide) => (side === 'left' ? 1 : -1)

// The pose each state rests in. The glass is down while it works and stops above the quiet face's eyes, so
// they keep their contrast
const STILL: Readonly<Record<MascotState, Pose>> = {
  working: { ...FRONT, yaw: -30, look: -0.25, glass: 1 },
  'needs-you': FRONT,
  'your-turn': FRONT,
  done: FRONT,
  quiet: { ...FRONT, pitch: 1.6, glass: 0.4 },
  command: FRONT,
  shell: FRONT,
}

export function stillPose(state: MascotState, side: TerminalSide = 'left'): Pose {
  const pose = STILL[state]
  // Only a head turned to the terminal has a side
  return pose.yaw === 0
    ? pose
    : { ...pose, yaw: pose.yaw * sign(side), look: pose.look * sign(side) }
}
