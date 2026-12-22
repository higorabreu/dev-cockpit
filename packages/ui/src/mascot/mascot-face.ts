import type { MascotState } from '@dck/core'
import { tokens } from '@dck/design'

const { mascot } = tokens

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

// The three parts turn each around its own middle, so the far eye narrows more than the near one
export const FACE_PARTS = { left: 52, right: 68, mouth: 60 } as const
export type FacePart = keyof typeof FACE_PARTS
export const faceParts = Object.keys(FACE_PARTS) as readonly FacePart[]

const stroke = (d: string, width: number) => `<path d="${d}" fill="none" stroke-width="${width}"/>`

// A flat eye with a highlight cut out in the visor's color, which shows where it looks
const eye = (x: number, y: number, rx: number, ry: number) =>
  `<g class="mlid"><ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>` +
  `<circle class="mlook" cx="${x}" cy="${(y - ry * 0.36).toFixed(2)}" r="${(rx * 0.36).toFixed(2)}" fill="${mascot.visor}"/></g>`

const smile = (x1: number, x2: number, y: number, depth: number) =>
  `<path d="M${x1} ${y} H${x2} Q${x2} ${y + depth} ${(x1 + x2) / 2} ${y + depth} Q${x1} ${y + depth} ${x1} ${y} Z"/>`

const heavyLid = (x: number) =>
  `<path d="M${x} 54 H${x + 6.8} Q${x + 6.8} 58.4 ${x + 3.4} 58.4 Q${x} 58.4 ${x} 54 Z"/>`

const PROMPT = {
  left: stroke('M50 49.5 L55.5 55.5 L50 61.5', 3.2),
  right: stroke('M60 61.5 H70', 3.2),
  mouth: '',
}

const FACES: Readonly<Record<MascotState, Readonly<Record<FacePart, string>>>> = {
  // Focused brows and a small set mouth
  working: {
    left: stroke('M49.5 46.6 L55.8 47.6', 2.2) + eye(53, 54, 3.4, 4.3),
    right: stroke('M64.2 47.6 L70.5 46.6', 2.2) + eye(67, 54, 3.4, 4.3),
    mouth: stroke('M58 64 H64', 2.4),
  },
  // Brows up, big eyes, a small round mouth
  'needs-you': {
    left: stroke('M48 45.6 Q51.8 43 55.6 45', 2.2) + eye(52, 54, 4, 5),
    right: stroke('M64.4 45 Q68.2 43 72 45.6', 2.2) + eye(68, 54, 4, 5),
    mouth: '<ellipse cx="60" cy="64.6" rx="2.3" ry="2.8"/>',
  },
  // Relaxed eyes and an open smile, ready for the next message
  'your-turn': {
    left: eye(52, 53.5, 3.6, 4.6),
    right: eye(68, 53.5, 3.6, 4.6),
    mouth: smile(55.5, 64.5, 61.6, 4.6),
  },
  // Eyes closed in a grin: it finished while the user was away
  done: {
    left: stroke('M48.4 55.2 Q52 49.8 55.6 55.2', 3),
    right: stroke('M64.4 55.2 Q68 49.8 71.6 55.2', 3),
    mouth: smile(54.5, 65.5, 60.8, 6),
  },
  // Heavy lids: it runs, but tells the cockpit nothing
  quiet: { left: heavyLid(48.6), right: heavyLid(64.6), mouth: stroke('M57.5 64.4 H62.5', 2.4) },
  command: PROMPT,
  shell: PROMPT,
}

export function faceMarkup(state: MascotState): string {
  const face = FACES[state]
  const color = faceColor[state]
  // No width of its own: only the lines, which set theirs, are stroked
  const paint = `fill="${color}" stroke="${color}" stroke-width="0" stroke-linecap="round" stroke-linejoin="round"`
  return faceParts.map((part) => `<g class="m${part}" ${paint}>${face[part]}</g>`).join('')
}
