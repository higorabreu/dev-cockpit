import type { PlatformWindow } from '../platform-window.ts'

// A regular window activates the app on its own, so focus() alone gives it the keyboard
export function createRegularWindow(): PlatformWindow {
  return {
    options: {},
    place: (window) => window.setVisibleOnAllWorkspaces(true),
    dock: (window) => window,
    // GNOME on X11 raises a window whenever this state changes, focused or not; Wayland has no such state
    raise(window, keptInFront) {
      if (keptInFront) return
      window.setAlwaysOnTop(true)
      window.setAlwaysOnTop(false)
    },
  }
}
