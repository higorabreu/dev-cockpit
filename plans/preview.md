# Preview card (done, D113)

A small card that answers one agent without opening the whole window. Asked for by the maintainer on
2026-12-22, first as a prototype: small and discreet like a dock, with the mascot, never over the user's
work uninvited, and configurable.

## Acceptance criteria

- [x] P1. Nothing opens by itself: the card comes from a click on a notification or from its key.
- [x] P2. The card sits centered on the top edge, on X11 and native Wayland, and shows the end of one
  terminal; the mascots of the tabs that wait look out over it, and a click on one brings its terminal.
- [x] P3. An answer moves the card on to the next tab that waits, or puts it away and gives the focus back.
- [x] P4. The window's key grows it to the whole window; its own key, its button or a click around it closes
  it, and the tab in front before it comes back with the review or the file it had open.
- [x] P5. The key follows the window's with Shift, can be changed or turned off in Settings, and is held by
  the system on packaged GNOME like the window's (D30).
- [x] P6. The notification names the key only while the system holds it.
- [x] P7. The notification's click opens the card or the whole window, by a setting.
- [x] P8. The keyboard alone reaches every row: the card follows the marked option, and the page keys go
  through the rest, as the wheel does.
- [x] P9. Esc closes the card with the agent at rest, and never takes from the agent the Esc that cancels a
  question or interrupts its work.

## Tasks

- [x] The dock's card bounds and changes (`core/src/dock`), the key (`preview-key.ts`), the settings.
- [x] `dck preview`, `window.preview` on the daemon, the second GNOME shortcut with its unbind, and
  `shell/src/platform/global-keys.ts` holding both keys.
- [x] The card (`ui/src/peek`), the terminal alone in its tab (`showAlone` in `panes/tab-view.ts`).
- [x] The view of the card and its keys (`slice.ts` and `peek-keys.ts` in `ui/src/peek`).
- [x] The Shortcuts row, with the conflict and swap of the other keys.
- [x] Runs of the real app: agents that wait under X11, a nested mutter for native Wayland.

## Left to check on real desks

A notification shown by GNOME Shell itself, the `.deb`'s key pressed under GNOME, and the Mac.
