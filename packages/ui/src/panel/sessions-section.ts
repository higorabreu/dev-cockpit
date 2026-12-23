import {
  type AgentState,
  type FinishedCommand,
  formatDuration,
  type HelmetColor,
  type MascotState,
  mascotState,
  nextHelmet,
  type SessionActivityInfo,
  type Subagent,
  type Translator,
  UNKNOWN_FOREGROUND,
} from '@dck/core'
import { createMascot, setMascotHelmet, setMascotState } from '../mascot/mascot.ts'
import { h, icon } from './dom.ts'
import { activityGlyph } from './glyphs.ts'
import type { PanelSection } from './panel.ts'

export interface SessionsSource {
  tabs(): readonly { id: string; label: string; helmet?: HelmetColor }[]
  activeId(): string | undefined
  info(id: string): SessionActivityInfo | undefined
  // What the tab's agent last signalled, while it runs in the foreground
  agent(id: string): AgentState | undefined
  // Something finished out of sight and the user has not seen it yet
  finished(id: string): FinishedCommand | undefined
  // An agent stopped to ask and the user has not seen it yet
  needsYou(id: string): boolean
  finishedCount(): number
  select(id: string): void
  // The subagents the tab's agent runs now, in the order they started
  subagents(id: string): readonly Subagent[]
  // Opens a subagent's live view over its tab
  openSubagent(tabId: string, key: string): void
  now(): number
  // Draws the list again, after a row folded or unfolded
  render(): void
}

const RANK = { agent: 0, busy: 1, idle: 2 } as const
const folder = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path

function mascotOf(
  info: SessionActivityInfo | undefined,
  agent: AgentState | undefined,
  asks: boolean,
  done: boolean,
): MascotState {
  const attention = asks ? 'needs-you' : done ? 'finished' : undefined
  return mascotState({
    ...(info ? { activity: info.activity } : {}),
    ...(agent ? { agent } : {}),
    ...(attention ? { attention } : {}),
  })
}

function describe(
  i18n: Translator,
  info: SessionActivityInfo | undefined,
  agent: AgentState | undefined,
) {
  if (!info) return i18n.t('sessions.noInfo')
  if (info.activity === 'busy') {
    return info.process === UNKNOWN_FOREGROUND
      ? i18n.t('sessions.busyUnknown')
      : i18n.t('sessions.busy', { process: info.process })
  }
  if (info.activity === 'agent') {
    const name = info.agent?.name ?? info.process
    // Said like its face: at work, waiting for the user, or running without telling
    if (agent === 'working') return i18n.t('sessions.agentWorking', { agent: name })
    if (agent === 'your-turn') return i18n.t('sessions.agentTurn', { agent: name })
    return i18n.t('sessions.agent', { agent: name })
  }
  return i18n.t('sessions.idle')
}

// Named like the agent's other rows when the tab runs a known agent
function describeAsk(i18n: Translator, info: SessionActivityInfo | undefined) {
  if (info?.activity !== 'agent') return i18n.t('sessions.needsYou')
  return i18n.t('sessions.agentNeedsYou', { agent: info.agent?.name ?? info.process })
}

function describeFinished(i18n: Translator, done: FinishedCommand) {
  const duration = formatDuration(done.durationMs)
  // The mascot and the row already say it was the agent
  return done.source === 'agent' || done.process === UNKNOWN_FOREGROUND
    ? i18n.t('sessions.finishedUnknown', { duration })
    : i18n.t('sessions.finished', { process: done.process, duration })
}

const CHEVRON = '<path d="M9 6l6 6-6 6"/>'

// Elapsed time is written after each redraw and on each refresh, so the ticking clock never counts as a
// change that rebuilds the list (and drops the tooltip under the mouse)
function writeTimes(root: ParentNode, now: number) {
  for (const time of root.querySelectorAll<HTMLElement>('.subtime[data-since]'))
    time.textContent = formatDuration(now - Number(time.dataset.since))
}

export function createSessionsSection(
  source: SessionsSource,
  i18n: Translator,
): PanelSection & { tick(): void } {
  // One figure per tab, kept across redraws so a new state turns the same head from where it is
  const mascots = new Map<string, SVGSVGElement>()
  // Tabs whose subagents the user unfolded, and the one that just did, which fades in once
  const unfolded = new Set<string>()
  let entering: string | undefined

  function toggle(tabId: string, open = !unfolded.has(tabId)) {
    if (open === unfolded.has(tabId)) return
    if (open) unfolded.add(tabId)
    else unfolded.delete(tabId)
    entering = open ? tabId : undefined
    source.render()
  }

  function chevron(tabId: string, count: number) {
    const open = unfolded.has(tabId)
    const action = i18n.t(open ? 'sessions.subagents.hide' : 'sessions.subagents.show')
    const button = h(
      'button',
      {
        type: 'button',
        class: 'subtoggle',
        'data-focus': `subtoggle-${tabId}`,
        'aria-expanded': String(open),
        'aria-controls': `subs-${tabId}`,
        'aria-label': `${action}, ${i18n.plural('sessions.subagents.count', count)}`,
        'data-tip': action,
      },
      icon(CHEVRON, 12, 'subtoggle-icon'),
    )
    button.addEventListener('click', () => toggle(tabId))
    button.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
      event.preventDefault()
      toggle(tabId, event.key === 'ArrowRight')
    })
    return button
  }

  function subagentRow(tabId: string, subagent: Subagent) {
    const state = i18n.t(subagent.state === 'needs-you' ? 'subagent.needsYou' : 'subagent.working')
    const glyph = h(
      'span',
      { class: 'subglyph', role: 'img', 'aria-label': state, 'data-tip': state },
      activityGlyph(subagent.state === 'needs-you' ? 'needs-you' : 'busy'),
    )
    const parts: (HTMLElement | false)[] = [
      glyph,
      h('span', { class: 'subtype' }, subagent.type ?? i18n.t('subagent.untitled')),
      subagent.task ? h('span', { class: 'subtask' }, subagent.task) : false,
      h('span', { class: 'subtime', 'data-since': String(subagent.startedAt) }),
    ]
    // A program's child record has no transcript: it shows, but there is nothing to open
    if (!subagent.transcript)
      return h(
        'div',
        { class: 'sub', role: 'listitem', 'data-tip': i18n.t('subagent.noTranscript') },
        ...parts,
      )
    const row = h(
      'button',
      {
        type: 'button',
        class: 'sub',
        role: 'listitem',
        'data-focus': `sub-${tabId}-${subagent.key}`,
        'data-tip': i18n.t('subagent.open'),
      },
      ...parts,
    )
    row.addEventListener('click', () => source.openSubagent(tabId, subagent.key))
    return row
  }

  function subagentList(tabId: string, label: string, subagents: readonly Subagent[]) {
    return h(
      'div',
      {
        class: 'subs',
        id: `subs-${tabId}`,
        role: 'list',
        'aria-label': i18n.t('sessions.subagents.list', { tab: label }),
        'data-state': entering === tabId ? 'enter' : undefined,
      },
      ...subagents.map((subagent) => subagentRow(tabId, subagent)),
    )
  }

  function placeMascots(body: HTMLElement) {
    const open = new Set(source.tabs().map((tab) => tab.id))
    for (const id of mascots.keys()) if (!open.has(id)) mascots.delete(id)
    for (const slot of body.querySelectorAll<HTMLElement>('.mslot')) {
      const tab = slot.dataset.tab ?? ''
      // Both were written by body() from the typed values just above
      const state = slot.dataset.state as MascotState
      const helmet = slot.dataset.helmet as HelmetColor
      let svg = mascots.get(tab)
      if (svg) {
        setMascotHelmet(svg, helmet)
        setMascotState(svg, state)
      } else {
        svg = createMascot(state, helmet)
        mascots.set(tab, svg)
      }
      slot.replaceWith(svg)
    }
  }

  return {
    id: 'sessions',
    get label() {
      return i18n.t('sessions.label')
    },
    icon: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    expandedByDefault: true,
    summary: () => i18n.plural('sessions.count', source.tabs().length),
    waiting: () => source.finishedCount(),
    body() {
      const rows = source
        .tabs()
        .map((tab, order) => ({
          tab,
          order,
          info: source.info(tab.id),
          done: source.finished(tab.id),
          asks: source.needsYou(tab.id),
        }))
        .sort(
          (a, b) =>
            Number(b.asks) - Number(a.asks) ||
            Number(Boolean(b.done)) - Number(Boolean(a.done)) ||
            RANK[a.info?.activity ?? 'idle'] - RANK[b.info?.activity ?? 'idle'] ||
            a.order - b.order,
        )
        .map(({ tab, info, done, asks }) => {
          const subagents = source.subagents(tab.id)
          const row = h(
            'button',
            {
              type: 'button',
              class: 'srow',
              'data-focus': `srow-${tab.id}`,
              'aria-current': tab.id === source.activeId() ? 'true' : undefined,
            },
            // The figure goes in by mount(): this placeholder keeps the redraw's comparison stable
            h('span', {
              class: 'mslot',
              'data-tab': tab.id,
              'data-state': mascotOf(info, source.agent(tab.id), asks, Boolean(done)),
              'data-helmet': tab.helmet ?? nextHelmet([]),
            }),
            h(
              'span',
              { class: 'stext' },
              h('span', { class: 'sname' }, tab.label),
              h(
                'span',
                { class: 'sstate' },
                asks
                  ? describeAsk(i18n, info)
                  : done
                    ? describeFinished(i18n, done)
                    : describe(i18n, info, source.agent(tab.id)),
              ),
            ),
            // Folded, the count sits before the folder; the toggle takes the folder's place on hover
            subagents.length > 0 &&
              !unfolded.has(tab.id) &&
              h(
                'span',
                {
                  class: 'subcount',
                  'aria-hidden': 'true',
                  'data-tip': i18n.plural('sessions.subagents.count', subagents.length),
                },
                `+${subagents.length}`,
              ),
            asks || done
              ? h('span', { class: 'new' }, i18n.t('sessions.new'))
              : info && h('span', { class: 'smeta' }, folder(info.cwd)),
          )
          row.addEventListener('click', () => source.select(tab.id))
          if (subagents.length === 0) return row
          // Arrows on the row fold and unfold its subagents, as in a tree
          row.addEventListener('keydown', (event) => {
            if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
            event.preventDefault()
            toggle(tab.id, event.key === 'ArrowRight')
          })
          const open = unfolded.has(tab.id)
          return h(
            'div',
            { class: 'sitem' },
            h('div', { class: 'shost' }, row, chevron(tab.id, subagents.length)),
            open && subagentList(tab.id, tab.label, subagents),
          )
        })
      return h('div', { class: 'slist' }, ...rows)
    },
    mount(body) {
      placeMascots(body)
      writeTimes(body, source.now())
      const opening = body.querySelector('.subs[data-state="enter"]')
      entering = undefined
      if (opening)
        requestAnimationFrame(() =>
          requestAnimationFrame(() => opening.removeAttribute('data-state')),
        )
    },
    tick: () => writeTimes(document, source.now()),
  }
}
