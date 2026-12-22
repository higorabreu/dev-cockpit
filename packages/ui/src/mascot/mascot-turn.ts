// The helmet as a volume seen from the front, in the art's units. A feature sits on the shell at an angle (0 is
// the front, in radians) and a height; a turn carries it around, and what passes the edge hides behind the shell

export type Point = readonly [number, number]

export const CENTER = 50
export const HALF_WIDTH = 34.5
// The helmet is deeper than it is wide, and turns around a neck that stands behind its middle
export const DEPTH = 1.13
const NECK = 3.2
const QUARTER = Math.PI / 2

export const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value))

export const radians = (degrees: number) => (degrees * Math.PI) / 180

// Half the shell's width at a height: a dome down to 50, straight sides, and the curve in toward the neck
export function halfWidth(y: number): number {
  if (y < 50) return HALF_WIDTH * Math.max(0, 1 - ((50 - y) / 33) ** 2.15) ** (1 / 2.05)
  if (y > 68) return HALF_WIDTH - 11 * (1 - Math.sqrt(Math.max(0, 1 - ((y - 68) / 11) ** 2)))
  return HALF_WIDTH
}

export function turnTo(degrees: number) {
  const sin = Math.sin(radians(degrees))
  const cos = Math.cos(radians(degrees))
  // Seen turned, the oval shell is a wider one with its features moved around it by this angle
  const lean = Math.atan2(DEPTH * sin, cos)
  const reach = Math.hypot(DEPTH * sin, cos)
  const center = CENTER - NECK * sin
  return {
    sin,
    cos,
    lean,
    // How much wider than from the front the shell looks
    reach,
    center,
    // 1 faces the user, 0 is the shell's edge, below it the back
    facing: (angle: number) => Math.cos(angle + lean),
    across: (angle: number, y: number, depth = 1) =>
      center + halfWidth(y) * depth * reach * Math.sin(clamp(angle + lean, -QUARTER, QUARTER)),
    // A point off the shell: to the right, down and toward the user, then the same three once turned
    place: (x: number, y: number, z: number) =>
      [CENTER + x * cos + (z - NECK) * sin, y, (z - NECK) * cos - x * sin] as const,
  }
}

export type Turn = ReturnType<typeof turnTo>

const at = ([x, y]: Point) => `${x.toFixed(2)} ${y.toFixed(2)}`

export const line = (points: readonly Point[]) =>
  points.length > 1 ? `M${points.map(at).join('L')}` : ''

export const shape = (points: readonly Point[]) => `${line(points)}Z`

// A straight segment is its end; a curve is its two controls and its end
export type Segment = Point | readonly [number, number, number, number, number, number]

// An outline drawn on the front view as points fixed to the shell: [angle, height]
export function onShell(start: Point, segments: readonly Segment[]): readonly Point[] {
  const points: Point[] = []
  let [x0, y0] = start
  for (const segment of segments) {
    const curve = segment.length === 6
    const [x3, y3] = curve ? ([segment[4], segment[5]] as const) : segment
    const [x1, y1, x2, y2] = curve ? segment : [x0, y0, x3, y3]
    const steps = curve ? 10 : 4
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps
      const bend = (a: number, b: number, c: number, d: number) =>
        (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d
      const y = bend(y0, y1, y2, y3)
      const across = (bend(x0, x1, x2, x3) - CENTER) / halfWidth(y)
      points.push([Math.asin(clamp(across, -1, 1)), y])
    }
    x0 = x3
    y0 = y3
  }
  return points
}

export const turned = (points: readonly Point[], turn: Turn): readonly Point[] =>
  points.map(([angle, y]) => [turn.across(angle, y), y])
