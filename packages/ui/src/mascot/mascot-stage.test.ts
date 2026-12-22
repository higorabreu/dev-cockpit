// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { createMascots } from './mascot.ts'
import type { MascotOptions } from './mascot-actor.ts'
import { createStage } from './mascot-stage.ts'

const FRAME_MS = 33
const LONGER_THAN_ANY_ACT = 4000
const LONGER_THAN_ANY_REST = 16_500
const TEN_MINUTES = 600_000

// A clock moved by hand, with the page's facts as switches: what is asked for next is one task at most, which
// is what "one shared loop" means
function setup() {
  let now = 0
  let mayMove = true
  let changed = () => {}
  let pictures = 0
  // A generator with a seed: the same chances on every run
  let chance = 11
  const pending = new Set<{ readonly at: number; readonly task: () => void }>()
  const watched = new Map<Element, (visible: boolean) => void>()
  const later = (at: number, task: () => void) => {
    const entry = { at, task }
    pending.add(entry)
    return () => pending.delete(entry)
  }
  const stage = createStage({
    now: () => now,
    random: () => {
      chance = (chance * 1_664_525 + 1_013_904_223) % 2 ** 32
      return chance / 2 ** 32
    },
    frame: (task) =>
      later(now + FRAME_MS, () => {
        pictures += 1
        task()
      }) as unknown as () => void,
    after: (milliseconds, task) => later(now + milliseconds, task) as unknown as () => void,
    mayMove: () => mayMove,
    onMayMove: (listener) => {
      changed = listener
    },
    watch: (element, seen) => watched.set(element, seen),
  })
  const mascots = createMascots(stage)
  return {
    mascots,
    pending,
    see: (svg: Element, visible: boolean) => watched.get(svg)?.(visible),
    // Created and in view, as a row of the open panel
    shown(state: Parameters<typeof mascots.create>[0], options?: MascotOptions) {
      const svg = mascots.create(state, 'white', options)
      watched.get(svg)?.(true)
      return svg
    },
    allowMotion(allowed: boolean) {
      mayMove = allowed
      changed()
    },
    // How many pictures were drawn while the time passed
    pass(milliseconds: number) {
      const before = pictures
      const end = now + milliseconds
      for (;;) {
        const [next] = [...pending].sort((a, b) => a.at - b.at)
        if (!next || next.at > end) break
        now = next.at
        pending.delete(next)
        next.task()
      }
      now = end
      return pictures - before
    },
  }
}

// Every part with its attributes, whatever order they were written in and without the clip's own number
const drawn = (svg: Element) =>
  [...svg.querySelectorAll('*')].map((part) =>
    [...part.attributes]
      .map(({ name, value }) => `${name}=${value.replace(/mclip-\d+/, 'mclip')}`)
      .sort()
      .join(' '),
  )
// A cheap look at the pose, for a test that takes thousands: the head, its turn and the eyes
function poseOf(svg: Element): () => string {
  const parts = ['.mhead', '.mlid', '.mlook'].map((name) => svg.querySelector(name))
  return () => [outline(svg), ...parts.map((part) => part?.getAttribute('transform'))].join()
}
const outline = (svg: Element) => svg.querySelector('.mhelmet')?.getAttribute('d')

describe('mascot motion', () => {
  it('should ask for nothing when every mascot rests', () => {
    const { shown, pending, pass } = setup()

    for (const state of ['your-turn', 'done', 'quiet', 'command', 'shell'] as const) shown(state)
    const pictures = pass(TEN_MINUTES)

    expect(pictures).toBe(0)
    expect(pending.size).toBe(0)
  })

  it.each(['your-turn', 'done', 'quiet', 'command', 'shell'] as const)(
    'should turn, then rest in the pose of a new mascot and stop the clock when the state becomes %s',
    (state) => {
      // Arrange
      const { mascots, shown, pass, pending } = setup()
      const svg = shown('working')

      // Act
      mascots.setState(svg, state)
      const turning = pass(LONGER_THAN_ANY_ACT)
      const resting = pass(LONGER_THAN_ANY_REST)

      // Assert
      expect(turning).toBeGreaterThan(5)
      expect(resting).toBe(0)
      expect(pending.size).toBe(0)
      expect(drawn(svg)).toEqual(drawn(mascots.create(state, 'white')))
    },
  )

  it('should wait on one timer between gestures when an agent works', () => {
    // Arrange
    const { shown, pass, pending } = setup()
    const svg = shown('working')
    const still = drawn(svg)

    // Act
    const resting = pass(5900)
    const waiting = pending.size
    const during = drawn(svg)
    const gesturing = pass(LONGER_THAN_ANY_REST)

    // Assert
    expect(resting).toBe(0)
    expect(waiting).toBe(1)
    expect(during).toEqual(still)
    expect(gesturing).toBeGreaterThan(5)
  })

  it('should move well under a fifth of the time when an agent works for long', () => {
    const { shown, pass } = setup()
    shown('working')

    const pictures = pass(TEN_MINUTES)

    expect(pictures * FRAME_MS).toBeGreaterThan(TEN_MINUTES * 0.02)
    expect(pictures * FRAME_MS).toBeLessThan(TEN_MINUTES * 0.15)
  })

  it('should never move two mascots at once when several agents work', () => {
    // Arrange
    const { shown, pass } = setup()
    const poses = Array.from({ length: 4 }, () => poseOf(shown('working')))
    const still = poses[0]?.()
    const moved = new Set<number>()
    let together = 0

    // Act
    for (let time = 0; time < TEN_MINUTES / 5; time += 100) {
      pass(100)
      const moving = poses.flatMap((pose, index) => (pose() === still ? [] : [index]))
      for (const index of moving) moved.add(index)
      if (moving.length > 1) together += 1
    }

    // Assert
    expect(moved.size).toBe(4)
    expect(together).toBe(0)
  })

  it('should remind the user once and then rest for good when an agent keeps waiting', () => {
    const { mascots, shown, pass, pending } = setup()
    const svg = shown('needs-you')

    const reminding = pass(80_000)
    const after = pass(TEN_MINUTES)

    expect(reminding).toBeGreaterThan(5)
    expect(after).toBe(0)
    expect(pending.size).toBe(0)
    expect(drawn(svg)).toEqual(drawn(mascots.create('needs-you', 'white')))
  })

  it('should share one clock when several mascots turn at once', () => {
    // Arrange
    const { mascots, shown, pending, pass } = setup()
    const several = Array.from({ length: 5 }, () => shown('working'))

    // Act
    for (const svg of several) mascots.setState(svg, 'done')
    const asked = pending.size
    const pictures = pass(1000)

    // Assert
    expect(asked).toBe(1)
    expect(pictures).toBeLessThanOrEqual(Math.ceil(1000 / FRAME_MS))
  })

  it('should go on from the pose it is in when the state changes in the middle of a turn', () => {
    // Arrange
    const { mascots, shown, pass } = setup()
    const svg = shown('working')
    mascots.setState(svg, 'done')
    pass(700)
    const parts = ['.mhead', '.mfront', '.mhelmet', '.mvisor', '.mcup-front', '.marm-front']
    const held = () =>
      parts.map((part) => {
        const element = svg.querySelector(part)
        return element?.getAttribute('d') ?? element?.getAttribute('transform')
      })
    const caught = held()

    // Act
    mascots.setState(svg, 'needs-you')

    // Assert
    expect(held()).toEqual(caught)
    expect(outline(svg)).not.toBe(outline(mascots.create('needs-you', 'white')))
  })

  it('should show the still pose at once and draw nothing more when it goes out of view', () => {
    // Arrange
    const { mascots, shown, see, pass, pending } = setup()
    const svg = shown('working')
    mascots.setState(svg, 'done')
    pass(700)

    // Act
    see(svg, false)
    const pictures = pass(LONGER_THAN_ANY_REST)

    // Assert
    expect(pictures).toBe(0)
    expect(pending.size).toBe(0)
    expect(drawn(svg)).toEqual(drawn(mascots.create('done', 'white')))
  })

  it('should take the new pose without moving when the state changes out of view', () => {
    const { mascots, pending } = setup()
    const svg = mascots.create('working', 'white')

    mascots.setState(svg, 'needs-you')

    expect(pending.size).toBe(0)
    expect(drawn(svg)).toEqual(drawn(mascots.create('needs-you', 'white')))
  })

  it('should stop at the still pose when the window hides or the system asks for reduced motion', () => {
    // Arrange
    const { mascots, shown, allowMotion, pass, pending } = setup()
    const svg = shown('your-turn')
    mascots.setState(svg, 'working')
    pass(300)

    // Act
    allowMotion(false)
    const pictures = pass(60_000)

    // Assert
    expect(pictures).toBe(0)
    expect(pending.size).toBe(0)
    expect(drawn(svg)).toEqual(drawn(mascots.create('working', 'white')))
  })

  it('should show each new pose at once when the system asks for reduced motion', () => {
    const { mascots, shown, allowMotion, pending } = setup()
    allowMotion(false)
    const svg = shown('working')

    mascots.setState(svg, 'done')

    expect(pending.size).toBe(0)
    expect(drawn(svg)).toEqual(drawn(mascots.create('done', 'white')))
  })

  it('should make gestures again when the window shows again', () => {
    const { shown, allowMotion, pass } = setup()
    shown('working')
    allowMotion(false)
    pass(60_000)

    allowMotion(true)

    expect(pass(LONGER_THAN_ANY_REST)).toBeGreaterThan(5)
  })

  it('should turn to the user when it arrives and only then rest', () => {
    // Arrange
    const { mascots, shown, pass } = setup()
    const still = drawn(mascots.create('needs-you', 'white'))

    // Act
    const svg = shown('needs-you', { arrives: true, terminal: 'right' })
    const arriving = drawn(svg)
    pass(LONGER_THAN_ANY_ACT)

    // Assert
    expect(arriving).not.toEqual(still)
    expect(drawn(svg)).toEqual(still)
  })
})
