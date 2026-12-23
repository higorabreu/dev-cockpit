import type { Cancel } from '@dck/core'
import type { HeldWindow, HoldOptions, PlatformWindow } from '../platform-window.ts'

const HOLD_CHECK_MS = 100
const HOLD_CHECKS = 10

// A regular window activates the app on its own, so focus() alone gives it the keyboard
export function createRegularWindow(): PlatformWindow {
  let cancelHold: Cancel | undefined

  // GNOME closes the notification that was clicked while the window opens, and gives the focus back to the window
  // used before, raised over this one: for a second, this one stays in front and takes the focus again when it
  // loses it. Asked only once per loss, since GNOME announces a window whose request it refuses
  function check(window: HeldWindow, options: HoldOptions, left: number, hadFocus: boolean) {
    cancelHold = options.scheduler.after(HOLD_CHECK_MS, () => {
      const focused = window.isFocused()
      const visible = window.isVisible()
      if (visible && hadFocus && !focused) window.focus()
      if (visible && left > 1) return check(window, options, left - 1, focused)
      if (!options.keptInFront()) window.setAlwaysOnTop(false)
    })
  }

  return {
    options: {},
    place: (window) => window.setVisibleOnAllWorkspaces(true),
    dock: (window) => window,
    hold(window, options) {
      cancelHold?.()
      if (!options.keptInFront()) window.setAlwaysOnTop(true)
      check(window, options, HOLD_CHECKS, true)
    },
  }
}
