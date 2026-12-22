import { contrastRatio, mix, parseHex, type Rgb } from './color.ts'
import type { ThemeName, Tokens } from './tokens.ts'

export interface ContrastCheck {
  readonly name: string
  // The two colors as the theme file names them (`syntax.comment`, `colors.bg`), or the mix CSS makes of them
  readonly foreground: string
  readonly background: string
  readonly ratio: number
  readonly minimum: number
  readonly passes: boolean
}

const TEXT = 4.5
const GRAPHIC = 3

interface Shade {
  readonly ref: string
  readonly rgb: Rgb
}

// Derived fills follow the same mix CSS does with color-mix
export function contrastChecks(tokens: Tokens, theme: ThemeName): readonly ContrastCheck[] {
  const { color, terminal, syntax } = tokens.themes[theme]
  const of = <K extends string>(
    group: string,
    values: Readonly<Record<K, string>>,
    key: K,
  ): Shade => ({ ref: `${group}.${key}`, rgb: parseHex(values[key]) })
  const keys = <K extends string>(values: Readonly<Record<K, string>>) => Object.keys(values) as K[]
  const c = (key: keyof typeof color) => of('colors', color, key)
  const surface = c('surface')
  const fg = c('fg')
  const bg = c('bg')
  const warning = c('warning')
  const mixed = (percent: number, base: Shade): Shade => ({
    ref: `color-mix(${fg.ref} ${percent}%, ${base.ref})`,
    rgb: mix(fg.rgb, base.rgb, percent / 100),
  })
  const sectorIdle = mixed(tokens.mix.sectorIdle, surface)
  const sectorSelected = mixed(tokens.mix.sectorSelected, surface)
  const listSelected = mixed(tokens.mix.listSelected, surface)
  const iconIdle = mixed(tokens.mix.iconIdle, surface)
  const selectedLine = (base: Shade) => mixed(tokens.mix.lineSelected, base)
  const terminalSelected = (percent: number) => mixed(percent, bg)

  const pairs: readonly Pair[] = [
    ['primary text on the window', fg, bg, TEXT],
    // Reverse video (pager and editor status lines) swaps them: the window color on a cell of text color
    ['reverse video in the terminal', bg, fg, TEXT],
    // The block cursor is the text color and the letter under it takes the window color
    ['letter under the block cursor', bg, fg, TEXT],
    ['primary text on the surface', fg, surface, TEXT],
    ['secondary text on the window', c('muted'), bg, TEXT],
    ['secondary text on the surface', c('muted'), surface, TEXT],
    ['active tab', fg, c('tabActive'), TEXT],
    ['idle sector label', fg, sectorIdle, TEXT],
    ['selected sector label', fg, sectorSelected, TEXT],
    ['idle sector icon', iconIdle, sectorIdle, GRAPHIC],
    ['selected sector icon', fg, sectorSelected, GRAPHIC],
    ['selected sector outline', c('muted'), surface, GRAPHIC],
    ['selected list item', fg, listSelected, TEXT],
    ['hold menu overflow cue', c('muted'), surface, GRAPHIC],
    // Inputs fill with the window color inside the surface, so their edge meets both
    ['control border on the surface', c('controlLine'), surface, GRAPHIC],
    ['control border on the window', c('controlLine'), bg, GRAPHIC],
    ['primary button text', c('accentInk'), c('accent'), TEXT],
    ['checked box on the surface', c('accent'), surface, GRAPHIC],
    ['success on the surface', c('success'), surface, TEXT],
    ['warning on the surface', warning, surface, TEXT],
    // The needs you mark sits on the tab bar and on the active tab or the selected row of the tab list
    ['warning mark on the window', warning, bg, GRAPHIC],
    ['warning mark on the active tab', warning, c('tabActive'), GRAPHIC],
    // The current search match is told by its warning outline as well as its tint, and the matches out of
    // view by their marks beside the scrollbar
    ['current search match outline', warning, bg, GRAPHIC],
    ['current search match outline on its tint', warning, c('searchCurrent'), GRAPHIC],
    ['search match mark in the scrollbar', warning, bg, GRAPHIC],
    ['critical on the surface', c('critical'), surface, TEXT],
    // A field that holds no valid entry (Go to line) draws its edge in the critical color on its fill
    ['invalid field edge on the window', c('critical'), bg, GRAPHIC],
    // A diff's code stays primary text on every tint; numbers and signs take the line's own ink
    ['code on an added line', fg, c('diffAdd'), TEXT],
    ['code on an added word', fg, c('diffAddWord'), TEXT],
    ['number on an added line', c('diffAddInk'), c('diffAdd'), TEXT],
    ['added count on the window', c('diffAddInk'), bg, TEXT],
    ['code on a removed line', fg, c('diffRemove'), TEXT],
    ['code on a removed word', fg, c('diffRemoveWord'), TEXT],
    ['number on a removed line', c('diffRemoveInk'), c('diffRemove'), TEXT],
    ['removed count on the window', c('diffRemoveInk'), bg, TEXT],
    // A line selected for a comment draws its code, numbers and sign in the primary text
    ['code on a selected line', fg, selectedLine(bg), TEXT],
    ['code on a selected added line', fg, selectedLine(c('diffAdd')), TEXT],
    ['code on a selected removed line', fg, selectedLine(c('diffRemove')), TEXT],
    // Selected terminal text is always the primary text, with the terminal focused or not
    ['selected terminal text', fg, terminalSelected(tokens.mix.terminalSelection), TEXT],
    [
      'selected terminal text without focus',
      fg,
      terminalSelected(tokens.mix.terminalSelectionInactive),
      TEXT,
    ],
    // The terminal's find outlines its matches and leaves their text on the window; the current one is also
    // the selection, which loses the focus to the find field
    ['search match outline in the terminal', c('controlLine'), bg, GRAPHIC],
    ['current match outline in the terminal', warning, bg, GRAPHIC],
    [
      'current match outline in the terminal on the selection',
      warning,
      terminalSelected(tokens.mix.terminalSelection),
      GRAPHIC,
    ],
    [
      'current match outline in the terminal on the selection without focus',
      warning,
      terminalSelected(tokens.mix.terminalSelectionInactive),
      GRAPHIC,
    ],
    // A file's state is a letter (M, A, D...) in the ink of its counts, on the index (the window) and on
    // a file's header (the surface); a selected row turns it to primary text, renamed is secondary text
    ['modified file letter on the window', warning, bg, TEXT],
    ['modified file letter on the surface', warning, surface, TEXT],
    ['added file letter on the window', c('diffAddInk'), bg, TEXT],
    ['added file letter on the surface', c('diffAddInk'), surface, TEXT],
    ['deleted file letter on the window', c('diffRemoveInk'), bg, TEXT],
    ['deleted file letter on the surface', c('diffRemoveInk'), surface, TEXT],
  ]

  // The dark theme's black serves as background for colored text and is not read as text
  const exempt = new Set(theme === 'dark' ? ['black'] : [])
  const ansi = keys(terminal)
    .filter((name) => !exempt.has(name))
    .map(
      (name) =>
        [`terminal ${name} on the window`, of('terminal', terminal, name), bg, TEXT] as const,
    )

  // Every text the editor draws, the plain text and each syntax role, comments included, on every ground it
  // can sit on: the window, a selection (focused or not, and a matching bracket: one tint), a search match
  // and the current one, the lines a merge took from the disk, the sides of Compare and a Markdown preview's
  // code block. The indent guides
  // are decorative
  const { indentGuide: _decorative, ...roles } = syntax
  const grounds: ReadonlyArray<readonly [string, Shade]> = [
    ['the editor', bg],
    ['a selection', selectedLine(bg)],
    ['a search match', c('searchMatch')],
    ['the current search match', c('searchCurrent')],
    ['a line from the disk', c('diffAdd')],
    ['a removed line', c('diffRemove')],
    // A code block of the Markdown preview sits on the surface
    ['a code block of the preview', surface],
  ]
  const texts: ReadonlyArray<readonly [string, Shade]> = [
    ['plain text', fg],
    ...keys(roles).map((name) => [name, of('syntax', roles, name)] as const),
  ]
  const code = texts.flatMap(([name, text]) =>
    grounds.map(
      ([ground, background]) => [`syntax ${name} on ${ground}`, text, background, TEXT] as const,
    ),
  )

  return [...pairs, ...ansi, ...code].map(measure)
}

type Pair = readonly [string, Shade, Shade, number]

function measure([name, foreground, background, minimum]: Pair): ContrastCheck {
  const ratio = contrastRatio(foreground.rgb, background.rgb)
  return {
    name,
    foreground: foreground.ref,
    background: background.ref,
    ratio,
    minimum,
    passes: ratio >= minimum,
  }
}

// Shares of the glass and of the state's tint over the face while the visor is down (the art's opacities)
export const MASCOT_GLASS = 0.34
export const MASCOT_TINT = 0.1

// The mascot's art is the same in every theme: its face carries the state on the visor, and its helmet edge
// meets the panel of the built-in dark and light themes (the light one draws the control border around it)
export function mascotContrastChecks(tokens: Tokens): readonly ContrastCheck[] {
  const { mascot } = tokens
  const shade = (ref: string, hex: string): Shade => ({ ref, rgb: parseHex(hex) })
  const visor = shade('mascot.visor', mascot.visor)
  const glass = shade('mascot.glass', mascot.glass)
  const faces = Object.entries(mascot.face).map(([name, hex]) => shade(`mascot.face.${name}`, hex))
  const helmets = Object.entries(mascot.helmet).map(([name, hex]) =>
    shade(`mascot.helmet.${name}`, hex),
  )
  // What shows through the glass: the glass over the color, then the state's tint over both
  const behindGlass = (color: Shade, tint: Shade): Shade => ({
    ref: `${color.ref} behind the glass`,
    rgb: mix(tint.rgb, mix(glass.rgb, color.rgb, MASCOT_GLASS), MASCOT_TINT),
  })
  const working = shade('mascot.face.working', mascot.face.working)
  const dark = tokens.themes.dark.color
  const light = tokens.themes.light.color
  const pairs: Pair[] = [
    ...faces.map((face): Pair => [`${face.ref} on the visor`, face, visor, GRAPHIC]),
    // The visor closes over the working face; the quiet one's stops above its eyes
    [
      'working face behind the glass',
      behindGlass(working, working),
      behindGlass(visor, working),
      GRAPHIC,
    ],
    ...helmets.map((helmet): Pair => [`${helmet.ref} around the visor`, helmet, visor, GRAPHIC]),
    ...helmets.map(
      (helmet): Pair => [
        `${helmet.ref} on the dark panel`,
        helmet,
        shade('dark colors.surface', dark.surface),
        GRAPHIC,
      ],
    ),
    // The microphone's arm is drawn alone on the panel, in every row's own color
    ...(['dark', 'light'] as const).map(
      (theme): Pair => [
        `mascot.microphone on the ${theme} panel`,
        shade('mascot.microphone', mascot.microphone),
        shade(`${theme} colors.surface`, tokens.themes[theme].color.surface),
        GRAPHIC,
      ],
    ),
    [
      'helmet edge on the light panel',
      shade('light colors.controlLine', light.controlLine),
      shade('light colors.surface', light.surface),
      GRAPHIC,
    ],
  ]
  return pairs.map(measure)
}
