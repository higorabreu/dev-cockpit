import type { MascotState } from '@dck/core'
import { enteringPlay, type Play } from './mascot-acting.ts'
import { mascotDrawing } from './mascot-art.ts'
import { faceColor, faceMarkup } from './mascot-face.ts'
import { createGestures } from './mascot-gestures.ts'
import { type Pose, sign, stillPose, type TerminalSide } from './mascot-pose.ts'
import type { Performer, Stage } from './mascot-stage.ts'

// Where the head looks before it turns to the user when it comes into view, and up to how much later it does,
// so several that come up together do not turn as one
const AWAY_YAW = -44
const STAGGER_MS = 300
// How long a gesture waits when another mascot is moving
const TURN_WAIT = { low: 800, spread: 2000 }

export interface MascotOptions {
  // The side of the mascot the terminal is on; the side panel's is at its left
  readonly terminal?: TerminalSide
  // Turns to its state's pose when it comes into view, instead of being in it from the start
  readonly arrives?: boolean
  // Never hops: something cuts what is drawn above it
  readonly grounded?: boolean
}

export interface Actor extends Performer {
  become(state: MascotState): void
}

interface Part {
  readonly name: string
  readonly element: Element
  readonly values: Record<string, string>
}

const movingNames = Object.keys(mascotDrawing(stillPose('shell')))
const movingParts = (svg: SVGSVGElement): readonly Part[] =>
  movingNames.flatMap((name) =>
    [...svg.querySelectorAll(`.${name}`)].map((element) => ({ name, element, values: {} })),
  )

// What one mascot does on the stage: the act of a new state, then its rests and the gestures between them
export function createActor(stage: Stage, svg: SVGSVGElement, options: MascotOptions): Actor {
  const side = options.terminal ?? 'left'
  let state = svg.dataset.state as MascotState
  let since = stage.now()
  let gestures = createGestures(state, side, stage.random)
  let pose = stillPose(state, side)
  let playing: { readonly play: Play; readonly start: number } | undefined
  let gestureAt: number | undefined
  // With the values they already have: writing one again would paint it again
  let parts = movingParts(svg)

  function take(next: Pose) {
    pose = next
    const drawing = mascotDrawing(pose)
    for (const part of parts) {
      for (const [name, value] of Object.entries(drawing[part.name] ?? {})) {
        if (part.values[name] === value) continue
        part.values[name] = value
        part.element.setAttribute(name, value)
      }
    }
  }

  const actor: Actor = {
    become(next) {
      state = next
      since = stage.now()
      gestures = createGestures(state, side, stage.random)
      gestureAt = undefined
      const face = svg.querySelector('.mface')
      if (face) face.innerHTML = faceMarkup(state)
      parts = movingParts(svg)
      svg.querySelector('.mtint')?.setAttribute('fill', faceColor[state])
      if (!stage.plays(actor)) return actor.rest()
      playing = { play: enteringPlay(state, pose, side, options.grounded), start: since }
      stage.wake()
    },
    draw(now) {
      if (playing) {
        const seconds = (now - playing.start) / 1000
        if (seconds < playing.play.seconds) {
          take(playing.play.at(Math.max(0, seconds)))
          return now
        }
        actor.rest()
      }
      const pause = gestureAt === undefined ? gestures.pauseMs(now - since) : 0
      if (pause === undefined) return Number.POSITIVE_INFINITY
      gestureAt ??= now + pause
      if (now < gestureAt) return gestureAt
      if (stage.othersMove(actor)) {
        gestureAt = now + TURN_WAIT.low + stage.random() * TURN_WAIT.spread
        return gestureAt
      }
      gestureAt = undefined
      playing = { play: gestures.next().play, start: now }
      return now
    },
    moves: () => playing !== undefined,
    rest() {
      playing = undefined
      gestureAt = undefined
      take(stillPose(state, side))
    },
  }

  stage.enter(svg, actor, () => {
    if (!options.arrives || !stage.plays(actor)) return
    take({ ...pose, yaw: AWAY_YAW * sign(side) })
    const start = stage.now() + stage.random() * STAGGER_MS
    playing = { play: enteringPlay(state, pose, side, options.grounded), start }
  })
  return actor
}
