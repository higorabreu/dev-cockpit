export interface PeekKeysOptions {
  // Whether the card leaves rows out on that side, over it when negative
  hasMore(direction: number): boolean
  // Moves the card over the terminal by rows, up when negative
  move(rows: number): void
  // How many rows a page key moves
  page(): number
  // How tall a row is, in pixels
  cell(): number
  // The view stays where it is, whatever the program marks under the pointer
  hold(): void
  // The view goes back to what the program marks
  follow(): void
  // Whether the agent is at rest, with no question or work of its own for Esc to stop
  atRest(): boolean
  close(): void
}

const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta'])

// What the keys and the wheel do over the card before the terminal hears them. A page key or the wheel first
// goes through the rows the card leaves out, then reaches the program. Esc is the agent's while it asks or
// works, and once after something is typed to it; else it closes the card
export function createPeekKeys(options: PeekKeysOptions) {
  let typed = false
  let escaped = false
  let wheeled = 0

  function take(event: Event) {
    event.preventDefault()
    event.stopPropagation()
  }

  function onKeyDown(event: KeyboardEvent) {
    const { key } = event
    if (event.isComposing || MODIFIERS.has(key)) return
    const bare = !event.ctrlKey && !event.altKey && !event.metaKey
    if (bare && (key === 'PageUp' || key === 'PageDown')) {
      const direction = key === 'PageUp' ? -1 : 1
      if (!options.hasMore(direction)) return
      take(event)
      options.move(direction * options.page())
      return
    }
    if (key === 'Escape' && bare && !event.shiftKey) {
      if (options.atRest() && !typed) {
        take(event)
        options.close()
        return
      }
      typed = false
      escaped = true
    } else {
      typed = key !== 'Enter'
      escaped = false
    }
    options.follow()
  }

  function onWheel(event: WheelEvent) {
    if (event.ctrlKey || event.deltaY === 0) return
    if (!options.hasMore(event.deltaY)) {
      wheeled = 0
      return
    }
    take(event)
    // A change of direction starts over
    if (wheeled !== 0 && Math.sign(wheeled) !== Math.sign(event.deltaY)) wheeled = 0
    wheeled +=
      event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY : event.deltaY / options.cell()
    const rows = Math.trunc(wheeled)
    wheeled -= rows
    if (rows !== 0) options.move(rows)
  }

  function onMouseMove(event: MouseEvent) {
    // A window that opens under a still pointer also reports a move
    if (event.movementX !== 0 || event.movementY !== 0) options.hold()
  }

  return {
    listen(target: HTMLElement) {
      document.addEventListener('keydown', onKeyDown, true)
      target.addEventListener('wheel', onWheel, { capture: true, passive: false })
      target.addEventListener('mousemove', onMouseMove, true)
      return () => {
        document.removeEventListener('keydown', onKeyDown, true)
        target.removeEventListener('wheel', onWheel, true)
        target.removeEventListener('mousemove', onMouseMove, true)
      }
    },
    // Whether Esc was the last thing the agent got
    escaped: () => escaped,
    // Another tab on the card
    reset() {
      typed = false
      escaped = false
      wheeled = 0
    },
  }
}
