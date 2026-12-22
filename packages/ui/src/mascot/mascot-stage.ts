// One clock for every mascot on screen. It runs only while one of them moves, waits on a single timer while
// they all rest, and is stopped while nothing may move or nothing can be seen

export interface StageDependencies {
  now(): number
  // From 0 up to 1: what makes the gestures and their rests differ
  random(): number
  // The next picture, at most about 30 a second
  frame(task: () => void): () => void
  after(milliseconds: number, task: () => void): () => void
  // Whether something may move at all: the window is shown and the system allows motion
  mayMove(): boolean
  onMayMove(listener: () => void): void
  // Tells when an element comes into view and when it leaves it
  watch(element: Element, seen: (visible: boolean) => void): void
}

export interface Performer {
  // Draws itself at a time and tells when it has to be drawn again: at or before `now` for the next picture,
  // later for a rest, never for Infinity
  draw(now: number): number
  moves(): boolean
  // The pose it rests in, at once
  rest(): void
}

export function createStage(deps: StageDependencies) {
  const seen = new Set<Performer>()
  let cancel: (() => void) | undefined

  function run() {
    cancel?.()
    cancel = undefined
    if (!deps.mayMove()) return
    const now = deps.now()
    let next = Number.POSITIVE_INFINITY
    for (const performer of seen) next = Math.min(next, performer.draw(now))
    if (next <= now) cancel = deps.frame(run)
    else if (next < Number.POSITIVE_INFINITY) cancel = deps.after(next - now, run)
  }

  deps.onMayMove(() => {
    if (!deps.mayMove()) for (const performer of seen) performer.rest()
    run()
  })

  return {
    now: deps.now,
    random: deps.random,
    othersMove: (performer: Performer) =>
      [...seen].some((other) => other !== performer && other.moves()),
    // Whether what this one does now would be seen moving
    plays: (performer: Performer) => seen.has(performer) && deps.mayMove(),
    enter(element: Element, performer: Performer, appears: () => void) {
      deps.watch(element, (visible) => {
        if (visible === seen.has(performer)) return
        if (visible) {
          seen.add(performer)
          appears()
        } else {
          seen.delete(performer)
          performer.rest()
        }
        run()
      })
    },
    // Something changed: draws now and sets the clock again
    wake: run,
  }
}

export type Stage = ReturnType<typeof createStage>

// Just under two pictures of a 60 Hz screen: the frame asked for after it is the second one
const FRAME_MS = 30

export function browserStage(): StageDependencies {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const watched = new WeakMap<Element, (visible: boolean) => void>()
  // A panel closed to no width still touches the window's edge, which counts as in view without a threshold
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) watched.get(entry.target)?.(entry.isIntersecting)
    },
    { threshold: 0.01 },
  )
  return {
    now: () => performance.now(),
    random: Math.random,
    frame(task) {
      let frame = 0
      const timer = setTimeout(() => {
        frame = requestAnimationFrame(task)
      }, FRAME_MS)
      return () => {
        clearTimeout(timer)
        cancelAnimationFrame(frame)
      }
    },
    after(milliseconds, task) {
      const timer = setTimeout(task, milliseconds)
      return () => clearTimeout(timer)
    },
    mayMove: () => !document.hidden && !reduced.matches,
    onMayMove(listener) {
      document.addEventListener('visibilitychange', listener)
      reduced.addEventListener('change', listener)
    },
    watch(element, seen) {
      watched.set(element, seen)
      observer.observe(element)
    },
  }
}
