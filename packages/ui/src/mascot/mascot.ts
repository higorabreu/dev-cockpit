import type { HelmetColor, MascotState } from '@dck/core'
import { tokens } from '@dck/design'
import { type Actor, createActor, type MascotOptions } from './mascot-actor.ts'
import { MASCOT_VIEWBOX, mascotInner } from './mascot-art.ts'
import { stillPose } from './mascot-pose.ts'
import { browserStage, createStage, type Stage } from './mascot-stage.ts'

const SVG = 'http://www.w3.org/2000/svg'
export function createMascots(stage: Stage) {
  const actors = new WeakMap<SVGSVGElement, Actor>()
  let made = 0

  return {
    // The row's text already says the state, so the figure is hidden from assistive technology
    create(state: MascotState, helmet: HelmetColor, options: MascotOptions = {}): SVGSVGElement {
      const svg = document.createElementNS(SVG, 'svg')
      const pose = stillPose(state, options.terminal)
      made += 1
      svg.setAttribute('viewBox', MASCOT_VIEWBOX)
      svg.setAttribute('aria-hidden', 'true')
      svg.setAttribute('class', 'mascot')
      svg.dataset.state = state
      svg.dataset.helmet = helmet
      svg.innerHTML = mascotInner({ state, helmet, pose, clipId: `mclip-${made}` })
      actors.set(svg, createActor(stage, svg, options))
      return svg
    },
    // Changes the face in place, so the head turns from where it is
    setState(svg: SVGSVGElement, state: MascotState) {
      if (svg.dataset.state === state) return
      svg.dataset.state = state
      actors.get(svg)?.become(state)
    },
    setHelmet(svg: SVGSVGElement, helmet: HelmetColor) {
      if (svg.dataset.helmet === helmet) return
      svg.dataset.helmet = helmet
      for (const part of svg.querySelectorAll('.mhelmet, .mcup-behind, .mcup-front'))
        part.setAttribute('fill', tokens.mascot.helmet[helmet])
    },
  }
}

// One stage for the whole window, made with the first mascot
let mascots: ReturnType<typeof createMascots> | undefined
const all = () => {
  mascots ??= createMascots(createStage(browserStage()))
  return mascots
}

export const createMascot = (
  state: MascotState,
  helmet: HelmetColor,
  options?: MascotOptions,
): SVGSVGElement => all().create(state, helmet, options)
export const setMascotState = (svg: SVGSVGElement, state: MascotState) => all().setState(svg, state)
export const setMascotHelmet = (svg: SVGSVGElement, helmet: HelmetColor) =>
  all().setHelmet(svg, helmet)
