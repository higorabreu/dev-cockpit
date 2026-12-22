# Pilot mascot (D114)

**Status:** Done.

The session mascot (D98, [session-mascot.md](session-mascot.md)) becomes a jet pilot's helmet that turns its
head, after the maintainer's approved study. The logo, the app icon and the tray icon are not part of it.

## Tasks

- [x] The helmet as a volume: outlines fixed to the shell by angle and height, turned and hidden
      (`mascot-turn.ts`, `mascot-shapes.ts`), one table of outlines by whole degree.
- [x] The faces and the drawing, with what a pose changes apart from what stays (`mascot-face.ts`,
      `mascot-art.ts`); the rim and the microphone as tokens with their contrast checks in every built-in theme.
- [x] The acting: one act per new state (`mascot-acting.ts`, `mascot-pose.ts`, `mascot-actor.ts`).
- [x] At work, mostly still: a gesture drawn by chance from six, with rests that grow (`mascot-gestures.ts`),
      after the maintainer's review of a first version that glanced on a beat.
- [x] One clock for all the mascots, stopped while they rest or cannot be seen (`mascot-stage.ts`).
- [x] The preview card's heads turn to the user as they come up, from the side its terminal is on.
- [x] Checked in the built app: real size, enlarged, both themes, the narrow panel, the card, the notification.
- [x] Cost measured before and after.

Acceptance criteria:
- [x] Nothing is asked of the clock while every mascot rests, and one timer waits between gestures.
- [x] A state that changes in the middle of a turn goes on from that pose.
- [x] Nothing moves with the panel closed, the window hidden or reduced motion; the still pose shows at once.
- [x] At work it moves well under a fifth of the time, never the same gesture twice in a row, and never two
      mascots together.
- [x] Several mascots that turn at once share one clock.

## Measured

The built app before (0.19.1) and after, side by side at the same time on two virtual displays, five tabs, four
of them with a stand-in agent that prints a line every second, the plain shell in front. CPU is the time the
kernel charged to each process (`/proc/<pid>/stat`) over the wall time, in percent of one core, over 80 seconds
(20 for the panel closed, 60 for the window hidden). Memory is the renderer's private pages (`smaps_rollup`).

| Situation | Whole app | Renderer | GPU process | Renderer memory |
| --- | --- | --- | --- | --- |
| Panel open, nobody at work | 3.4 to 3.4 | 1.7 to 1.7 | 0.6 to 0.6 | 36.0 to 35.9 MB |
| Panel open, one at work | 12.7 to 4.2 | 8.5 to 2.4 | 3.2 to 0.7 | 37.9 to 39.5 MB |
| Panel open, two at work | 13.5 to 4.9 | 9.0 to 3.1 | 3.6 to 0.8 | 39.4 to 41.9 MB |
| Panel closed, two at work | 2.3 to 2.6 | 1.4 to 1.7 | 0.6 to 0.6 | 39.5 to 40.9 MB |
| Window hidden, two at work | 0.5 to 0.5 | 0.2 to 0.2 | 0 to 0 | 27.1 to 40.2 MB |

The hidden row comes from a run of its own, without the test driver, which keeps the page visible to itself.
Its memory depends on when the engine last collected: after a forced collection the renderer held 28.0 MB
before and 30.6 MB after, and the JavaScript heap 5.0 and 5.5 MB. The machine had no GPU: the GPU process drew
in software, so its number and the renderer's stand above what a computer with one uses, and only the
comparison holds, give or take 0.3 in the short rows. Most of the row with nobody at work is the terminals'
output and the panel's own refresh. The page's own counters say the same with no noise: with nobody at work,
the panel closed, the section folded, the window hidden or reduced motion, no attribute of a mascot is
written.
