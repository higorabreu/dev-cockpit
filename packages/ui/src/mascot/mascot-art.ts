import type { HelmetColor, MascotState } from '@dck/core'
import { MASCOT_GLASS, MASCOT_TINT, tokens } from '@dck/design'
import { FACE_PARTS, faceColor, faceMarkup, faceParts } from './mascot-face.ts'
import { type Pose, stillPose } from './mascot-pose.ts'
import { mascotShapes } from './mascot-shapes.ts'
import { clamp } from './mascot-turn.ts'

// A jet pilot's helmet with a face behind its visor, drawn in the art's fixed palette so it reads the same in
// every theme and as a notification image
const { mascot } = tokens

const VIEW = { x: 9.5, y: 15.4, width: 81, height: 67 }
export const MASCOT_VIEWBOX = `${VIEW.x} ${VIEW.y} ${VIEW.width} ${VIEW.height}`

type Attributes = Readonly<Record<string, string>>

const n = (value: number) => String(Math.round(value * 100) / 100)

// What a pose changes, by the class of the part that takes it
export function mascotDrawing(pose: Pose): Readonly<Record<string, Attributes>> {
  const shapes = mascotShapes(pose.yaw)
  const glass = shapes.glass(pose.glass)
  const face = Object.fromEntries(
    faceParts.map((part) => {
      const { x, facing } = shapes.face[part]
      const y = 55.4 + pose.pitch * 0.25 * facing
      const across = 1.06 * Math.max(0.12, facing)
      const seen = `translate(${n(x)} ${n(y)}) scale(${n(across)} 1.06) translate(${-FACE_PARTS[part]} -55.5)`
      return [`m${part}`, { transform: facing < 0.16 ? 'scale(0)' : seen }]
    }),
  )
  return {
    mhead: {
      transform:
        `translate(0 ${n(-pose.hop)}) rotate(${n(pose.roll)} 50 78) ` +
        `translate(50 79) scale(${n(2 - pose.squash)} ${n(pose.squash)}) translate(-50 -79)`,
    },
    medge: { d: shapes.outline + shapes.cupsBehind + shapes.cupsFront },
    'mcup-behind': { d: shapes.cupsBehind },
    'mcup-behind-shade': { d: shapes.cupsBehind },
    'marm-behind': { d: shapes.armBehind },
    'mtip-behind': { d: shapes.tipBehind },
    mhelmet: { d: shapes.outline },
    mshade: { d: shapes.shade },
    mlight: { d: shapes.highlight },
    mvents: { d: shapes.vents },
    mfront: { transform: `translate(0 ${n(pose.pitch * shapes.front)})` },
    mhousing: { d: shapes.housing },
    mknob: { d: shapes.knob },
    mvisor: { d: shapes.visor },
    ...face,
    mlid: { transform: `translate(0 ${n(54 * (1 - pose.lids))}) scale(1 ${n(pose.lids)})` },
    mlook: { transform: `translate(${n(3.6 * clamp(pose.look, -0.42, 0.42))} 0)` },
    mglass: { d: glass },
    mtint: { d: glass },
    'mglass-cut': { d: glass },
    'mshine-wide': { d: glass && shapes.wideShine },
    'mshine-thin': { d: glass && shapes.thinShine },
    mrim: { d: shapes.visor },
    'mcup-front': { d: shapes.cupsFront },
    'mcup-front-shade': { d: shapes.cupsFront },
    mpads: { d: shapes.pads },
    'marm-front': { d: shapes.armFront },
    'mtip-front': { d: shapes.tipFront },
  }
}

const attributes = (values: Attributes) =>
  Object.entries(values)
    .map(([name, value]) => ` ${name}="${value}"`)
    .join('')

const path = (name: string, fixed: Attributes) => `<path class="${name}"${attributes(fixed)}/>`
const black = (opacity: string) => ({ fill: '#000', 'fill-opacity': opacity })
const shine = (opacity: string) => ({ fill: mascot.shine, 'fill-opacity': opacity })
const line = (stroke: string, width: string, opacity = '1') => ({
  fill: 'none',
  stroke,
  'stroke-width': width,
  'stroke-opacity': opacity,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
})

export interface MascotLook {
  readonly state: MascotState
  readonly helmet: HelmetColor
  readonly pose: Pose
  // Has to be unique in the document
  readonly clipId: string
  // The color of a line around the whole figure, where the style sheet does not give it one
  readonly edge?: string
}

// Everything inside the svg, from what is behind the shell to what passes in front of it
export function mascotInner({ state, helmet, pose, clipId, edge }: MascotLook): string {
  const color = { fill: mascot.helmet[helmet] }
  const arm = line(mascot.microphone, '2.4')
  const tip = line(mascot.microphone, '6')
  const visor =
    path('mhousing', black('.2')) +
    path('mknob', line('#000', '3.2', '.3')) +
    path('mvisor', { fill: mascot.visor }) +
    `<g class="mface">${faceMarkup(state)}</g>` +
    path('mglass', { fill: mascot.glass, 'fill-opacity': String(MASCOT_GLASS) }) +
    path('mtint', { fill: faceColor[state], 'fill-opacity': String(MASCOT_TINT) }) +
    `<clipPath id="${clipId}">${path('mglass-cut', {})}</clipPath>` +
    `<g clip-path="url(#${clipId})">${path('mshine-wide', shine('.1'))}${path('mshine-thin', shine('.07'))}</g>` +
    path('mrim', line(mascot.rim, '1.5'))
  const markup =
    '<g class="mhead">' +
    path('medge', edge ? line(edge, '2.4') : { fill: 'none' }) +
    path('mcup-behind', color) +
    path('mcup-behind-shade', black('.2')) +
    path('marm-behind', arm) +
    path('mtip-behind', tip) +
    path('mhelmet', color) +
    path('mshade', black('.07')) +
    path('mlight', line(mascot.shine, '3', '.7')) +
    path('mvents', line('#000', '1.6', '.28')) +
    `<g class="mfront">${visor}</g>` +
    path('mcup-front', color) +
    path('mcup-front-shade', black('.2')) +
    path('mpads', black('.2')) +
    path('marm-front', arm) +
    path('mtip-front', tip) +
    '</g>'
  const drawing = mascotDrawing(pose)
  return markup.replace(/class="([\w-]+)"/g, (found, name: string) => {
    const values = drawing[name]
    return values ? found + attributes(values) : found
  })
}

// A standalone document, for the notification image: from the front and still. The edge keeps a pale helmet on
// a pale notification
export function mascotDocument(
  state: MascotState,
  helmet: HelmetColor,
  size: number,
  edge?: string,
): string {
  const height = Math.round((size * VIEW.height) / VIEW.width)
  const pose = { ...stillPose(state), yaw: 0 }
  const inner = mascotInner({ state, helmet, pose, clipId: 'mclip', ...(edge ? { edge } : {}) })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MASCOT_VIEWBOX}" width="${size}" height="${height}">${inner}</svg>`
}
