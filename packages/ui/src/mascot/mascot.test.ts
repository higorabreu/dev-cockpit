// @vitest-environment happy-dom
import { helmetColors, mascotStates } from '@dck/core'
import { tokens } from '@dck/design'
import { describe, expect, it } from 'vitest'
import { createMascot, setMascotHelmet, setMascotState } from './mascot.ts'
import { mascotDocument, mascotInner } from './mascot-art.ts'
import { faceColor } from './mascot-face.ts'
import { stillPose } from './mascot-pose.ts'

const heights = (path: string | null | undefined) =>
  [...(path ?? '').matchAll(/[ML][-\d.]+ ([-\d.]+)/g)].map((match) => Number(match[1]))

const turnedTo = (yaw: number) => {
  const holder = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const pose = { ...stillPose('your-turn'), yaw }
  holder.innerHTML = mascotInner({ state: 'your-turn', helmet: 'white', pose, clipId: 'clip' })
  return holder
}

describe('mascot art', () => {
  it('should name the same helmet colors as the design tokens when drawing a helmet', () => {
    expect(Object.keys(tokens.mascot.helmet)).toEqual([...helmetColors])
  })

  it('should draw each state in its face color when building the mascot', () => {
    for (const state of mascotStates) {
      const svg = createMascot(state, 'white')

      const colors = [...svg.querySelectorAll('.mface > g')].map((part) =>
        part.getAttribute('fill'),
      )

      expect(new Set(colors)).toEqual(new Set([faceColor[state]]))
    }
  })

  it('should stop the quiet glass above the eyes when the agent sends no signal', () => {
    // Arrange: the lids' top edge in the face, carried to where the part is placed
    const LIDS_TOP = 54
    const svg = createMascot('quiet', 'white')
    const placed = /translate\([-\d.]+ ([-\d.]+)\) scale\([-\d.]+ ([-\d.]+)\)/.exec(
      svg.querySelector('.mleft')?.getAttribute('transform') ?? '',
    )

    // Act
    const glassBottom = Math.max(...heights(svg.querySelector('.mglass')?.getAttribute('d')))

    // Assert
    expect(glassBottom).toBeLessThan(Number(placed?.[1]) + (LIDS_TOP - 55.5) * Number(placed?.[2]))
  })

  it('should close the glass over the whole visor only when the agent works', () => {
    const closed = mascotStates.filter((state) => {
      const svg = createMascot(state, 'white')
      return (
        svg.querySelector('.mglass')?.getAttribute('d') ===
        svg.querySelector('.mvisor')?.getAttribute('d')
      )
    })

    expect(closed).toEqual(['working'])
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

  it('should hide the visor and the face when the head is turned away', () => {
    const back = turnedTo(180)

    expect(back.querySelector('.mvisor')?.getAttribute('d')).toBe('')
    expect(back.querySelector('.mleft')?.getAttribute('transform')).toBe('scale(0)')
    expect(back.querySelector('.mvents')?.getAttribute('d')).not.toBe('')
  })

  it('should bring one ear cup to the front when the head turns to a side', () => {
    const fronts = [0, 45, -45].map((yaw) => turnedTo(yaw).querySelector('.mcup-front'))

    const [front, right, left] = fronts.map((cup) => cup?.getAttribute('d') ?? '')

    expect(front).toBe('')
    expect(Number(/^M([-\d.]+)/.exec(right ?? '')?.[1])).toBeLessThan(50)
    expect(Number(/^M([-\d.]+)/.exec(left ?? '')?.[1])).toBeGreaterThan(50)
  })

  it('should draw from the front on its own when used as an image', () => {
    const markup = mascotDocument('working', 'blue', 128)

    expect(markup).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/)
    expect(markup).toContain('width="128" height="106"')
    expect(markup).toContain(turnedTo(0).querySelector('.mvisor')?.getAttribute('d') ?? 'none')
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
    expect(svg.querySelector('.mglass')?.getAttribute('d')).toBe('')
  })
})

describe('setMascotHelmet', () => {
  it('should repaint the shell and the ear cups when the user picks another color', () => {
    const svg = createMascot('working', 'white')

    setMascotHelmet(svg, 'graphite')

    const colors = ['.mhelmet', '.mcup-front', '.mcup-behind'].map((part) =>
      svg.querySelector(part)?.getAttribute('fill'),
    )
    expect(new Set(colors)).toEqual(new Set([tokens.mascot.helmet.graphite]))
    expect(svg.dataset.helmet).toBe('graphite')
  })
})
