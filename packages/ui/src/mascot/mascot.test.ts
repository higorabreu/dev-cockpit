// @vitest-environment happy-dom
import { helmetColors, mascotStates } from '@dck/core'
import { tokens } from '@dck/design'
import { describe, expect, it } from 'vitest'
import { createMascot, setMascotHelmet, setMascotState } from './mascot.ts'
import { faceColor, mascotDocument, visorShare } from './mascot-art.ts'

// The window's top and the quiet face's eyelids, in the art's units
const WINDOW_TOP = 40
const WINDOW_HEIGHT = 31
const QUIET_EYES_TOP = 54

describe('mascot art', () => {
  it('should name the same helmet colors as the design tokens when drawing a helmet', () => {
    expect(Object.keys(tokens.mascot.helmet)).toEqual([...helmetColors])
  })

  it('should draw each state in its face color when building the mascot', () => {
    for (const state of mascotStates) {
      const svg = createMascot(state, 'white')

      const fills = [...svg.querySelectorAll('.mface [fill], .mface [stroke]')].map(
        (part) => part.getAttribute('stroke') ?? part.getAttribute('fill'),
      )

      expect(fills).toContain(faceColor[state])
    }
  })

  it('should stop the quiet glass above the eyes when the agent sends no signal', () => {
    const glassBottom = WINDOW_TOP + WINDOW_HEIGHT * visorShare.quiet

    expect(glassBottom).toBeLessThan(QUIET_EYES_TOP)
  })

  it('should give each mascot its own clip when several are on screen', () => {
    const ids = [createMascot('working', 'white'), createMascot('done', 'teal')].map((svg) =>
      svg.querySelector('clipPath')?.getAttribute('id'),
    )

    expect(new Set(ids).size).toBe(2)
  })

  it('should paint the helmet color when building the mascot', () => {
    const svg = createMascot('your-turn', 'coral')

    expect(svg.querySelector('.mhelmet')?.getAttribute('fill')).toBe(tokens.mascot.helmet.coral)
    expect(svg.getAttribute('aria-hidden')).toBe('true')
  })

  it('should draw on its own when used as an image', () => {
    const markup = mascotDocument('needs-you', 'blue', 128)

    expect(markup).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/)
    expect(markup).toContain('width="128" height="104"')
  })
})

describe('setMascotState', () => {
  it('should swap the face, tint and glass in place when the state changes', () => {
    const svg = createMascot('working', 'white')
    const head = svg.querySelector('.mhead')

    setMascotState(svg, 'needs-you')

    expect(svg.querySelector('.mhead')).toBe(head)
    expect(svg.dataset.state).toBe('needs-you')
    expect(svg.querySelector('.mtint')?.getAttribute('fill')).toBe(faceColor['needs-you'])
    expect(svg.querySelector('.mshield')?.getAttribute('style')).toContain('scaleY(0.11)')
  })
})

describe('mascot gestures', () => {
  it("should play the state's gesture once when the state changes", () => {
    const svg = createMascot('working', 'white')

    setMascotState(svg, 'done')
    const playing = svg.classList.contains('mascot-hop')
    svg.dispatchEvent(Object.assign(new Event('animationend'), { animationName: 'mascot-hop' }))

    expect(playing).toBe(true)
    expect(svg.classList.contains('mascot-hop')).toBe(false)
    expect(svg.classList.contains('done')).toBe(true)
  })

  it('should play nothing when the state stays the same', () => {
    const svg = createMascot('needs-you', 'white')

    setMascotState(svg, 'needs-you')

    expect(svg.classList.contains('mascot-shake')).toBe(false)
  })

  it('should repaint only the helmet when the user picks another color', () => {
    const svg = createMascot('working', 'white')

    setMascotHelmet(svg, 'graphite')

    expect(svg.querySelector('.mhelmet')?.getAttribute('fill')).toBe(tokens.mascot.helmet.graphite)
    expect(svg.dataset.helmet).toBe('graphite')
  })
})
