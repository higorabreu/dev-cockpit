import type { HelmetColor, MascotState } from '@dck/core'
import { MASCOT_GLASS, MASCOT_TINT, tokens } from '@dck/design'

// The logo's helmet with a face behind a glass visor, drawn in the art's fixed palette so it reads the same in
// every theme and as a notification image
const { mascot } = tokens

export const MASCOT_VIEWBOX = '14 18 76 62'
const HELMET =
  'M20 64 C20 38 36 22 56 22 C73 22 84 33 84 48 L84 64 C84 71 79 76 72 76 L32 76 C25 76 20 71 20 64 Z'
const HIGHLIGHT = 'M28 46 C31 34 41 27 54 26'
// The glass has the window's exact shape and rolls up into its top edge
const WINDOW =
  'M39 45.5 C39 42.5 41.5 40 44.5 40 H75.5 C78.5 40 81 42.5 81 45.5 V63 C81 67.5 77.5 71 73 71 H47 C42.6 71 39 67.4 39 63 Z'
const REFLECTIONS = [
  ['M47 38.5 H57 L42 72.5 H37.5 V62 Z', 0.1],
  ['M60 38.5 H63.5 L48.5 72.5 H45 Z', 0.07],
] as const

export const faceColor: Readonly<Record<MascotState, string>> = {
  working: mascot.face.working,
  'needs-you': mascot.face.needsYou,
  'your-turn': mascot.face.yourTurn,
  done: mascot.face.done,
  quiet: mascot.face.quiet,
  // A command runs: the shell's prompt in the color of work
  command: mascot.face.working,
  shell: mascot.face.shell,
}

// How much of the window the glass covers: closed while working, down to the quiet face's eyelids (above
// its eyes, so they keep their contrast), rolled up otherwise, gone for a shell
export const visorShare: Readonly<Record<MascotState, number>> = {
  working: 1,
  'needs-you': 0.11,
  'your-turn': 0.11,
  done: 0.11,
  quiet: 0.45,
  command: 0,
  shell: 0,
}

const stroke = (d: string, color: string, width: number) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`

// A flat eye: the color with a small highlight cut out in the visor's color, no glow
const eye = (x: number, y: number, rx: number, ry: number, color: string) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${color}"/>` +
  `<circle cx="${x + rx * 0.32}" cy="${y - ry * 0.36}" r="${Math.min(rx, ry) * 0.34}" fill="${mascot.visor}"/>`

const smile = (x1: number, x2: number, y: number, depth: number, color: string) =>
  `<path d="M${x1} ${y} H${x2} Q${x2} ${y + depth} ${(x1 + x2) / 2} ${y + depth} Q${x1} ${y + depth} ${x1} ${y} Z" fill="${color}"/>`

const lid = (x: number, color: string) =>
  `<path d="M${x} 54 H${x + 6.8} Q${x + 6.8} 58.4 ${x + 3.4} 58.4 Q${x} 58.4 ${x} 54 Z" fill="${color}"/>`

const prompt = (color: string) =>
  `<polyline points="50,49.5 55.5,55.5 50,61.5" fill="none" stroke="${color}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>${stroke('M60 61.5 H70', color, 3.2)}`

interface Face {
  readonly eyes: string
  readonly mouth: string
}

const FACES: Readonly<Record<MascotState, (color: string) => Face>> = {
  // Focused brows, eyes toward the terminal, a small set mouth
  working: (c) => ({
    eyes:
      stroke('M49.5 46.6 L55.8 47.6', c, 2.2) +
      stroke('M64.2 47.6 L70.5 46.6', c, 2.2) +
      eye(53, 54, 3.4, 4.3, c) +
      eye(67, 54, 3.4, 4.3, c),
    mouth: stroke('M58 64 H64', c, 2.4),
  }),
  // Brows up, big eyes on the user, a small round mouth
  'needs-you': (c) => ({
    eyes:
      stroke('M48 45.6 Q51.8 43 55.6 45', c, 2.2) +
      stroke('M64.4 45 Q68.2 43 72 45.6', c, 2.2) +
      eye(52, 54, 4, 5, c) +
      eye(68, 54, 4, 5, c),
    mouth: `<ellipse cx="60" cy="64.6" rx="2.3" ry="2.8" fill="${c}"/>`,
  }),
  // Relaxed eyes and an open smile, ready for the next message
  'your-turn': (c) => ({
    eyes: eye(52, 53.5, 3.6, 4.6, c) + eye(68, 53.5, 3.6, 4.6, c),
    mouth: smile(55.5, 64.5, 61.6, 4.6, c),
  }),
  // Eyes closed in a grin, cheeks up: it finished while the user was away
  done: (c) => ({
    eyes:
      stroke('M48.4 55.2 Q52 49.8 55.6 55.2', c, 3) + stroke('M64.4 55.2 Q68 49.8 71.6 55.2', c, 3),
    mouth:
      smile(54.5, 65.5, 60.8, 6, c) +
      `<ellipse cx="46" cy="61" rx="2.6" ry="1.6" fill="${c}" fill-opacity=".45"/>` +
      `<ellipse cx="74" cy="61" rx="2.6" ry="1.6" fill="${c}" fill-opacity=".45"/>`,
  }),
  // Heavy lids: it runs, but tells the cockpit nothing
  quiet: (c) => ({ eyes: lid(48.6, c) + lid(64.6, c), mouth: stroke('M57.5 64.4 H62.5', c, 2.4) }),
  command: (c) => ({ eyes: '', mouth: prompt(c) }),
  shell: (c) => ({ eyes: '', mouth: prompt(c) }),
}

export function faceMarkup(state: MascotState): string {
  const face = FACES[state](faceColor[state])
  return `<g class="meyes">${face.eyes}</g>${face.mouth}`
}

// Inline, so the markup also draws on its own as an image
export const shieldStyle = (state: MascotState) =>
  `transform-box:fill-box;transform-origin:50% 0;transform:scaleY(${visorShare[state]})`

// Everything inside the svg; the clip id has to be unique in the document
export function mascotInner(state: MascotState, helmet: HelmetColor, clipId: string): string {
  const reflections = REFLECTIONS.map(
    ([d, opacity]) => `<path d="${d}" fill="${mascot.shine}" fill-opacity="${opacity}"/>`,
  ).join('')
  return (
    `<g class="mhead">` +
    `<path class="mhelmet" d="${HELMET}" fill="${mascot.helmet[helmet]}"/>` +
    `<path d="${HIGHLIGHT}" fill="none" stroke="${mascot.shine}" stroke-opacity=".7" stroke-width="3" stroke-linecap="round"/>` +
    `<path d="${WINDOW}" fill="${mascot.visor}"/>` +
    `<g class="mface">${faceMarkup(state)}</g>` +
    `<clipPath id="${clipId}"><path d="${WINDOW}"/></clipPath>` +
    `<g clip-path="url(#${clipId})"><g class="mshield" style="${shieldStyle(state)}">` +
    `<path d="${WINDOW}" fill="${mascot.glass}" fill-opacity="${MASCOT_GLASS}"/>` +
    `<path class="mtint" d="${WINDOW}" fill="${faceColor[state]}" fill-opacity="${MASCOT_TINT}"/>` +
    reflections +
    `</g></g></g>`
  )
}

// A standalone document, for the notification image; the rim keeps a pale helmet on a pale notification
export const mascotDocument = (
  state: MascotState,
  helmet: HelmetColor,
  size: number,
  rim?: string,
) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MASCOT_VIEWBOX}" width="${size}" height="${Math.round((size * 62) / 76)}">${mascotInner(state, helmet, 'mclip').replace('class="mhelmet"', rim ? `class="mhelmet" stroke="${rim}" stroke-width="1.6"` : 'class="mhelmet"')}</svg>`
