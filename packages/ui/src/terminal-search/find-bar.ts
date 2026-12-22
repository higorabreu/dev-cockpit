import type { ISearchOptions, ISearchResultChangeEvent, SearchAddon } from '@xterm/addon-search'
import { fieldBox, focusField, slideIn } from '../editor/find-field.ts'
import { h, icon } from '../panel/dom.ts'

// What the bar asks of the search addon; the tests fake it here
export type SearchEngine = Pick<
  SearchAddon,
  'findNext' | 'findPrevious' | 'clearDecorations' | 'onDidChangeResults'
>

// What the bar says, from the catalogs
export interface FindTexts {
  readonly find: string
  readonly next: string
  readonly previous: string
  readonly matchCase: string
  readonly close: string
  readonly none: string
  count(current: number, total: number, more: boolean): string
  // The matches when none of them is the current one
  total(total: number, more: boolean): string
}

export interface FindBarDeps {
  // The terminal's pane: the bar floats over its top right corner and never resizes its grid
  readonly host: HTMLElement
  texts(): FindTexts
  // The terminal's selected text, empty when nothing is selected
  selection(): string
  focusTerminal(): void
  // The search addon, loaded into the terminal on the first open only
  load(): Promise<SearchEngine>
  onShownChange?(shown: boolean): void
}

// Past this the addon stops highlighting and counting, so a huge scrollback never fills the screen with marks
export const HIGHLIGHT_LIMIT = 1000

// A selection on one line becomes the query, as in the editor's find; a longer one is no query
const MAX_SEED = 200

// Outlines only, in the theme's variables: a fill would sit under any of the sixteen program colors and
// the current match already takes the terminal's selection
const DECORATIONS = {
  matchBorder: 'var(--control-line)',
  matchOverviewRuler: 'var(--control-line)',
  activeMatchBorder: 'var(--warning)',
  activeMatchColorOverviewRuler: 'var(--warning)',
} as const

const ICONS = {
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  down: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
} as const

interface Built {
  readonly root: HTMLElement
  readonly field: HTMLInputElement
  readonly box: HTMLElement
  readonly count: HTMLElement
  readonly matchCase: HTMLButtonElement
}

// The find widget at the top right of a terminal, as VS Code's: the query with its case toggle, the count,
// previous, next and close. Enter and Shift+Enter step through the matches, Esc gives the keys back
export function createFindBar(deps: FindBarDeps) {
  let built: Built | undefined
  let engine: SearchEngine | undefined
  let requested = false
  let disposed = false

  const shown = () => built !== undefined && !built.root.hidden

  function options(incremental: boolean): ISearchOptions {
    const caseSensitive = built?.matchCase.getAttribute('aria-pressed') === 'true'
    return { caseSensitive, incremental, decorations: DECORATIONS }
  }

  function showCount(results: ISearchResultChangeEvent | undefined) {
    if (!built) return
    const t = deps.texts()
    const { count, box } = built
    if (!results || built.field.value === '') {
      count.textContent = ''
      box.removeAttribute('data-invalid')
      return
    }
    const { resultIndex, resultCount } = results
    const more = resultCount >= HIGHLIGHT_LIMIT
    if (resultCount === 0) count.textContent = t.none
    else if (resultIndex < 0) count.textContent = t.total(resultCount, more)
    else count.textContent = t.count(resultIndex + 1, resultCount, more)
    // No match: the field's edge in the critical color, and the count says it in words
    box.toggleAttribute('data-invalid', resultCount === 0)
  }

  // Typing grows the current match in place; Enter and the arrows move to the next or previous one
  function search(direction: 'next' | 'previous', incremental = false) {
    if (!built || !engine) return
    const term = built.field.value
    if (term === '') {
      engine.clearDecorations()
      showCount(undefined)
      return
    }
    if (direction === 'next') engine.findNext(term, options(incremental))
    else engine.findPrevious(term, options(false))
  }

  function build(): Built {
    const t = deps.texts()
    const field = h('input', {
      class: 'fv-find-field',
      type: 'text',
      placeholder: t.find,
      'aria-label': t.find,
      spellcheck: 'false',
      autocomplete: 'off',
    })
    const matchCase = h(
      'button',
      {
        type: 'button',
        class: 'fv-search-toggle',
        'aria-pressed': 'false',
        'aria-label': t.matchCase,
        'data-tip': t.matchCase,
      },
      'Aa',
    )
    const button = (svg: string, label: string, key: string) =>
      h(
        'button',
        {
          type: 'button',
          class: 'fv-search-icon',
          'aria-label': label,
          'data-tip': label,
          'data-tip-key': key,
        },
        icon(svg, 14),
      )
    const previous = button(ICONS.up, t.previous, 'Shift+Enter')
    const next = button(ICONS.down, t.next, 'Enter')
    const close = button(ICONS.close, t.close, 'Esc')
    const count = h('span', { class: 'fv-search-count', role: 'status' })
    const box = fieldBox(field, h('span', { class: 'fv-find-toggles' }, matchCase))
    const root = h(
      'div',
      { class: 'terminal-search', role: 'search' },
      box,
      count,
      previous,
      next,
      close,
    )

    field.addEventListener('input', () => search('next', true))
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      search(event.shiftKey ? 'previous' : 'next')
    })
    root.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      hide()
    })
    // The pane pastes on a right or middle click and copies the selection on a left one: not over the bar
    for (const type of ['mousedown', 'contextmenu', 'auxclick'])
      root.addEventListener(type, (event) => event.stopPropagation())
    matchCase.addEventListener('click', () => {
      matchCase.setAttribute(
        'aria-pressed',
        String(matchCase.getAttribute('aria-pressed') !== 'true'),
      )
      search('next', true)
    })
    previous.addEventListener('click', () => search('previous'))
    next.addEventListener('click', () => search('next'))
    close.addEventListener('click', hide)

    root.hidden = true
    deps.host.append(root)
    return { root, field, box, count, matchCase }
  }

  function attach(loaded: SearchEngine) {
    if (disposed) return
    engine = loaded
    loaded.onDidChangeResults(showCount)
    if (shown()) search('next', true)
  }

  // Open, or open already, the field takes the keys with its text selected; from the terminal, a selection
  // on one line becomes the query first (from the bar, what the user typed stays)
  function open() {
    built ??= build()
    const fromTerminal = !built.root.contains(document.activeElement)
    const seed = fromTerminal ? deps.selection() : ''
    const seeded = seed !== '' && seed.length <= MAX_SEED && !/[\r\n]/.test(seed)
    if (seeded) built.field.value = seed
    const opening = built.root.hidden
    built.root.hidden = false
    if (opening) {
      slideIn(built.root)
      deps.onShownChange?.(true)
    }
    focusField(built.field)
    if (engine) {
      if (opening || seeded) search('next', true)
    } else if (!requested) {
      requested = true
      void deps.load().then(attach)
    }
  }

  function hide() {
    if (!built || built.root.hidden) return
    built.root.hidden = true
    engine?.clearDecorations()
    showCount(undefined)
    deps.onShownChange?.(false)
    deps.focusTerminal()
  }

  return {
    open,
    close: hide,
    isOpen: shown,
    dispose() {
      disposed = true
    },
  }
}
