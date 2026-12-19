import {
  type ComposeContainer,
  type PublishedPort,
  portAddress,
  portUrl,
  type Translator,
} from '@dck/core'
import type { MenuAction } from '../tabs/tab-menu.ts'
import { h } from './dom.ts'

export interface PortActions {
  open(url: string): void
  copy(text: string): void
  // Opens a menu under the button; `pointer` when a click opened it, so the first item shows no ring
  menu(actions: readonly MenuAction[], anchor: HTMLElement, pointer: boolean): void
}

// Past this many the row shows one less and a count, so the name keeps its room
const MAX_SHOWN = 3

const portText = (port: PublishedPort) =>
  port.protocol === 'udp' ? `:${port.port}/udp` : `:${port.port}`
// Where a name is read in full (tooltip, menu): a UDP port keeps its protocol, apart from the TCP one
const portName = (port: PublishedPort) =>
  port.protocol === 'udp' ? `${portAddress(port)}/udp` : portAddress(port)

// Open only where there is a page to open: a UDP port offers its address alone
export function portMenu(
  i18n: Translator,
  port: PublishedPort,
  actions: PortActions,
): readonly MenuAction[] {
  const url = portUrl(port)
  const copy: MenuAction = {
    label: i18n.t('env.port.copy'),
    enabled: true,
    run: () => actions.copy(portAddress(port)),
  }
  if (url === undefined) return [copy]
  return [{ label: i18n.t('env.port.open'), enabled: true, run: () => actions.open(url) }, copy]
}

function portButton(
  i18n: Translator,
  container: ComposeContainer,
  port: PublishedPort,
  actions: PortActions,
) {
  const address = portAddress(port)
  const button = h(
    'button',
    {
      type: 'button',
      class: 'eport',
      'data-focus': `env-port-${container.name}-${port.port}-${port.protocol}`,
      'data-tip': portName(port),
      'aria-label': i18n.t('env.port.label', { address, service: container.service }),
      'aria-haspopup': 'menu',
    },
    portText(port),
  )
  button.addEventListener('click', (event) =>
    actions.menu(portMenu(i18n, port, actions), button, event.detail > 0),
  )
  return button
}

// The count lists every port in its tooltip; a click offers the hidden ones, each opening its own menu
function moreButton(
  i18n: Translator,
  container: ComposeContainer,
  hidden: readonly PublishedPort[],
  actions: PortActions,
) {
  const button = h(
    'button',
    {
      type: 'button',
      class: 'eport',
      'data-focus': `env-port-${container.name}-more`,
      'data-tip': container.ports.map(portName).join('\n'),
      'aria-label': i18n.plural('env.port.more', hidden.length, { service: container.service }),
      'aria-haspopup': 'menu',
    },
    `+${hidden.length}`,
  )
  button.addEventListener('click', (event) => {
    const pointer = event.detail > 0
    const items = hidden.map((port) => ({
      label: portName(port),
      enabled: true,
      run: () => actions.menu(portMenu(i18n, port, actions), button, pointer),
    }))
    actions.menu(items, button, pointer)
  })
  return button
}

// A port is reachable only while its container runs; a stopped one shows none
export function portList(
  i18n: Translator,
  container: ComposeContainer,
  actions: PortActions,
): HTMLElement | undefined {
  const live = container.state === 'running' || container.state === 'starting'
  if (!live || container.ports.length === 0) return undefined
  const shown =
    container.ports.length > MAX_SHOWN ? container.ports.slice(0, MAX_SHOWN - 1) : container.ports
  const hidden = container.ports.slice(shown.length)
  return h(
    'span',
    { class: 'eports' },
    ...shown.map((port) => portButton(i18n, container, port, actions)),
    hidden.length > 0 && moreButton(i18n, container, hidden, actions),
  )
}
