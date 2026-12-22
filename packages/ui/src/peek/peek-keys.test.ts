// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPeekKeys } from './peek-keys.ts'

let stop: (() => void) | undefined
afterEach(() => {
  stop?.()
  document.body.replaceChildren()
})

function setup({ atRest = false, above = 100, below = 0 } = {}) {
  const terminal = document.createElement('div')
  const app = document.createElement('div')
  app.append(terminal)
  document.body.append(app)
  const moves: number[] = []
  const options = {
    hasMore: (direction: number) => (direction < 0 ? above : below) > 0,
    move: (rows: number) => void moves.push(rows),
    page: () => 13,
    cell: () => 20,
    hold: vi.fn(),
    follow: vi.fn(),
    atRest: () => atRest,
    close: vi.fn(),
  }
  const heard = vi.fn()
  terminal.addEventListener('keydown', heard)
  terminal.addEventListener('wheel', heard)
  const keys = createPeekKeys(options)
  stop = keys.listen(app)
  const send = (event: Event) => {
    heard.mockClear()
    terminal.dispatchEvent(event)
    return heard.mock.calls.length > 0
  }
  const press = (key: string, more: KeyboardEventInit = {}) =>
    send(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }))
  const wheel = (deltaY: number) =>
    send(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }))
  return { ...options, keys, moves, press, wheel }
}

describe('createPeekKeys', () => {
  it('should move the card by a page when it leaves rows out over it', () => {
    const { press, moves } = setup()

    expect(press('PageUp')).toBe(false)

    expect(moves).toEqual([-13])
  })

  it('should give the page key to the program when the card has nothing more on that side', () => {
    const { press, moves } = setup()

    expect(press('PageDown')).toBe(true)

    expect(moves).toEqual([])
  })

  it('should move by whole rows when the wheel sends less than one at a time', () => {
    const { wheel, moves } = setup()

    const heard = [wheel(-12), wheel(-12), wheel(-40)]

    expect(moves).toEqual([-1, -2])
    expect(heard).toEqual([false, false, false])
  })

  it('should give the whole wheel to the program when the card has nothing more on that side', () => {
    const { wheel, moves } = setup({ above: 0 })

    expect([wheel(-5), wheel(-5)]).toEqual([true, true])

    expect(moves).toEqual([])
  })

  it('should leave Esc to the agent when it asks or works', () => {
    const { press, close } = setup({ atRest: false })

    expect(press('Escape')).toBe(true)

    expect(close).not.toHaveBeenCalled()
  })

  it('should close the card when Esc is pressed with the agent at rest', () => {
    const { press, close } = setup({ atRest: true })

    expect(press('Escape')).toBe(false)

    expect(close).toHaveBeenCalledOnce()
  })

  it('should leave the first Esc to the agent when something was typed to it', () => {
    const { press, close } = setup({ atRest: true })
    press('a')

    expect(press('Escape')).toBe(true)
    expect(close).not.toHaveBeenCalled()
    press('Escape')

    expect(close).toHaveBeenCalledOnce()
  })

  it('should follow the marked option again when a key goes to the program', () => {
    const { press, follow } = setup()

    press('Shift')
    expect(follow).not.toHaveBeenCalled()
    press('ArrowDown')

    expect(follow).toHaveBeenCalledOnce()
  })
})
