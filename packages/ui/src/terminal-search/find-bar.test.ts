// @vitest-environment happy-dom
import type { ISearchOptions, ISearchResultChangeEvent } from '@xterm/addon-search'
import { describe, expect, it } from 'vitest'
import { createFindBar, type FindTexts, HIGHLIGHT_LIMIT, type SearchEngine } from './find-bar.ts'

const texts: FindTexts = {
  find: 'Find',
  next: 'Next match',
  previous: 'Previous match',
  matchCase: 'Match case',
  close: 'Close search',
  none: 'No results',
  count: (current, total, more) => `${current} of ${total}${more ? '+' : ''}`,
  total: (total, more) => `${total}${more ? '+' : ''} results`,
}

interface Search {
  readonly direction: 'next' | 'previous'
  readonly term: string
  readonly options: ISearchOptions | undefined
}

// The search addon at its boundary: it records each search and answers with the results it is given
function fakeEngine() {
  const searches: Search[] = []
  let clears = 0
  let listener: ((event: ISearchResultChangeEvent) => void) | undefined
  let answer: ISearchResultChangeEvent = { resultIndex: 0, resultCount: 1 }
  const engine: SearchEngine = {
    findNext(term, options) {
      searches.push({ direction: 'next', term, options })
      listener?.(answer)
      return answer.resultCount > 0
    },
    findPrevious(term, options) {
      searches.push({ direction: 'previous', term, options })
      listener?.(answer)
      return answer.resultCount > 0
    },
    clearDecorations() {
      clears += 1
    },
    onDidChangeResults(next) {
      listener = next
      return { dispose: () => undefined }
    },
  }
  return {
    engine,
    searches,
    clears: () => clears,
    answer(next: ISearchResultChangeEvent) {
      answer = next
    },
  }
}

function setup(selection = '') {
  const host = document.createElement('div')
  const terminal = document.createElement('textarea')
  document.body.replaceChildren(host, terminal)
  const fake = fakeEngine()
  let loads = 0
  const shown: boolean[] = []
  const bar = createFindBar({
    host,
    texts: () => texts,
    selection: () => selection,
    focusTerminal: () => terminal.focus(),
    load: async () => {
      loads += 1
      return fake.engine
    },
    onShownChange: (value) => void shown.push(value),
  })
  const part = <T extends Element>(selector: string) => {
    const found = host.querySelector<T>(selector)
    if (!found) throw new Error(`invariant: ${selector} is drawn`)
    return found
  }
  const field = () => part<HTMLInputElement>('.fv-find-field')
  const type = (value: string) => {
    field().value = value
    field().dispatchEvent(new Event('input'))
  }
  const press = (key: string, shiftKey = false) => {
    const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
    field().dispatchEvent(event)
    return event
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  return {
    bar,
    host,
    terminal,
    fake,
    shown,
    part,
    field,
    type,
    press,
    settle,
    loads: () => loads,
  }
}

describe('createFindBar', () => {
  it('should show the bar with its field focused and load the addon once when it opens twice', async () => {
    // Arrange
    const { bar, part, field, settle, loads, shown } = setup()

    // Act
    bar.open()
    await settle()
    bar.open()
    await settle()

    // Assert
    expect(part<HTMLElement>('.terminal-search').hidden).toBe(false)
    expect(document.activeElement).toBe(field())
    expect(loads()).toBe(1)
    expect(shown).toEqual([true])
    expect(bar.isOpen()).toBe(true)
  })

  it('should draw nothing and load nothing when the bar was never opened', () => {
    // Arrange
    const { host, loads } = setup()

    // Act
    const drawn = host.querySelector('.terminal-search')

    // Assert
    expect(drawn).toBeNull()
    expect(loads()).toBe(0)
  })

  it('should prefill the field with the selection and search it when the terminal has a selection', async () => {
    // Arrange
    const { bar, field, fake, settle } = setup('needle-one')

    // Act
    bar.open()
    await settle()

    // Assert
    expect(field().value).toBe('needle-one')
    expect(field().selectionStart).toBe(0)
    expect(field().selectionEnd).toBe('needle-one'.length)
    expect(fake.searches.at(-1)).toMatchObject({ direction: 'next', term: 'needle-one' })
  })

  it('should keep the field empty when the selection spans lines', async () => {
    // Arrange
    const { bar, field, settle } = setup('one\ntwo')

    // Act
    bar.open()
    await settle()

    // Assert
    expect(field().value).toBe('')
  })

  it('should keep what the user typed and select it when the bar opens again from its own field', async () => {
    // Arrange
    const { bar, field, type, settle } = setup('selected')
    bar.open()
    await settle()
    type('typed')

    // Act
    bar.open()

    // Assert
    expect(field().value).toBe('typed')
    expect(field().selectionStart).toBe(0)
    expect(field().selectionEnd).toBe('typed'.length)
  })

  it('should go to the next match on Enter and the previous one on Shift+Enter when the field has a query', async () => {
    // Arrange
    const { bar, type, press, fake, settle } = setup()
    bar.open()
    await settle()
    type('needle')

    // Act
    const enter = press('Enter')
    press('Enter', true)

    // Assert
    expect(enter.defaultPrevented).toBe(true)
    expect(fake.searches.slice(-3)).toEqual([
      {
        direction: 'next',
        term: 'needle',
        options: expect.objectContaining({ incremental: true }),
      },
      {
        direction: 'next',
        term: 'needle',
        options: expect.objectContaining({ incremental: false }),
      },
      { direction: 'previous', term: 'needle', options: expect.anything() },
    ])
  })

  it('should step through the matches with the arrow buttons when they are clicked', async () => {
    // Arrange
    const { bar, type, part, fake, settle } = setup()
    bar.open()
    await settle()
    type('needle')
    const [previous, next] = [
      ...part<HTMLElement>('.terminal-search').querySelectorAll<HTMLButtonElement>(
        '.fv-search-icon',
      ),
    ]

    // Act
    next?.click()
    previous?.click()

    // Assert
    expect(fake.searches.slice(-2).map((search) => search.direction)).toEqual(['next', 'previous'])
  })

  it('should show which match is current out of how many when the addon reports results', async () => {
    // Arrange
    const { bar, type, part, fake, settle } = setup()
    bar.open()
    await settle()
    fake.answer({ resultIndex: 2, resultCount: 12 })

    // Act
    type('needle')

    // Assert
    expect(part('.fv-search-count').textContent).toBe('3 of 12')
    expect(part('.fv-find-box').hasAttribute('data-invalid')).toBe(false)
  })

  it('should say there are no results and mark the field when nothing matches', async () => {
    // Arrange
    const { bar, type, part, fake, settle } = setup()
    bar.open()
    await settle()
    fake.answer({ resultIndex: -1, resultCount: 0 })

    // Act
    type('absent')

    // Assert
    expect(part('.fv-search-count').textContent).toBe('No results')
    expect(part('.fv-find-box').hasAttribute('data-invalid')).toBe(true)
  })

  it('should count up to the highlight limit with a plus when the matches reach it', async () => {
    // Arrange
    const { bar, type, part, fake, settle } = setup()
    bar.open()
    await settle()

    // Act
    fake.answer({ resultIndex: 4, resultCount: HIGHLIGHT_LIMIT })
    type('e')
    const placed = part('.fv-search-count').textContent
    fake.answer({ resultIndex: -1, resultCount: HIGHLIGHT_LIMIT })
    type('ee')
    const beyond = part('.fv-search-count').textContent

    // Assert
    expect(placed).toBe(`5 of ${HIGHLIGHT_LIMIT}+`)
    expect(beyond).toBe(`${HIGHLIGHT_LIMIT}+ results`)
  })

  it('should clear the highlights and the count when the field is emptied', async () => {
    // Arrange
    const { bar, type, part, fake, settle } = setup()
    bar.open()
    await settle()
    type('needle')
    const before = fake.clears()

    // Act
    type('')

    // Assert
    expect(fake.clears()).toBe(before + 1)
    expect(part('.fv-search-count').textContent).toBe('')
  })

  it('should search with the case as typed when the case toggle is pressed', async () => {
    // Arrange
    const { bar, type, part, fake, settle } = setup()
    bar.open()
    await settle()
    type('Needle')
    const toggle = part<HTMLButtonElement>('.fv-search-toggle')

    // Act
    toggle.click()

    // Assert
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(fake.searches.at(-1)?.options?.caseSensitive).toBe(true)
    expect(fake.searches.at(-2)?.options?.caseSensitive).toBe(false)
  })

  it('should close, clear the highlights and give the keys back to the terminal when Esc is pressed', async () => {
    // Arrange
    const { bar, type, press, part, fake, terminal, shown, settle } = setup()
    bar.open()
    await settle()
    type('needle')
    const before = fake.clears()

    // Act
    const event = press('Escape')

    // Assert
    expect(event.defaultPrevented).toBe(true)
    expect(part<HTMLElement>('.terminal-search').hidden).toBe(true)
    expect(fake.clears()).toBe(before + 1)
    expect(document.activeElement).toBe(terminal)
    expect(shown).toEqual([true, false])
    expect(bar.isOpen()).toBe(false)
  })

  it('should search the kept query again when the bar opens after closing', async () => {
    // Arrange
    const { bar, type, press, fake, field, settle } = setup()
    bar.open()
    await settle()
    type('needle')
    press('Escape')

    // Act
    bar.open()

    // Assert
    expect(field().value).toBe('needle')
    expect(fake.searches.at(-1)).toMatchObject({ direction: 'next', term: 'needle' })
  })

  it('should keep a click on the bar from reaching the terminal pane when it is pressed', async () => {
    // Arrange
    const { bar, host, field, settle } = setup()
    bar.open()
    await settle()
    const reached: string[] = []
    for (const type of ['mousedown', 'contextmenu', 'auxclick'])
      host.addEventListener(type, () => void reached.push(type))

    // Act
    for (const type of ['mousedown', 'contextmenu', 'auxclick'])
      field().dispatchEvent(new MouseEvent(type, { bubbles: true }))

    // Assert
    expect(reached).toEqual([])
  })

  it('should give every button a tooltip and the keys of its action when the bar is drawn', async () => {
    // Arrange
    const { bar, part, settle } = setup()

    // Act
    bar.open()
    await settle()
    const buttons = [...part('.terminal-search').querySelectorAll('button')]

    // Assert
    expect(buttons.map((button) => button.getAttribute('data-tip'))).toEqual([
      'Match case',
      'Previous match',
      'Next match',
      'Close search',
    ])
    expect(buttons.map((button) => button.getAttribute('data-tip-key'))).toEqual([
      null,
      'Shift+Enter',
      'Enter',
      'Esc',
    ])
    expect(buttons.some((button) => button.hasAttribute('title'))).toBe(false)
  })
})
