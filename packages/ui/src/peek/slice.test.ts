import { describe, expect, it } from 'vitest'
import { markedRow, sliceOf } from './slice.ts'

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

  it('should go up to the marked option, with the question over it, when the end leaves it out', () => {
    const { clip, above, below } = sliceOf({ ...card, written: rows(30, () => true), marked: 8 })

    // From row 6, two over the option
    expect({ clip, above, below }).toEqual({ clip: 10 + 6 * 20, above: 6, below: 14 })
  })

  it('should stay at the end when the marked option shows there', () => {
    const { below } = sliceOf({ ...card, written: rows(30, () => true), marked: 24 })

    expect(below).toBe(0)
  })

  it('should go where the user moved it when an option is marked too', () => {
    const { above, below } = sliceOf({ ...card, written: rows(30, () => true), marked: 8, up: 3 })

    expect({ above, below }).toEqual({ above: 17, below: 3 })
  })

  it('should stop at the first row when moved past it', () => {
    const { above, below } = sliceOf({ ...card, written: rows(30, () => true), up: 99 })

    expect({ above, below }).toEqual({ above: 0, below: 20 })
  })

  it('should cut what is under the rows shown when it is not at the end', () => {
    const { clip, end } = sliceOf({ ...card, written: rows(30, () => true), up: 5 })

    expect(end - clip).toBe(10 * 20)
  })
})

describe('markedRow', () => {
  it.each([
    ['a pointer', '  ❯ 1. Yes'],
    ['a pointer with no number', '› Allow once'],
    ['a pointer in a box', '│ ❯ 1. Yes                │'],
    ['a bullet before a number', '│ ● 1. Yes                │'],
    ['a greater-than sign before a number', '> 1. Yes'],
  ])('should find the option when it is marked with %s', (_name, option) => {
    expect(markedRow(['Do you want to proceed?', option, '  2. No'])).toBe(1)
  })

  it('should take the last one when the user wrote a message over the question', () => {
    expect(markedRow(['❯ Run the tests', '● Running', 'Proceed?', '❯ 1. Yes', '  2. No'])).toBe(3)
  })

  it('should find none when the rows only have a quote, a bullet or an empty prompt', () => {
    expect(markedRow(['> a quote', '● Done', '❯ ', ''])).toBeUndefined()
  })
})
