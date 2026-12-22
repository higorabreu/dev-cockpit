import {
  CENTER,
  clamp,
  DEPTH,
  HALF_WIDTH,
  halfWidth,
  line,
  onShell,
  type Point,
  radians,
  shape,
  type Turn,
  turned,
  turnTo,
} from './mascot-turn.ts'

const VISOR = onShell(
  [25, 46],
  [
    [25, 42, 27.4, 39.8, 31.4, 39.4],
    [44, 38.2, 56, 38.2, 68.6, 39.4],
    [72.6, 39.8, 75, 42, 75, 46],
    [74.4, 61.6],
    [74, 69.6, 69.4, 74.6, 61.4, 74.6],
    [38.6, 74.6],
    [30.6, 74.6, 26, 69.6, 25.6, 61.6],
    [25, 46],
  ],
)
// The glass comes down from its top edge and closes over the whole visor
const GLASS_TOP = 38.4
export const GLASS_HEIGHT = 37
const HOUSING = onShell(
  [23.6, 40],
  [
    [23.2, 31.6, 31.4, 27, 50, 27],
    [68.6, 27, 76.8, 31.6, 76.4, 40],
    [76.3, 41.8, 74.8, 42.4, 72.8, 42.1],
    [58, 40.2, 42, 40.2, 27.2, 42.1],
    [25.2, 42.4, 23.7, 41.8, 23.6, 40],
  ],
)
const DOME_STEPS = 26
const HEM_STEPS = 60
const HEM_CORNER = 10

// The lower edge: high under the face, down over the ears, level at the neck
function hem(angle: number): number {
  const away = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)))
  const ease = (from: number, to: number) =>
    (1 - Math.cos(clamp((away - radians(from)) / radians(to - from), 0, 1) * Math.PI)) / 2
  return 71 + 8 * ease(38, 66) - 3.4 * ease(112, 146)
}

// The shell's outline, and from it the side away from the light
function shell({ center, reach, lean }: Turn) {
  const width = HALF_WIDTH * reach
  const dome = Array.from({ length: DOME_STEPS + 1 }, (_, step) => {
    const y = 17 + (1 - Math.cos(((step / DOME_STEPS) * Math.PI) / 2)) * 43
    return [halfWidth(y) * reach, y] as const
  })
  const bottom = Array.from({ length: HEM_STEPS + 1 }, (_, step): Point => {
    const across = -Math.cos((step / HEM_STEPS) * Math.PI)
    const corner = Math.max(0, (Math.abs(across) * width - (width - HEM_CORNER)) / HEM_CORNER)
    const y = hem(Math.asin(across) - lean) - HEM_CORNER * (1 - Math.sqrt(1 - corner ** 2))
    return [center + width * across, y]
  })
  const right = dome.map(([half, y]): Point => [center + half, y]).reverse()
  const shadeEdge = (y: number) => center + halfWidth(Math.min(y, 68)) * reach * 0.84
  const outer = [...bottom.filter(([x, y]) => x >= shadeEdge(y)), ...right]
  return {
    outline: shape([...dome.map(([half, y]): Point => [center - half, y]), ...bottom, ...right]),
    shade: shape([...outer, ...dome.map(([, y]): Point => [shadeEdge(y), y]), [shadeEdge(76), 76]]),
  }
}

const CUP_Y = 59.5
const CUP_HALF_HEIGHT = 10.6

function pill(x: number, halfWidthOf: number, halfHeight: number, corner: number): string {
  const [left, right] = [x - halfWidthOf, x + halfWidthOf]
  const [top, bottom] = [CUP_Y - halfHeight, CUP_Y + halfHeight]
  const n = (value: number) => value.toFixed(2)
  return (
    `M${n(left + corner)} ${n(top)}H${n(right - corner)}Q${n(right)} ${n(top)} ${n(right)} ${n(top + corner)}` +
    `V${n(bottom - corner)}Q${n(right)} ${n(bottom)} ${n(right - corner)} ${n(bottom)}` +
    `H${n(left + corner)}Q${n(left)} ${n(bottom)} ${n(left)} ${n(bottom - corner)}` +
    `V${n(top + corner)}Q${n(left)} ${n(top)} ${n(left + corner)} ${n(top)}Z`
  )
}

// An ear cup is a disc standing on the side: thin from the front, round once the head has turned
function cup(turn: Turn, side: -1 | 1) {
  const near = -side * turn.sin
  const [x] = turn.place(side * (HALF_WIDTH - 1.2), CUP_Y, 1)
  const flat = 7.4 * Math.abs(turn.sin)
  const half = flat + 2.7 * Math.abs(turn.cos)
  const pad = flat * 0.62
  return {
    near: near > 0.02,
    body: pill(x, half, CUP_HALF_HEIGHT, Math.min(half, 6.5)),
    pad:
      near > 0.12
        ? pill(x + side * turn.cos * 2.4, pad, CUP_HALF_HEIGHT * 0.62, Math.min(pad, 4.6))
        : '',
  }
}

const BOOM_STEPS = 18
const BOOM = [
  [-HALF_WIDTH - 0.5, 68, 1],
  [-HALF_WIDTH * 1.02, 81.5, HALF_WIDTH * 0.8],
  [-6, 78.4, HALF_WIDTH * DEPTH + 1.5],
] as const

// The microphone: an arm from the left ear to the mouth, split where it passes behind the shell
function microphone(turn: Turn) {
  const [ear, bend, mouth] = BOOM
  const arm = Array.from({ length: BOOM_STEPS + 1 }, (_, step) => {
    const t = step / BOOM_STEPS
    const on = (axis: 0 | 1 | 2) =>
      (1 - t) ** 2 * ear[axis] + 2 * t * (1 - t) * bend[axis] + t ** 2 * mouth[axis]
    return turn.place(on(0), on(1), on(2))
  })
  const drawn = (points: typeof arm) => line(points.map(([x, y]) => [x, y]))
  const [from, , depth] = turn.place(...mouth)
  const [to] = turn.place(1.5, 78.4, HALF_WIDTH * DEPTH + 1)
  const middle = (from + to) / 2
  // Its round ends add to the length, and one looking straight at the user is still a dot
  const half = Math.max(0.01, Math.abs(to - from) / 2 - 0.4)
  const tip = line([
    [middle - half, mouth[1]],
    [middle + half, mouth[1]],
  ])
  return {
    armBehind: drawn(arm.filter(([, , z]) => z < -2)),
    armFront: drawn(arm.filter(([, , z]) => z >= -4)),
    tipBehind: depth < 0 ? tip : '',
    tipFront: depth < 0 ? '' : tip,
  }
}

const box = (x: number, y: number, half: number, height: number) =>
  `M${(x - half).toFixed(2)} ${y}h${(half * 2).toFixed(2)}v${height}h${(-half * 2).toFixed(2)}Z`

// Two vents at the neck, drawn with round joins
const vents = (turn: Turn) =>
  [-0.2, 0.2]
    .map((offset) => ({ angle: Math.PI + offset, facing: turn.facing(Math.PI + offset) }))
    .filter(({ facing }) => facing > 0.35)
    .map(({ angle, facing }) =>
      box(
        turn.center + HALF_WIDTH * turn.reach * Math.sin(turn.lean + angle),
        67.9,
        2.2 * facing,
        0.8,
      ),
    )
    .join('')

// The light stays where it is while the head turns under it
function highlight({ center, reach }: Turn) {
  const x = (front: number) => (center + (front - CENTER) * reach).toFixed(2)
  return `M${x(22.8)} 39C${x(24.8)} 30.4 ${x(32)} 24.6 ${x(41.5)} 23.2`
}

// The light's two slanted reflections nearly stay where they are, so they slide on the glass as the head turns
function reflection(turn: Turn, from: number, to: number) {
  const x = (angle: number, y: number) => {
    const across = angle + (56 - y) * 0.012 - turn.lean * 0.35
    return turn.center + HALF_WIDTH * turn.reach * Math.sin(clamp(across, -1.57, 1.57))
  }
  return shape([
    [x(from, 34), 34],
    [x(to, 34), 34],
    [x(to, 78), 78],
    [x(from, 78), 78],
  ])
}

// Where a part of the face sits: across the visor, a little under its surface, narrower as it turns away
function facePart(turn: Turn, x: number) {
  const angle = Math.asin(((x - 60) * 1.06) / (HALF_WIDTH * 0.92))
  return { x: turn.across(angle, 56, 0.92), facing: turn.facing(angle) }
}

function shapesAt(degrees: number) {
  const turn = turnTo(degrees)
  const cups = [cup(turn, -1), cup(turn, 1)]
  const bodies = (near: boolean) =>
    cups
      .filter((each) => each.near === near)
      .map((each) => each.body)
      .join('')
  const visor = turned(VISOR, turn)
  const across = visor.map(([x]) => x)
  // Past the shell's edge the visor is a sliver of nothing
  const open = Math.max(...across) - Math.min(...across) > 2.4
  const { outline, shade } = shell(turn)
  const knob = 3.5 * turn.facing(0)
  return {
    outline,
    shade,
    highlight: highlight(turn),
    cupsBehind: bodies(false),
    cupsFront: bodies(true),
    pads: cups.map((each) => each.pad).join(''),
    ...microphone(turn),
    vents: vents(turn),
    housing: open ? shape(turned(HOUSING, turn)) : '',
    knob: knob > 0.2 ? box(turn.across(0, 32), 31, Math.max(0.01, knob - 1.6), 1.8) : '',
    visor: open ? shape(visor) : '',
    // The visor cut at the glass's lower edge
    glass(share: number) {
      if (!open || share < 0.02) return ''
      const edge = GLASS_TOP + share * GLASS_HEIGHT
      return shape(
        turned(
          VISOR.map(([angle, y]) => [angle, Math.min(y, edge)]),
          turn,
        ),
      )
    },
    wideShine: reflection(turn, -0.42, -0.1),
    thinShine: reflection(turn, 0.02, 0.12),
    // How much the head's nod moves the visor: none at the edge and behind
    front: Math.max(0, turn.facing(0)),
    face: { left: facePart(turn, 52), right: facePart(turn, 68), mouth: facePart(turn, 60) },
  }
}

export type Shapes = ReturnType<typeof shapesAt>

const known = new Map<number, Shapes>()

// A turn passes the same angles again and again, so each whole degree is worked out once. A degree moves the
// face by a third of a pixel at the size of the list
export function mascotShapes(yaw: number): Shapes {
  const degrees = ((Math.round(yaw) % 360) + 360) % 360
  let shapes = known.get(degrees)
  if (!shapes) {
    shapes = shapesAt(degrees)
    known.set(degrees, shapes)
  }
  return shapes
}
