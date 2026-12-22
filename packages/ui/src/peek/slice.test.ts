import { describe, expect, it } from 'vitest'
import { sliceOf } from './slice.ts'

const rows = (count: number, written: (row: number) => boolean) =>
  Array.from({ length: count }, (_, row) => written(row))
const card = { room: 210, top: 10, cell: 20, gap: 8 }

describe('sliceOf', () => {
  it('should show the last whole rows when the terminal has more than fit', () => {
    const { shift, clip } = sliceOf({ ...card, written: rows(30, () => true) })

    // 10 rows fit: from row 20, whose top is at 10 + 400
    expect({ shift, clip }).toEqual({ shift: 402, clip: 410 })
  })

  it('should start at the first row when everything fits', () => {
    const { shift, clip } = sliceOf({ ...card, written: rows(30, (row) => row < 5) })

    expect({ shift, clip }).toEqual({ shift: 2, clip: 10 })
  })

  it('should bring the answer down to the prompt when empty rows part them', () => {
    // An answer on rows 0 to 3, a prompt on rows 20 and 21
    const { down, clip } = sliceOf({
      ...card,
      written: rows(30, (row) => row < 4 || row === 20 || row === 21),
    })

    expect(down.slice(0, 4)).toEqual([15, 15, 15, 15])
    expect(down.slice(20, 22)).toEqual([0, 0])
    expect(clip).toBe(10 + 15 * 20)
  })

  it('should keep the empty rows of a paragraph break', () => {
    const { down } = sliceOf({ ...card, written: rows(6, (row) => row !== 2 && row !== 3) })

    expect(down).toEqual([0, 0, 0, 0, 0, 0])
  })
})
