import {
  AGENT_COMMANDS,
  type ConversationPage,
  type ConversationQuery,
  folderName,
  type PastConversation,
  type Translator,
} from '@dck/core'
import { h } from './dom.ts'
import { agoText } from './format.ts'
import type { PanelSection } from './panel.ts'

export interface HistorySource {
  list(query: ConversationQuery): Promise<ConversationPage>
  // The active tab's project folder, to offer only its conversations; undefined without one
  folder(): Promise<string | undefined>
  resume(conversation: PastConversation): void
  // Called after a mouse click, so the terminal receives keys again
  afterPointer(): void
  now(): number
}

type Scope = 'folder' | 'all'

export const HISTORY_PAGE = 20
// Two lines of text; the list draws only the rows in view, so they all have this height
export const HISTORY_ROW_PX = 44
const OVERSCAN = 4
const SEARCH_PAUSE_MS = 150
// Opening the section again within this time shows what it read, without listing the folders again
const STALE_MS = 60_000

const ICON = '<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>'

// The agents' past conversations in the side panel: nothing is read until the section opens, then a page
// at a time; a row opens a new tab that resumes the conversation
export function createHistorySection(source: HistorySource, i18n: Translator) {
  let search = ''
  let scope: Scope | undefined
  let folder: string | undefined
  let limit = HISTORY_PAGE
  let page: ConversationPage | undefined
  let loading = false
  let loadedAt = Number.NEGATIVE_INFINITY
  let request = 0
  // The panel's own list, the one scrollbar: the section grows inside it rather than scrolling itself
  let scroller: HTMLElement | null = null
  let searchTimer: ReturnType<typeof setTimeout> | undefined
  const rows = new Map<number, HTMLElement>()

  const input = h('input', {
    class: 'vinput hsearch',
    type: 'text',
    spellcheck: 'false',
    autocomplete: 'off',
    'data-focus': 'history-search',
  })
  const folderButton = h('button', {
    type: 'button',
    class: 'vbtn',
    'data-focus': 'history-folder',
  })
  const allButton = h('button', { type: 'button', class: 'vbtn', 'data-focus': 'history-all' })
  const scopes = h('div', { class: 'hscope', role: 'group' }, folderButton, allButton)
  const space = h('div', { class: 'hspace' })
  const list = h('div', { class: 'hlist' }, space)
  list.style.setProperty('--hist-row', `${HISTORY_ROW_PX}px`)
  const status = h('p', { class: 'muted hstatus', role: 'status' })
  const more = h('button', { type: 'button', class: 'vbtn hmore', 'data-focus': 'history-more' })
  const node = h('div', { class: 'hist' }, input, scopes, list, status, more)

  const items = () => page?.items ?? []
  const currentScope = (): Scope => (folder === undefined ? 'all' : (scope ?? 'folder'))

  function translate() {
    input.placeholder = i18n.t('history.search')
    input.setAttribute('aria-label', i18n.t('history.search'))
    scopes.setAttribute('aria-label', i18n.t('history.scope'))
    folderButton.textContent = i18n.t('history.scope.folder')
    allButton.textContent = i18n.t('history.scope.all')
    more.textContent = i18n.t('history.more')
  }

  function statusText(): string {
    if (loading && !page) return i18n.t('history.loading')
    if (items().length > 0) return ''
    if (search.trim() !== '') return i18n.t('history.noMatch')
    return currentScope() === 'folder' ? i18n.t('history.emptyFolder') : i18n.t('history.empty')
  }

  function meta(conversation: PastConversation): string {
    const ago = agoText(i18n, source.now() / 1000, conversation.updatedAt / 1000)
    return [conversation.cwd && folderName(conversation.cwd), conversation.branch, ago]
      .filter(Boolean)
      .join(' · ')
  }

  function row(conversation: PastConversation, index: number): HTMLElement {
    const element = h(
      'button',
      {
        type: 'button',
        class: 'hrow',
        'data-index': String(index),
        'data-focus': `history-${conversation.agent}-${conversation.id}`,
      },
      h(
        'span',
        { class: 'stext' },
        h('span', { class: 'hname' }, conversation.title),
        h('span', { class: 'hmeta' }, meta(conversation)),
      ),
      h('span', { class: 'smeta' }, AGENT_COMMANDS[conversation.agent]),
    )
    element.style.top = `${index * HISTORY_ROW_PX}px`
    return element
  }

  // The part of the list inside the panel's view, in pixels from the list's top
  function inView(): { top: number; height: number } {
    if (!scroller) return { top: 0, height: window.innerHeight }
    const top = scroller.getBoundingClientRect().top - list.getBoundingClientRect().top
    return { top: Math.max(0, top), height: scroller.clientHeight }
  }

  // Only the rows in the panel's view exist (and `ensure`, a row about to take the focus); a row still in
  // view keeps its element, and with it the focus
  function drawRows(ensure?: number) {
    const all = items()
    const view = inView()
    let start = Math.max(0, Math.floor(view.top / HISTORY_ROW_PX) - OVERSCAN)
    let end = Math.min(all.length, Math.ceil((view.top + view.height) / HISTORY_ROW_PX) + OVERSCAN)
    if (ensure !== undefined) {
      start = Math.min(start, ensure)
      end = Math.max(end, ensure + 1)
    }
    for (const [index, element] of rows) {
      const conversation = all[index]
      const key = conversation && `history-${conversation.agent}-${conversation.id}`
      if (index < start || index >= end || element.dataset.focus !== key) {
        element.remove()
        rows.delete(index)
      }
    }
    for (let index = start; index < end; index++) {
      const conversation = all[index]
      if (!conversation || rows.has(index)) continue
      const element = row(conversation, index)
      rows.set(index, element)
      space.append(element)
    }
  }

  function draw() {
    const all = items()
    space.style.height = `${all.length * HISTORY_ROW_PX}px`
    list.hidden = all.length === 0
    folderButton.disabled = folder === undefined
    folderButton.setAttribute('aria-pressed', String(currentScope() === 'folder'))
    allButton.setAttribute('aria-pressed', String(currentScope() === 'all'))
    status.textContent = statusText()
    status.hidden = status.textContent === ''
    more.hidden = !page?.more
    more.disabled = loading
    drawRows()
  }

  async function load() {
    const ticket = ++request
    loading = true
    draw()
    const query: ConversationQuery = {
      search,
      limit,
      ...(currentScope() === 'folder' && folder !== undefined ? { within: folder } : {}),
    }
    const answer = await source.list(query)
    if (ticket !== request) return
    page = answer
    loading = false
    loadedAt = source.now()
    draw()
  }

  function restart() {
    limit = HISTORY_PAGE
    void load()
  }

  function focusRow(index: number) {
    const all = items()
    if (index < 0) {
      input.focus()
      return
    }
    if (index >= all.length) return
    drawRows(index)
    // Focusing brings the row into the panel's view, and the scroll draws the rows around it
    rows.get(index)?.focus()
  }

  input.addEventListener('input', () => {
    search = input.value
    clearTimeout(searchTimer)
    searchTimer = setTimeout(restart, SEARCH_PAUSE_MS)
  })
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown') return
    event.preventDefault()
    focusRow(0)
  })
  const onScroll = () => drawRows()
  list.addEventListener('keydown', (event) => {
    const index = Number((event.target as HTMLElement).dataset.index)
    if (Number.isNaN(index) || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
    event.preventDefault()
    focusRow(index + (event.key === 'ArrowDown' ? 1 : -1))
  })
  list.addEventListener('click', (event) => {
    const element = (event.target as Element).closest<HTMLElement>('.hrow')
    const conversation = items()[Number(element?.dataset.index)]
    if (!conversation) return
    source.resume(conversation)
    if (event.detail > 0) source.afterPointer()
  })
  for (const [button, value] of [
    [folderButton, 'folder'],
    [allButton, 'all'],
  ] as const) {
    button.addEventListener('click', () => {
      if (currentScope() === value) return
      scope = value
      restart()
    })
  }
  more.addEventListener('click', () => {
    limit += HISTORY_PAGE
    void load()
  })

  translate()
  draw()

  const section: PanelSection & {
    // The section is open: reads again when the folder changed or what it shows is old
    wake(): void
    focusSearch(): void
    retranslate(): void
  } = {
    id: 'history',
    get label() {
      return i18n.t('history.label')
    },
    icon: ICON,
    expandedByDefault: false,
    summary: () => '',
    waiting: () => 0,
    body: () => h('div', { class: 'hslot' }),
    mount(body) {
      body.replaceChildren(node)
      // Each redraw builds a new panel list, with the scroll it had
      scroller?.removeEventListener('scroll', onScroll)
      scroller = body.closest('.pscroll')
      scroller?.addEventListener('scroll', onScroll, { passive: true })
      drawRows()
    },
    wake() {
      void source.folder().then((next) => {
        const moved = next !== folder
        folder = next
        if ((moved && currentScope() === 'folder') || source.now() - loadedAt > STALE_MS) restart()
      })
    },
    focusSearch() {
      input.focus()
      input.select()
    },
    retranslate() {
      translate()
      draw()
      for (const element of rows.values()) element.remove()
      rows.clear()
      drawRows()
    },
  }
  return section
}
