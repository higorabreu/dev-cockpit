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
  // The row of the option a question has marked: the card goes up to it when the end leaves it out
  readonly marked?: number | undefined
  // How many rows over the end the user moved the card to, which wins over the marked option
  readonly up?: number | undefined
}

export interface Slice {
  // How far up the page moves so the rows shown sit on the card
  readonly shift: number
  // What to cut from the page's top and where to cut its bottom, so only whole rows of the slice show
  readonly clip: number
  readonly end: number
  // Rows each row moves down, over the empty ones a full-screen program leaves above its prompt
  readonly down: readonly number[]
  // How many rows show, and how many are left over and under them
  readonly rows: number
  readonly above: number
  readonly below: number
}

// An agent that draws the whole screen keeps its prompt at the bottom and its answer far above it
const FOLD_ROWS = 3
// The rows kept over the marked option: the question, over the first one
const CONTEXT_ROWS = 2
// The pointer a list draws beside its marked option, inside a box or not. The last two are also a quote and
// a bullet, so they count only before a number
const POINTER = /^[\s│┃]*(?:[❯›▶▸➤]\s+\S|[>●]\s+\d+[.)])/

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

// The last one: over the question, an agent marks the user's own messages the same way
export function markedRow(texts: readonly string[]): number | undefined {
  const row = texts.findLastIndex((text) => POINTER.test(text))
  return row < 0 ? undefined : row
}

// The end of the terminal, or the part the user looks at, in whole rows. The grid keeps its size: a program
// that draws the whole screen never hears of the card, and nothing is drawn again when the window comes back
export function sliceOf({ room, top, cell, written, gap, marked, up }: SliceInput): Slice {
  const last = Math.max(0, written.lastIndexOf(true))
  const down = foldEmpty(written, last)
  const rows = Math.max(1, Math.floor((room - gap) / cell))
  const start = down[0] ?? 0
  const atEnd = Math.max(start, last + 1 - rows)
  const toMarked =
    marked === undefined ? atEnd : Math.min(atEnd, marked + (down[marked] ?? 0) - CONTEXT_ROWS)
  const first = Math.max(start, up === undefined ? toMarked : atEnd - up)
  const clip = top + first * cell
  return {
    shift: clip - gap,
    clip,
    end: clip + rows * cell,
    down,
    rows,
    above: first - start,
    below: atEnd - first,
  }
}
