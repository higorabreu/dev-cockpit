import type { Cancel } from '@dck/core'
import type { PlatformWindow, RaisedWindow, RaiseOptions } from '../platform-window.ts'

const FOCUS_CHECK_MS = 100
const FOCUS_CHECKS = 10

// A regular window activates the app on its own, so focus() alone gives it the keyboard
export function createRegularWindow(): PlatformWindow {
  let cancelRelease: Cancel | undefined

  // GNOME on X11 puts a window it refuses the focus behind the focused one, some time after it is shown: kept in
  // front until the focus comes, or for a second without it. Released, it stays the first of the others.
  // Wayland has no such state
  function releaseLater(window: RaisedWindow, options: RaiseOptions, checks: number) {
    cancelRelease = options.scheduler.after(FOCUS_CHECK_MS, () => {
      if (options.keptInFront()) return
      if (window.isFocused() || checks <= 1) window.setAlwaysOnTop(false)
      else releaseLater(window, options, checks - 1)
    })
  }

  return {
    options: {},
    place: (window) => window.setVisibleOnAllWorkspaces(true),
    dock: (window) => window,
    raise(window, options) {
      cancelRelease?.()
      if (options.keptInFront()) return
      window.setAlwaysOnTop(true)
      releaseLater(window, options, FOCUS_CHECKS)
    },
  }
}
