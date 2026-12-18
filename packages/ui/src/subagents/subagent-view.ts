import {
  formatDuration,
  type Subagent,
  type TranscriptEntry,
  type TranscriptUpdate,
  type Translator,
} from '@dck/core'
import { watchOverflow } from '../kit/scrollbar.ts'
import { h, icon } from '../panel/dom.ts'
import { activityGlyph } from '../panel/glyphs.ts'

const BACK = '<path d="M15 6l-6 6 6 6"/>'

// The view keeps the latest steps; a subagent that works for an hour would otherwise grow the page forever
const MAX_ENTRIES = 1000
// Within this distance of the end the view keeps following; scrolled further up, it stays where it is
const FOLLOW_SLACK = 24

export interface SubagentViewDeps {
  readonly i18n: Translator
  // The back button and Esc: the view closes and the parent tab takes the keys again
  back(): void
  now(): number
}

// What the header names: the parent tab, the subagent, and when it finished, once it has
export interface ShownSubagent {
  readonly tab: string
  readonly subagent: Subagent
  readonly finishedAt?: number
}

// A subagent's transcript over its tab, read only, following the steps as the agent writes them. The tab's
// panes stay alive underneath, painted nothing while it shows
export function createSubagentView(deps: SubagentViewDeps) {
  const { t } = deps.i18n
  const head = h('div', { class: 'sv-head' })
  const log = h('div', { class: 'sv-log scroll', role: 'log', tabindex: '0' })
  const element = h('section', { class: 'subagent-view', hidden: true }, head, log)
  watchOverflow(log)
  let shown: ShownSubagent | undefined
  let host: HTMLElement | undefined
  let clock: ReturnType<typeof setInterval> | undefined

  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    deps.back()
  })

  const elapsed = (info: ShownSubagent) =>
    formatDuration((info.finishedAt ?? deps.now()) - info.subagent.startedAt)

  function renderHead(info: ShownSubagent) {
    const back = h(
      'button',
      {
        type: 'button',
        class: 'sv-back',
        'data-tip': t('subagent.back', { tab: info.tab }),
        'data-tip-key': 'Esc',
      },
      icon(BACK, 14),
      h('span', { class: 'sv-tab' }, info.tab),
    )
    back.addEventListener('click', deps.back)
    const finished = info.finishedAt !== undefined
    const state = finished
      ? t('subagent.finished')
      : t(info.subagent.state === 'needs-you' ? 'subagent.needsYou' : 'subagent.working')
    const glyph = finished ? 'done' : info.subagent.state === 'needs-you' ? 'needs-you' : 'busy'
    head.replaceChildren(
      back,
      h('span', { class: 'sv-sep', 'aria-hidden': 'true' }, '/'),
      h('span', { class: 'sv-type' }, info.subagent.type ?? t('subagent.untitled')),
      info.subagent.task ? h('span', { class: 'sv-task' }, info.subagent.task) : '',
      h('span', { class: 'sv-spacer' }),
      h('span', { class: 'sv-state', 'data-state': glyph }, activityGlyph(glyph), state),
      h('span', { class: 'sv-time' }, elapsed(info)),
      h('span', { class: 'sv-flag' }, t('subagent.readOnly')),
    )
    element.setAttribute('aria-label', info.subagent.type ?? t('subagent.untitled'))
  }

  function entryNode(entry: TranscriptEntry): HTMLElement {
    if (entry.kind === 'tool')
      return h(
        'div',
        { class: 'sv-entry sv-tool' },
        h('span', { class: 'sv-tool-name' }, entry.tool ?? ''),
        h('span', { class: 'sv-tool-input' }, entry.text),
      )
    if (entry.kind === 'result')
      return h(
        'div',
        { class: 'sv-entry sv-result', 'data-error': entry.error ? 'true' : undefined },
        entry.error ? h('span', { class: 'sv-failed' }, t('subagent.failed')) : '',
        entry.text,
      )
    if (entry.kind === 'request')
      return h(
        'div',
        { class: 'sv-entry sv-request' },
        h('span', { class: 'sv-label' }, t('subagent.request')),
        entry.text,
      )
    return h('div', { class: 'sv-entry sv-text' }, entry.text)
  }

  function waiting() {
    log.replaceChildren(h('div', { class: 'sv-note sv-waiting' }, t('subagent.waiting')))
  }

  function stopClock() {
    clearInterval(clock)
    clock = undefined
  }

  // The elapsed time moves only while the view shows a subagent at work
  function startClock() {
    stopClock()
    clock = setInterval(() => {
      const time = head.querySelector('.sv-time')
      if (shown && time) time.textContent = elapsed(shown)
    }, 1000)
  }

  return {
    element,
    isShown: () => shown !== undefined,
    shown: () => shown,
    show(into: HTMLElement, info: ShownSubagent) {
      if (host !== into) {
        host?.removeAttribute('data-subagent-shown')
        into.append(element)
        host = into
      }
      shown = info
      host.setAttribute('data-subagent-shown', '')
      element.hidden = false
      renderHead(info)
      waiting()
      if (info.finishedAt === undefined) startClock()
      else stopClock()
    },
    // The subagent stopped or its agent ended: the header says so and the clock stops; the steps stay
    finish(at: number) {
      if (!shown || shown.finishedAt !== undefined) return
      shown = { ...shown, finishedAt: at }
      stopClock()
      renderHead(shown)
    },
    apply(update: TranscriptUpdate) {
      if (!shown) return
      const following = log.scrollHeight - log.scrollTop - log.clientHeight <= FOLLOW_SLACK
      if (update.reset || log.querySelector('.sv-waiting')) log.replaceChildren()
      if (update.cut) log.append(h('div', { class: 'sv-note' }, t('subagent.cut')))
      log.append(...update.entries.map(entryNode))
      const extra = log.querySelectorAll('.sv-entry').length - MAX_ENTRIES
      for (const old of [...log.querySelectorAll('.sv-entry')].slice(0, Math.max(0, extra)))
        old.remove()
      if (log.childElementCount === 0) waiting()
      if (following) log.scrollTop = log.scrollHeight
    },
    hide() {
      shown = undefined
      stopClock()
      element.hidden = true
      host?.removeAttribute('data-subagent-shown')
      log.replaceChildren()
    },
    focus() {
      log.focus()
    },
    retranslate() {
      if (shown) renderHead(shown)
    },
  }
}

export type SubagentView = ReturnType<typeof createSubagentView>
