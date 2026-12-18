import type { HelmetColor, MascotState } from '@dck/core'
import { tokens } from '@dck/design'
import { faceColor, faceMarkup, MASCOT_VIEWBOX, mascotInner, shieldStyle } from './mascot-art.ts'

const SVG = 'http://www.w3.org/2000/svg'
let clips = 0

// The gesture a new state plays once; its class and its keyframes share the name
const GESTURES: Readonly<Partial<Record<MascotState, string>>> = {
  working: 'mascot-nod',
  'your-turn': 'mascot-nod',
  quiet: 'mascot-nod',
  'needs-you': 'mascot-shake',
  done: 'mascot-hop',
}
const gestureNames = new Set(Object.values(GESTURES))

// The row's text already says the state, so the figure is hidden from assistive technology
export function createMascot(state: MascotState, helmet: HelmetColor): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', MASCOT_VIEWBOX)
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', `mascot ${state}`)
  svg.dataset.state = state
  svg.dataset.helmet = helmet
  clips += 1
  svg.innerHTML = mascotInner(state, helmet, `mclip-${clips}`)
  svg.addEventListener('animationend', (event) => {
    if (gestureNames.has(event.animationName)) svg.classList.remove(event.animationName)
  })
  return svg
}

// Changes the face in place, so the glass can slide and the head can move on the same element
export function setMascotState(svg: SVGSVGElement, state: MascotState) {
  if (svg.dataset.state === state) return
  svg.dataset.state = state
  const gesture = GESTURES[state]
  svg.setAttribute('class', gesture ? `mascot ${state} ${gesture}` : `mascot ${state}`)
  const face = svg.querySelector('.mface')
  if (face) face.innerHTML = faceMarkup(state)
  svg.querySelector('.mtint')?.setAttribute('fill', faceColor[state])
  svg.querySelector('.mshield')?.setAttribute('style', shieldStyle(state))
}

export function setMascotHelmet(svg: SVGSVGElement, helmet: HelmetColor) {
  if (svg.dataset.helmet === helmet) return
  svg.dataset.helmet = helmet
  svg.querySelector('.mhelmet')?.setAttribute('fill', tokens.mascot.helmet[helmet])
}
