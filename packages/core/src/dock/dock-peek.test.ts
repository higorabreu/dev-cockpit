import { describe, expect, it } from 'vitest'
import { FakeClock, FakeDockWindow, FakeScheduler, FakeScreen } from '../testing/index.ts'
import { createDockController, PEEK_SIZE, type PeekChange } from './dock-controller.ts'

function setup(systemPlaces = false) {
  const area = { x: 0, y: 0, width: 1920, height: 1080 }
  const window = new FakeDockWindow()
  const clock = new FakeClock(10_000)
  const changes: PeekChange[] = []
  const scheduler = new FakeScheduler()
  const dock = createDockController({
    screen: new FakeScreen([{ id: 'only', bounds: area, workArea: area }], { x: 300, y: 300 }),
    window,
    scheduler,
    clock,
    systemPlaces,
    onPeek: (change) => changes.push(change),
  })
  const press = (action: () => void) => {
    clock.time += 1000
    action()
    // The page empties itself before the window shows
    scheduler.advance(40)
  }
  return { window, dock, changes, press }
}

describe('the preview card', () => {
  it('should show a small centered window and tell the docked height when the window is hidden', () => {
    const { window, dock, changes, press } = setup()

    press(() => dock.peek())

    expect(window.isVisible()).toBe(true)
    expect(window.bounds()).toEqual({ x: 560, y: 0, ...PEEK_SIZE })
    expect(changes).toEqual([
      {
        kind: 'opened',
        card: { left: 0, width: 800 },
        window: PEEK_SIZE,
        docked: { width: 1920, height: 540 },
      },
    ])
  })

  it('should take the whole width and center the card in it when the system places the window', () => {
    const { window, dock, changes, press } = setup(true)

    press(() => dock.peek())

    expect(window.bounds()).toEqual({ x: 0, y: 0, width: 1920, height: PEEK_SIZE.height })
    expect(changes[0]).toMatchObject({
      card: { left: 560, width: 800 },
      window: { width: 1920, height: PEEK_SIZE.height },
    })
  })

  it('should hide when its key is pressed again', () => {
    const { window, dock, changes, press } = setup()
    press(() => dock.peek())

    press(() => dock.peek())

    expect(window.isVisible()).toBe(false)
    expect(changes.at(-1)).toEqual({ kind: 'closed' })
  })

  it('should grow to the docked height when the window key is pressed', () => {
    const { window, dock, changes, press } = setup()
    press(() => dock.peek())

    press(dock.toggle)

    expect(window.isVisible()).toBe(true)
    expect(window.bounds().height).toBe(540)
    expect(changes.at(-1)).toEqual({ kind: 'expanded' })
  })

  it('should keep the whole window when it is already open', () => {
    const { window, dock, changes, press } = setup()
    press(dock.toggle)

    press(() => dock.peek())

    expect(window.bounds().height).toBe(540)
    expect(changes).toEqual([{ kind: 'whole' }])
  })

  it('should open whole again when the window key comes after a card that left', () => {
    const { window, dock, press } = setup()
    press(() => dock.peek())
    press(() => dock.peek())

    press(dock.toggle)

    expect(window.bounds().height).toBe(540)
  })

  it('should open on the tab a notification named', () => {
    const { dock, changes, press } = setup()

    press(() => dock.peek('b'))

    expect(changes).toMatchObject([{ kind: 'opened', tabId: 'b' }])
  })

  it('should change the tab instead of hiding when a notification is clicked with the card open', () => {
    const { window, dock, changes, press } = setup()
    press(() => dock.peek())

    press(() => dock.peek('b'))

    expect(window.isVisible()).toBe(true)
    expect(changes.at(-1)).toEqual({ kind: 'tab', tabId: 'b' })
  })

  it('should keep the whole window and name the tab when a notification is clicked with it open', () => {
    const { window, dock, changes, press } = setup()
    press(dock.toggle)

    press(() => dock.peek('b'))

    expect(window.bounds().height).toBe(540)
    expect(changes).toEqual([{ kind: 'whole', tabId: 'b' }])
  })
})
