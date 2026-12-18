import {
  type ComposeAction,
  type ComposeContainer,
  type ComposeRequest,
  type ComposeStatus,
  type ContainerAction,
  containerActions,
  type ErrorBody,
  type ErrorCode,
  errorCodeOf,
  type ProjectAction,
  projectActions,
  type Result,
  type Translator,
  uptimeParts,
} from '@dck/core'
import type { MenuAction } from '../tabs/tab-menu.ts'
import { h, icon } from './dom.ts'
import { type PortActions, portList } from './environment-ports.ts'
import { activityGlyph } from './glyphs.ts'
import type { PanelSection } from './panel.ts'

export interface EnvironmentSource {
  // Undefined until the first read
  status(): ComposeStatus | undefined
  // Runs the action in the active tab's project; on success the source already holds the new state
  act(request: ComposeRequest): Promise<Result<ComposeStatus, ErrorBody>>
  // The app's context menu; `back` gives the focus back when it closes without running an item
  openMenu(
    actions: readonly MenuAction[],
    x: number,
    y: number,
    pointer: boolean,
    back: () => void,
  ): void
  // Draws the panel again, after an action started, ended or was confirmed
  render(): void
}

type ActionKind = ContainerAction | ProjectAction

const CUBE_ICON = '<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>'
const FOLDER_ICON =
  '<path d="M3 8a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'
const ACTION_ICONS: Record<ActionKind, string> = {
  restart: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
  start: '<path d="M8 5.5v13l10-6.5z"/>',
  up: '<path d="M5 4.5h14M12 20V9M7.5 13.5L12 9l4.5 4.5"/>',
  down: '<path d="M5 19.5h14M12 4v11M7.5 10.5L12 15l4.5-4.5"/>',
}
// Long enough to read, short enough not to stay as a state the row no longer has
const FAILURE_MS = 6000

// A project's own key, and one per service, apart from every other project
const projectKey = (project: string) => `${project}\n`
const serviceKey = (project: string, service: string) => `${project}\n${service}`
const keyOf = (project: string, action: ComposeAction) =>
  'service' in action ? serviceKey(project, action.service) : projectKey(project)

const opensMenu = (event: KeyboardEvent) =>
  event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')

function uptimeText(i18n: Translator, status: string): string | undefined {
  const parts = uptimeParts(status)
  if (!parts) return undefined
  return parts.unit === 'mo'
    ? i18n.plural('env.up.mo', parts.value, { value: parts.value })
    : i18n.t(`env.up.${parts.unit}`, { value: parts.value })
}

export function createEnvironmentSection(
  source: EnvironmentSource,
  i18n: Translator,
  ports: PortActions,
): PanelSection {
  const busy = new Map<string, ActionKind>()
  const failures = new Map<string, { code: ErrorCode; timer: ReturnType<typeof setTimeout> }>()
  // The project whose Compose Down waits for the user's confirmation
  let confirming: string | undefined

  const focus = (key: string) =>
    document.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`)?.focus()

  function showFailure(key: string, code: ErrorCode) {
    clearTimeout(failures.get(key)?.timer)
    const timer = setTimeout(() => {
      failures.delete(key)
      source.render()
    }, FAILURE_MS)
    failures.set(key, { code, timer })
  }

  // The row keeps the focus while its buttons go away, so the keyboard does not fall back to the page
  async function run(host: HTMLElement, project: string, action: ComposeAction) {
    const key = keyOf(project, action)
    if (busy.has(key)) return
    if (host.contains(document.activeElement)) host.focus()
    busy.set(key, action.kind)
    clearTimeout(failures.get(key)?.timer)
    failures.delete(key)
    source.render()
    const result = await source.act({ project, action })
    busy.delete(key)
    if (!result.ok) showFailure(key, errorCodeOf(result.error))
    source.render()
  }

  function askDown(project: string) {
    confirming = project
    source.render()
    focus('edown-cancel')
  }

  function endConfirm(project: string, down: boolean, host: () => HTMLElement | null) {
    confirming = undefined
    source.render()
    focus('ehead')
    const header = host()
    if (down && header) void run(header, project, { kind: 'down' })
  }

  // A project action locks every row and a row's action locks the project's; docker refuses them too
  const projectLocked = (project: string) =>
    [...busy.keys()].some((key) => key.startsWith(projectKey(project)))
  const serviceLocked = (project: string, service: string) =>
    busy.has(serviceKey(project, service)) || busy.has(projectKey(project))

  // Keyed by its row, so the focus survives the panel's redraws (the tooltip's attributes cause one)
  interface ActionButton {
    readonly kind: ActionKind
    readonly named: string
    readonly host: string
    readonly locked: boolean
  }

  function actionButton({ kind, named, host, locked }: ActionButton, press: () => void) {
    const button = h(
      'button',
      {
        type: 'button',
        class: 'eaction',
        'data-focus': `${host}-${kind}`,
        'data-action': kind,
        'data-tip': i18n.t(`env.action.${kind}`),
        'aria-label': named,
        disabled: locked,
      },
      icon(ACTION_ICONS[kind], 14),
    )
    button.addEventListener('click', press)
    return button
  }

  const busyText = (running: ActionKind | undefined) =>
    running && h('span', { class: 'estate' }, i18n.t(`env.busy.${running}`))

  // Under the name, so it stays in view while the buttons cover the right side
  function failureText(key: string, tag: 'span' | 'p') {
    const failure = failures.get(key)?.code
    return failure && h(tag, { class: 'efail', role: 'alert' }, i18n.t(`error.${failure}`))
  }

  // Right click, the Menu key or Shift+F10 open the same actions as the buttons
  function withMenu(host: HTMLElement, items: () => readonly MenuAction[]) {
    const back = () => host.isConnected && host.focus()
    host.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      const actions = items()
      if (actions.length > 0) source.openMenu(actions, event.clientX, event.clientY, true, back)
    })
    host.addEventListener('keydown', (event) => {
      if (event.target !== host || !opensMenu(event)) return
      event.preventDefault()
      const actions = items()
      const box = host.getBoundingClientRect()
      if (actions.length > 0) source.openMenu(actions, box.left + 12, box.bottom, false, back)
    })
  }

  function header(project: string, containers: readonly ComposeContainer[]) {
    const key = projectKey(project)
    const running = busy.get(key)
    const locked = projectLocked(project)
    const available = projectActions(containers)
    const press = (kind: ProjectAction) =>
      kind === 'down' ? askDown(project) : void run(element, project, { kind: 'up' })
    const buttons = available.map((kind) =>
      actionButton(
        { kind, named: i18n.t(`env.action.${kind}.named`, { project }), host: 'ehead', locked },
        () => press(kind),
      ),
    )
    const element = h(
      'div',
      {
        class: 'ehead',
        tabindex: '0',
        'data-focus': 'ehead',
        'data-busy': locked ? 'true' : undefined,
      },
      icon(FOLDER_ICON, 14, 'ehead-icon'),
      h('span', { class: 'ehead-name' }, project),
      running && h('span', { class: 'ehead-state' }, activityGlyph('busy'), busyText(running)),
      buttons.length > 0 && h('span', { class: 'eactions' }, ...buttons),
    )
    withMenu(element, () =>
      projectActions(containers).map((kind) => ({
        label: i18n.t(`env.action.${kind}`),
        enabled: !projectLocked(project),
        run: () => press(kind),
      })),
    )
    return element
  }

  function confirmDown(project: string) {
    const host = () => document.querySelector<HTMLElement>('[data-focus="ehead"]')
    const cancel = h(
      'button',
      { type: 'button', class: 'vbtn', 'data-tip-key': 'Esc', 'data-focus': 'edown-cancel' },
      i18n.t('env.down.cancel'),
    )
    const confirm = h(
      'button',
      { type: 'button', class: 'vbtn edanger', 'data-focus': 'edown-confirm' },
      i18n.t('env.action.down'),
    )
    cancel.addEventListener('click', () => endConfirm(project, false, host))
    confirm.addEventListener('click', () => endConfirm(project, true, host))
    const box = h(
      'div',
      { class: 'econfirm', role: 'group', 'aria-labelledby': 'edown-text' },
      h(
        'p',
        { id: 'edown-text', class: 'econfirm-text' },
        i18n.t('env.down.confirm', { project }),
        h('span', { class: 'econfirm-note' }, i18n.t('env.down.keep')),
      ),
      h('div', { class: 'econfirm-actions' }, cancel, confirm),
    )
    box.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      endConfirm(project, false, host)
    })
    return box
  }

  function containerRow(project: string, container: ComposeContainer) {
    const { service } = container
    const key = serviceKey(project, service)
    const running = busy.get(key)
    const locked = serviceLocked(project, service)
    const details = [
      container.state === 'running' ? uptimeText(i18n, container.status) : undefined,
      container.health ? i18n.t(`env.${container.health}`) : undefined,
    ].filter((part): part is string => part !== undefined)
    const showName = container.name !== service
    const focusKey = `erow-${container.name}`
    const buttons = containerActions(container.state).map((kind) =>
      actionButton(
        { kind, named: i18n.t(`env.action.${kind}.named`, { service }), host: focusKey, locked },
        () => void run(row, project, { kind, service }),
      ),
    )

    const row = h(
      'div',
      {
        class: 'erow',
        tabindex: '0',
        'data-focus': focusKey,
        'data-state': container.state,
        'data-busy': locked ? 'true' : undefined,
      },
      activityGlyph(running ? 'busy' : container.state),
      // The state text hides under the buttons on hover, so Docker's own words go on the name
      h(
        'span',
        { class: 'etext', 'data-tip': container.status || undefined },
        h(
          'span',
          { class: 'eline' },
          h('span', { class: 'ename' }, service),
          portList(i18n, container, ports),
        ),
        failureText(key, 'span') || (showName && h('span', { class: 'esub' }, container.name)),
      ),
      running
        ? h('span', { class: 'eright' }, busyText(running))
        : h(
            'span',
            { class: 'eright' },
            h('span', { class: 'estate' }, i18n.t(`env.${container.state}`)),
            details.length > 0 && h('span', { class: 'esub' }, details.join(', ')),
          ),
      buttons.length > 0 && h('span', { class: 'eactions' }, ...buttons),
    )
    // The state at the moment of the click: the row on screen may be one redraw behind
    withMenu(row, () => {
      const now = source.status()
      const current =
        now?.kind === 'ok' ? now.containers.find((c) => c.name === container.name) : undefined
      return containerActions(current?.state ?? container.state).map((kind) => ({
        label: i18n.t(`env.action.${kind}`),
        enabled: !serviceLocked(project, service),
        run: () => void run(row, project, { kind, service }),
      }))
    })
    return row
  }

  return {
    id: 'env',
    get label() {
      return i18n.t('env.label')
    },
    icon: CUBE_ICON,
    expandedByDefault: false,
    summary() {
      const status = source.status()
      if (status?.kind !== 'ok') return ''
      const count = status.containers.length
      return count === 0 ? i18n.t('env.summary.none') : i18n.plural('env.summary', count)
    },
    waiting: () => 0,
    body() {
      const status = source.status()
      if (!status) return h('div', {})
      if (status.kind === 'none') return h('p', { class: 'muted' }, i18n.t('env.none'))
      if (status.kind === 'unavailable')
        return h('p', { class: 'muted' }, i18n.t('env.unavailable'))
      const { project, containers } = status
      const asking = confirming === project && projectActions(containers).includes('down')
      return h(
        'div',
        { class: 'group' },
        header(project, containers),
        failureText(projectKey(project), 'p'),
        asking && confirmDown(project),
        h('div', { class: 'elist' }, ...containers.map((c) => containerRow(project, c))),
      )
    },
  }
}
