import type {
  Cancel,
  Clock,
  DockWindow,
  Point,
  Rectangle,
  Scheduler,
  Screen,
} from '../ports/index.ts'

export interface DockOptions {
  readonly screen: Screen
  readonly window: DockWindow
  readonly scheduler: Scheduler
  // Fraction of the usable height; a function lets it change while the window is open
  readonly heightRatio?: number | (() => number)
  // Without it every toggle request counts; with it a repeat right after one is ignored
  readonly clock?: Clock
  // The lowest fraction of the work area a drag of the bottom edge can leave
  readonly minRatio?: number
  // Told before the window moves, so the page is laid out for the card by the time it shows
  readonly onPeek?: (change: PeekChange) => void
  // Native Wayland ignores a requested position and puts a new window where it likes, a full-width one at the
  // left edge: the card's window takes the whole width there, clear around the card
  readonly systemPlaces?: boolean
  // Native Wayland may refuse a visible window the focus and leave it behind the others; mapping it again
  // brings it forward. Off elsewhere: X11 can keep it in front, and on macOS hiding the window hides the app
  readonly remapsWhenRefused?: boolean
  // Told once the window was asked for by something other than its own key, such as a notification's click:
  // the desktop may still hand the focus to another window
  readonly onBroughtForward?: () => void
}

// The card shows a slice of the page, whose terminal takes the card's width and keeps the docked height
export type PeekChange =
  | {
      readonly kind: 'opened'
      // The card in its window: as wide as the window, or centered in it
      readonly card: { readonly left: number; readonly width: number }
      readonly window: { readonly width: number; readonly height: number }
      readonly docked: { readonly width: number; readonly height: number }
    }
  // The whole window takes the card's place
  | { readonly kind: 'expanded' }
  | { readonly kind: 'closed' }
  // The window was already there, whole: nothing to open, only the tab that waits to bring forward
  | { readonly kind: 'whole' }

// Wide enough for an agent's lines, tall enough for a question with its options. The height counts the
// room over the card, where the mascots look out, and the gap that keeps it off the screen's edge
export const PEEK_SIZE = { width: 800, height: 352 } as const

export interface DockController {
  toggle(): void
  show(point?: Point): void
  // Brings a visible window forward where it is, or shows a hidden one. Unlike show it asks for the focus
  // first, and maps a visible window again only when that is refused
  present(): void
  hide(): void
  // Shows a small card in the window's place, or puts it away
  peek(): void
  isPeeking(): boolean
  // Switches full height. Leaving it, or pressing it at an anchored height of 100% that looks the same, lands
  // on half the screen when the anchored height is 100%, and returns that fraction for the caller to save
  toggleFullHeight(): number | undefined
  // Reapplies the current position and size, for example after the height changes in settings
  refresh(): void
  isFullHeight(): boolean
  // Whether the window takes the whole height of the screen: at full height or with an anchored height of
  // 100%. The window lays out for the whole screen then, the tab bar on top
  fillsHeight(): boolean
  // The bottom edge dragged to `height` pixels: the window follows at once and leaves full height. Returns
  // the fraction of the work area it takes
  resizeTo(height: number): number
  // The end of a drag: kept, it returns the fraction to save, or nothing when released at 100%, which turns
  // full height on and leaves the anchored height as it was; dropped, the window goes back to how it was
  endResize(keep: boolean): number | undefined
}

const REAPPLY_DELAY_MS = 250
// A window shows its last frame until the page draws another: told by onPeek, the page empties itself first,
// so no frame of the whole window shows in the card's place, nor the other way around
const PEEK_CLEAR_MS = 40
// A granted focus arrives within 25 ms (GNOME 46, Wayland and X11)
const FOCUS_WAIT_MS = 150
// A held key or a shortcut delivered twice would hide the window and show it again at once
const TOGGLE_REPEAT_MS = 300

// Distance in pixels at which a dragged edge settles on half or the whole of the work area
const SNAP_PX = 12
const SNAP_RATIOS = [0.5, 1] as const
// Where leaving full height lands when the anchored height is the whole screen, which would change nothing
const LEAVE_RATIO = 0.5

// The fraction of the work area a dragged edge stands for: within the limits and snapped. Kept to a
// thousandth, under a pixel on any screen, so the edge follows the pointer and does not jump on release
export function dragRatio(workAreaHeight: number, height: number, minRatio: number): number {
  const clamped = Math.min(Math.max(height, workAreaHeight * minRatio), workAreaHeight)
  const snap = SNAP_RATIOS.find((ratio) => Math.abs(clamped - workAreaHeight * ratio) <= SNAP_PX)
  return snap ?? Math.round((clamped / workAreaHeight) * 1000) / 1000
}

// Steps tried around a height, nearest first and the shorter one first, until one is whole device pixels
const DEVICE_STEPS = [0, -1, 1, -2, 2, -3, 3, -4, 4]

// The height nearest `height` that is a whole number of device pixels at `scale`, never past `limit`. At
// 125% a window of 557 DIPs is 696.25 pixels: the compositor stretches its 697 to fit and every 1px line
// lands across two pixels, more so toward the bottom. A scale with no such height nearby keeps it
export function deviceHeight(height: number, scale: number, limit: number): number {
  const fits = (candidate: number) => {
    const pixels = candidate * scale
    return candidate >= 1 && candidate <= limit && Math.abs(pixels - Math.round(pixels)) < 0.001
  }
  return DEVICE_STEPS.map((step) => height + step).find(fits) ?? height
}

export function dockBounds(
  workArea: Rectangle,
  heightRatio: number,
  fullHeight: boolean,
  scale = 1,
): Rectangle {
  const wanted = Math.round(workArea.height * (fullHeight ? 1 : heightRatio))
  return {
    x: workArea.x,
    y: workArea.y,
    width: workArea.width,
    // The whole work area ends where the system says; only a part of it can move to a whole pixel
    height: wanted >= workArea.height ? wanted : deviceHeight(wanted, scale, workArea.height),
  }
}

// The card centered on the top edge, where the window comes from, in whole device pixels
export function peekBounds(workArea: Rectangle, scale = 1): Rectangle {
  const width = deviceHeight(Math.min(PEEK_SIZE.width, workArea.width), scale, workArea.width)
  const height = deviceHeight(Math.min(PEEK_SIZE.height, workArea.height), scale, workArea.height)
  return {
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y,
    width,
    height,
  }
}

export function createDockController(options: DockOptions): DockController {
  const { screen, window, scheduler } = options
  // While the edge is dragged, the height it is at; the setting changes only when the drag ends
  let dragged: { ratio: number; wasFullHeight: boolean } | undefined
  // The height leaving full height took in place of an anchored 100%, until the caller saves it
  let leftTo: number | undefined
  const ratio = () => {
    if (dragged) return dragged.ratio
    if (leftTo !== undefined) return leftTo
    const value = options.heightRatio
    return typeof value === 'function' ? value() : (value ?? 0.5)
  }
  let fullHeight = false
  let cancelReapply: Cancel | undefined
  let cancelRemap: Cancel | undefined
  // Monitor where the window was shown; reading the window position is unreliable on X11 with several monitors
  let anchor: Point | undefined
  let lastToggleAt: number | undefined
  let peeking = false

  const dockedAt = (point: Point) => {
    const display = screen.displayNearest(point)
    return dockBounds(display.workArea, ratio(), fullHeight, display.scaleFactor)
  }

  const boundsAt = (point: Point) => {
    if (!peeking) return dockedAt(point)
    const { workArea, scaleFactor } = screen.displayNearest(point)
    const card = peekBounds(workArea, scaleFactor)
    return options.systemPlaces ? { ...card, x: workArea.x, width: workArea.width } : card
  }

  // The same press can arrive twice, and a held key repeats
  function repeated(): boolean {
    const now = options.clock?.now()
    const last = lastToggleAt
    if (now !== undefined && last !== undefined && now - last < TOGGLE_REPEAT_MS) return true
    lastToggleAt = now
    return false
  }

  function expand() {
    peeking = false
    options.onPeek?.({ kind: 'expanded' })
    window.focus()
    cancelReapply?.()
    cancelReapply = scheduler.after(PEEK_CLEAR_MS, placeInPlace)
  }

  function show(point: Point = screen.cursorPoint()) {
    if (peeking && window.isVisible()) return expand()
    place(point)
  }

  function place(point: Point) {
    cancelReapply?.()
    cancelRemap?.()
    if (window.isVisible()) window.hide()
    anchor = point
    const bounds = boundsAt(point)
    window.setBounds(bounds)
    window.show()
    // The window manager ignores the requested position before showing when it is the origin (0,0)
    window.setBounds(bounds)
    window.focus()
    cancelReapply = scheduler.after(REAPPLY_DELAY_MS, () => window.setBounds(bounds))
  }

  const here = (): Point => {
    const current = window.bounds()
    return anchor ?? { x: current.x + current.width / 2, y: current.y + current.height / 2 }
  }

  function placeInPlace() {
    cancelReapply?.()
    const bounds = boundsAt(here())
    window.setBounds(bounds)
    // The window manager may move the window afterwards, such as on show
    cancelReapply = scheduler.after(REAPPLY_DELAY_MS, () => window.setBounds(bounds))
  }

  // Without the token of the click or key that asked for it, Wayland refuses the focus (GNOME sends none to an
  // app it does not know)
  function bringForward() {
    window.focus()
    options.onBroughtForward?.()
    if (!options.remapsWhenRefused) return
    cancelRemap?.()
    cancelRemap = scheduler.after(FOCUS_WAIT_MS, () => {
      if (window.isVisible() && !window.isFocused()) place(here())
    })
  }

  function hide() {
    cancelReapply?.()
    cancelRemap?.()
    window.hide()
    if (!peeking) return
    peeking = false
    options.onPeek?.({ kind: 'closed' })
  }

  return {
    show,
    present() {
      if (window.isVisible() && !peeking) return bringForward()
      show()
      options.onBroughtForward?.()
    },
    hide,
    peek() {
      if (repeated()) return
      const visible = window.isVisible()
      if (visible && !peeking) {
        options.onPeek?.({ kind: 'whole' })
        bringForward()
        return
      }
      if (visible && window.isFocused()) return hide()
      if (visible) return bringForward()
      const point = screen.cursorPoint()
      peeking = true
      const { width, height } = dockedAt(point)
      const bounds = boundsAt(point)
      const { workArea, scaleFactor } = screen.displayNearest(point)
      const card = peekBounds(workArea, scaleFactor)
      options.onPeek?.({
        kind: 'opened',
        card: { left: card.x - bounds.x, width: card.width },
        window: { width: bounds.width, height: bounds.height },
        docked: { width, height },
      })
      cancelReapply?.()
      cancelReapply = scheduler.after(PEEK_CLEAR_MS, () => place(point))
    },
    isPeeking: () => peeking,
    toggle() {
      if (repeated()) return
      if (window.isVisible() && window.isFocused() && !peeking) hide()
      else show()
    },
    toggleFullHeight() {
      const anchoredWhole = ratio() >= 1
      const leaving = fullHeight || anchoredWhole
      fullHeight = !leaving
      if (leaving && anchoredWhole) leftTo = LEAVE_RATIO
      placeInPlace()
      return leaving && anchoredWhole ? LEAVE_RATIO : undefined
    },
    refresh() {
      // The saved height replaces the one leaving full height took
      leftTo = undefined
      if (window.isVisible()) placeInPlace()
    },
    isFullHeight: () => fullHeight,
    fillsHeight: () => fullHeight || ratio() >= 1,
    resizeTo(height) {
      // A reapply scheduled by the last show would pull the window back to its old height
      cancelReapply?.()
      const { workArea, scaleFactor } = screen.displayNearest(here())
      const next = dragRatio(workArea.height, height, options.minRatio ?? 0.3)
      dragged = { ratio: next, wasFullHeight: dragged?.wasFullHeight ?? fullHeight }
      fullHeight = false
      window.setBounds(dockBounds(workArea, next, false, scaleFactor))
      return next
    },
    endResize(keep) {
      const ended = dragged
      dragged = undefined
      if (!ended) return undefined
      if (keep && ended.ratio < 1) {
        leftTo = undefined
        return ended.ratio
      }
      fullHeight = keep || ended.wasFullHeight
      placeInPlace()
      return undefined
    },
  }
}
