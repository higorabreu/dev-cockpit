export interface SliceInput {
  // Height of the card under its header, in pixels
  readonly room: number
  // Where the terminal's first row sits in the page, and how tall a row is
  readonly top: number
  readonly cell: number
  // For each row in view, whether something is written on it
  readonly written: readonly boolean[]
  // Breathing room over the first row shown
  readonly gap: number
}

export interface Slice {
  // How far up the page moves so the end of the terminal sits on the card
  readonly shift: number
  // What to cut from the page's top, so no half row shows
  readonly clip: number
  // Rows each row moves down, over the empty ones a full-screen program leaves above its prompt
  readonly down: readonly number[]
}

// An agent that draws the whole screen keeps its prompt at the bottom and its answer far above it
const FOLD_ROWS = 3

// How far each row moves so a long empty stretch takes one row; what is under it, the prompt, stays put,
// so a click there still lands on the row it shows
function foldEmpty(written: readonly boolean[], last: number): number[] {
  const down = written.map(() => 0)
  let moved = 0
  let empty = 0
  for (let row = last; row >= 0; row -= 1) {
    if (written[row]) {
      if (empty >= FOLD_ROWS) moved += empty - 1
      empty = 0
    } else empty += 1
    down[row] = moved
  }
  return down
}

// The end of the terminal, in whole rows. The grid keeps its size: a program that draws the whole screen
// never hears of the card, and nothing is drawn again when the window comes back
export function sliceOf({ room, top, cell, written, gap }: SliceInput): Slice {
  const last = Math.max(0, written.lastIndexOf(true))
  const down = foldEmpty(written, last)
  const rows = Math.max(1, Math.floor((room - gap) / cell))
  const first = Math.max(down[0] ?? 0, last + 1 - rows)
  const clip = top + first * cell
  return { shift: clip - gap, clip, down }
}
