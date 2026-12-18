// @vitest-environment happy-dom
import type { Terminal } from '@xterm/xterm'
import { describe, expect, it } from 'vitest'
import {
  attachLinks,
  keepLinkClicks,
  type LinkModifier,
  type LinkOptions,
  linkBox,
  opensLink,
} from './terminal-links.ts'

const click = { ctrlKey: false, metaKey: false }

describe('opensLink', () => {
  it('should open the link when Ctrl is held on Linux and Windows', () => {
    const opens = opensLink({ ...click, ctrlKey: true }, 'ctrl')

    expect(opens).toBe(true)
  })

  it('should keep selecting text when the click has no modifier', () => {
    expect(opensLink(click, 'ctrl')).toBe(false)
    expect(opensLink(click, 'meta')).toBe(false)
  })

  it('should open with Cmd and not with Ctrl when the system is macOS', () => {
    expect(opensLink({ ...click, metaKey: true }, 'meta')).toBe(true)
    expect(opensLink({ ...click, ctrlKey: true }, 'meta')).toBe(false)
  })

  it('should ignore Cmd when the system is not macOS', () => {
    expect(opensLink({ ...click, metaKey: true }, 'ctrl')).toBe(false)
  })
})

describe('linkBox', () => {
  const screen = { x: 10, y: 20, width: 800, height: 240 }
  const view = { viewportY: 100, cols: 100, rows: 24 }

  it('should cover the cells of the link when it sits on one line', () => {
    const box = linkBox({ start: { x: 6, y: 103 }, end: { x: 30, y: 103 } }, view, screen)

    expect(box).toEqual({ x: 10 + 5 * 8, y: 20 + 2 * 10, width: 25 * 8, height: 10 })
  })

  it('should cover whole lines when the link wraps', () => {
    const box = linkBox({ start: { x: 90, y: 101 }, end: { x: 12, y: 102 } }, view, screen)

    expect(box).toEqual({ x: 10, y: 20, width: 800, height: 20 })
  })
})

type TrackingMode = Terminal['modes']['mouseTrackingMode']

// The terminal element and its screen as xterm lays them out, with xterm's two press listeners
function clickSetup(mode: TrackingMode, modifier: LinkModifier = 'ctrl') {
  const element = document.createElement('div')
  const screen = document.createElement('div')
  screen.className = 'xterm-screen'
  element.append(screen)
  document.body.append(element)
  const seenByLink: MouseEvent[] = []
  const reportedToProgram: MouseEvent[] = []
  screen.addEventListener('mousedown', (event) => void seenByLink.push(event))
  element.addEventListener('mousedown', (event) => void reportedToProgram.push(event))
  let focused = 0
  const terminal = {
    element,
    modes: { mouseTrackingMode: mode },
    focus: () => {
      focused += 1
    },
  } as unknown as Terminal
  const presence = keepLinkClicks(terminal, modifier)
  const press = (init: MouseEventInit) =>
    screen.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, ...init }))
  return { presence, press, seenByLink, reportedToProgram, focused: () => focused }
}

describe('keepLinkClicks', () => {
  it('should keep the press from the program when a link is clicked with Ctrl and the program reads the mouse', () => {
    // Arrange: Claude Code turns on mouse reporting (?1000h ?1002h ?1003h ?1006h) and opens links itself
    const { presence, press, seenByLink, reportedToProgram, focused } = clickSetup('any')
    presence.enter()

    // Act
    press({ ctrlKey: true })

    // Assert
    expect(seenByLink).toHaveLength(1)
    expect(reportedToProgram).toEqual([])
    expect(focused()).toBe(1)
  })

  it('should report the press to the program when the pointer has left the link', () => {
    const { presence, press, reportedToProgram } = clickSetup('vt200')
    presence.enter()
    presence.leave()

    press({ ctrlKey: true })

    expect(reportedToProgram).toHaveLength(1)
  })

  it('should report a click without the modifier to the program when it is over a link', () => {
    const { presence, press, reportedToProgram } = clickSetup('any')
    presence.enter()

    press({})

    expect(reportedToProgram).toHaveLength(1)
  })

  it('should leave the press alone when the program does not read the mouse', () => {
    const { presence, press, seenByLink, reportedToProgram } = clickSetup('none')
    presence.enter()

    press({ ctrlKey: true })

    expect(seenByLink).toHaveLength(1)
    expect(reportedToProgram).toHaveLength(1)
  })

  it('should keep Cmd+click and pass Ctrl+click when the system is macOS', () => {
    const { presence, press, reportedToProgram } = clickSetup('any', 'meta')
    presence.enter()

    press({ metaKey: true })
    press({ ctrlKey: true })

    expect(reportedToProgram.map((event) => event.ctrlKey)).toEqual([true])
  })
})

describe('attachLinks', () => {
  it('should tell the presence when an OSC 8 link is hovered and left', () => {
    // Arrange
    const terminal = { options: {}, loadAddon: () => undefined } as unknown as Terminal
    const presence: boolean[] = []
    const options: LinkOptions = {
      modifier: 'ctrl',
      hint: () => ({ key: 'Ctrl', gesture: { click: 'left click', action: 'Open' } }),
      open: () => undefined,
      tip: () => undefined,
    }
    attachLinks(terminal, options, {
      enter: () => void presence.push(true),
      leave: () => void presence.push(false),
    })
    const handler = terminal.options.linkHandler
    const range = { start: { x: 1, y: 1 }, end: { x: 19, y: 1 } }

    // Act
    handler?.hover?.(new MouseEvent('mousemove'), 'https://example.com', range)
    handler?.leave?.(new MouseEvent('mousemove'), 'https://example.com', range)

    // Assert
    expect(presence).toEqual([true, false])
  })
})
