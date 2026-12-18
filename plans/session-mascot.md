# Session mascot (done, D98)

Approved by the maintainer on 2026-12-18 ("já está aprovado"), from the prototype
`plans/local/mascote/mascote-animado.html` and the notification preview `plans/local/mascote/notificacao-mascote.png`.
It reverses the "AI is not a character" line of the design system rule for this one figure, so it comes with
a decision entry (D98).

## What it is

- The logo's helmet with a face behind the visor. The helmet takes a color per session; the face carries the
  state in one flat color, with no gradient, glow or shadow.
- States and faces (face color, expression):
  - working: blue, focused brows, eyes toward the terminal, small set mouth; the visor closes.
  - needs you: amber, brows up, big eyes, small round mouth; the visor snaps open.
  - your turn: light gray, relaxed eyes, open smile; the visor is open.
  - done while you were away: green, eyes closed in a grin, cheeks; the visor is open.
  - running without signals (not connected): gray, heavy lids, flat mouth; the visor half closed.
  - no agent (a plain shell): the logo's `>_`, dimmed and still, the visor fully up.
- The visor is glass: a dark tint, a faint tint of the state color and two reflections that differ, clipped
  to the window; it rolls up into the window's top edge.
- Helmet colors: White, Lilac, Coral, Blue, Teal, Pink, Sand, Graphite, muted so the face reads first. A new
  tab takes the first color no open tab uses, in that order; the user changes it per tab.
- Motion, inside `prefers-reduced-motion: no-preference` only: a short gesture when the state changes (nod,
  shake for needs you, hop for done) and, while working, a slow bob and a glance with a blink. The prototype
  has "also while working" on by default.

## Where

1. Sessions section: the mascot replaces the activity glyph at the left of each row, 38 px wide rows' figure
   (the prototype's size), the tab's helmet color, the state's face.
2. Notifications: the notification's image is the mascot with the state's face and the session's helmet
   color (needs you, finished), instead of the app icon.
3. Helmet color per tab: chosen from the tab's menu (a swatch row), kept with the saved tabs.

## Tasks

- [x] Mascot drawing in `ui/src/mascot/`: one SVG builder from state and helmet color, the six faces, the
      visor glass; colors as tokens in `packages/design/tokens.json` with contrast checks (face against visor,
      helmet edge against the panel in both themes).
- [x] State mapping from what the sessions section already knows (activity, agent signal, needs you,
      finished unseen, connect hint) to the six states, tested in core.
- [x] Helmet colors: automatic order, the tab menu's swatches, saved with the tabs.
- [x] Sessions section rows with the mascot; screenshots in both themes and at the panel's widths.
- [x] Motion: state-change gestures and the working idle motion, transform and opacity only, measured for CPU
      with the panel open and closed (nothing runs while hidden).
- [x] Notification image: render the mascot to a PNG for the notification (state, helmet color), cached per
      pair, on Linux first; macOS and Windows keep their own app icon if their notifier ignores the image.
- [x] Decision D98 and the design system rule's change; the prototype's open choice of the idle motion as
      a setting ("on state change" or "also while working") if it costs CPU. No setting: about 2% CPU only
      while an agent works with the panel open, and reduced motion turns it off.

Acceptance criteria:
- [x] Each state is told by face shape and color together, never by color alone.
- [x] With reduced motion, nothing moves.
- [x] Nothing animates while the panel is closed or the window hidden; idle CPU does not rise.
- [x] A notification shows the session's mascot with the state's face.
