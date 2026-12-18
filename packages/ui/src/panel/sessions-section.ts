import {
  type AgentProfile,
  type AgentState,
  type FinishedCommand,
  formatDuration,
  type HelmetColor,
  type MascotState,
  mascotState,
  nextHelmet,
  type SessionActivityInfo,
  type Translator,
  UNKNOWN_FOREGROUND,
} from '@dck/core'
import { createMascot, setMascotHelmet, setMascotState } from '../mascot/mascot.ts'
import { h } from './dom.ts'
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
  // The agent to suggest connecting in this tab, when it runs without sending any signal
  connectHint(id: string): AgentProfile | undefined
  connect(id: string): void
  // "Not now": the hint stops showing until it is turned back on in settings
  dismissConnect(): void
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
  return done.process === UNKNOWN_FOREGROUND
    ? i18n.t('sessions.finishedUnknown', { duration })
    : i18n.t('sessions.finished', { process: done.process, duration })
}

export function createSessionsSection(source: SessionsSource, i18n: Translator): PanelSection {
  // One figure per tab, kept across redraws so a new state plays its gesture on the same element
  const mascots = new Map<string, SVGSVGElement>()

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

  function connectHint(tabId: string): HTMLElement {
    const textId = `sconnect-${tabId}`
    const connect = h(
      'button',
      {
        type: 'button',
        class: 'sconnect-go',
        'data-focus': `connect-${tabId}`,
        'aria-describedby': textId,
      },
      i18n.t('sessions.connect.action'),
    )
    connect.addEventListener('click', () => source.connect(tabId))
    const later = h(
      'button',
      { type: 'button', class: 'sconnect-later', 'data-focus': `connect-later-${tabId}` },
      i18n.t('sessions.connect.dismiss'),
    )
    later.addEventListener('click', () => source.dismissConnect())
    return h(
      'div',
      { class: 'sconnect' },
      h('span', { id: textId }, i18n.t('sessions.connect.hint')),
      h('span', { class: 'sconnect-actions' }, connect, later),
    )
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
      // One connection serves every session, so the hint shows once, under the first agent that needs it
      let hinted = false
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
        .flatMap(({ tab, info, done, asks }) => {
          const row = h(
            'button',
            {
              type: 'button',
              class: 'srow',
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
            asks || done
              ? h('span', { class: 'new' }, i18n.t('sessions.new'))
              : info && h('span', { class: 'smeta' }, folder(info.cwd)),
          )
          row.addEventListener('click', () => source.select(tab.id))
          if (hinted || !source.connectHint(tab.id)) return [row]
          hinted = true
          return [row, connectHint(tab.id)]
        })
      return h('div', { class: 'slist' }, ...rows)
    },
    mount: placeMascots,
  }
}
