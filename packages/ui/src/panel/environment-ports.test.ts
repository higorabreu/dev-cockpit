// @vitest-environment happy-dom
import {
  type ComposeContainer,
  type ComposeStatus,
  createTranslator,
  type PublishedPort,
} from '@dck/core'
import { describe, expect, it } from 'vitest'
import type { MenuAction } from '../tabs/tab-menu.ts'
import { createEnvironmentSection } from './environment-section.ts'

const tcp = (port: number, host?: string): PublishedPort => ({ port, protocol: 'tcp', host })

const container = (extra: Partial<ComposeContainer> = {}): ComposeContainer => ({
  service: 'api',
  name: 'backend-api-1',
  state: 'running',
  health: undefined,
  status: 'Up 2 hours',
  ports: [tcp(8080), tcp(8443)],
  ...extra,
})

// What the window does with a port: the menus it was asked to open, the pages opened, the texts copied
function draw(...containers: ComposeContainer[]) {
  const menus: { actions: readonly MenuAction[]; anchor: HTMLElement }[] = []
  const opened: string[] = []
  const copied: string[] = []
  const status: ComposeStatus = { kind: 'ok', project: 'backend', containers }
  const section = createEnvironmentSection(
    {
      status: () => status,
      act: () => Promise.resolve({ ok: true, value: status }),
      openMenu: () => undefined,
      render: () => undefined,
    },
    createTranslator('en'),
    {
      open: (url) => void opened.push(url),
      copy: (text) => void copied.push(text),
      menu: (actions, anchor) => void menus.push({ actions, anchor }),
    },
  )
  const body = section.body()
  document.body.replaceChildren(body)
  const ports = (index = 0) => [
    ...(body.querySelectorAll('.erow')[index]?.querySelectorAll<HTMLButtonElement>('.eport') ?? []),
  ]
  return { body, menus, opened, copied, ports }
}

describe('environment ports', () => {
  it('should show the published ports after the service name when the container runs', () => {
    const { body, ports } = draw(container())

    const line = body.querySelector('.eline')

    expect(line?.firstElementChild?.textContent).toBe('api')
    expect(ports().map((port) => port.textContent)).toEqual([':8080', ':8443'])
    expect(ports()[0]?.dataset.tip).toBe('localhost:8080')
    expect(ports()[0]?.getAttribute('aria-label')).toBe('Port localhost:8080 of api')
  })

  it('should show no ports when the container is stopped', () => {
    const { body } = draw(container({ state: 'stopped', status: 'Exited (0) 1 hour ago' }))

    expect(body.querySelector('.eports')).toBeNull()
  })

  it('should show two ports and a count listing all when there are more than three', () => {
    const { ports } = draw(
      container({ ports: [tcp(3000), tcp(5432), tcp(6379), tcp(8080), tcp(9000, '127.0.0.1')] }),
    )

    const buttons = ports()

    expect(buttons.map((port) => port.textContent)).toEqual([':3000', ':5432', '+3'])
    expect(buttons[2]?.dataset.tip?.split('\n')).toEqual([
      'localhost:3000',
      'localhost:5432',
      'localhost:6379',
      'localhost:8080',
      '127.0.0.1:9000',
    ])
    expect(buttons[2]?.getAttribute('aria-label')).toBe('3 more ports of api')
  })

  it('should show all three ports when there are exactly three', () => {
    const { ports } = draw(container({ ports: [tcp(3000), tcp(5432), tcp(8080)] }))

    expect(ports().map((port) => port.textContent)).toEqual([':3000', ':5432', ':8080'])
  })

  it('should offer open in browser and copy address when a tcp port is clicked', () => {
    const { menus, opened, copied, ports } = draw(container({ ports: [tcp(9000, '127.0.0.1')] }))

    ports()[0]?.click()
    const menu = menus[0]
    for (const action of menu?.actions ?? []) action.run()

    expect(menu?.anchor).toBe(ports()[0])
    expect(menu?.actions.map((action) => action.label)).toEqual(['Open in browser', 'Copy address'])
    expect(opened).toEqual(['http://127.0.0.1:9000'])
    expect(copied).toEqual(['127.0.0.1:9000'])
  })

  it('should offer only copy when the port is udp', () => {
    const { menus, ports } = draw(
      container({ ports: [{ port: 5353, protocol: 'udp', host: undefined }] }),
    )

    ports()[0]?.click()

    expect(ports()[0]?.textContent).toBe(':5353/udp')
    expect(menus[0]?.actions.map((action) => action.label)).toEqual(['Copy address'])
  })

  it('should name the protocol of a hidden udp port when the count is clicked', () => {
    const udp: PublishedPort = { port: 5353, protocol: 'udp', host: undefined }
    const { copied, menus, ports } = draw(
      container({ ports: [tcp(3000), tcp(5353), tcp(6379), udp] }),
    )

    ports()[2]?.click()
    menus[0]?.actions[1]?.run()
    menus[1]?.actions[0]?.run()

    expect(menus[0]?.actions.map((action) => action.label)).toEqual([
      'localhost:6379',
      'localhost:5353/udp',
    ])
    expect(ports()[2]?.dataset.tip?.split('\n')).toContain('localhost:5353/udp')
    expect(copied).toEqual(['localhost:5353'])
  })

  it('should list the hidden ports and open the chosen one menu when the count is clicked', () => {
    const { menus, opened, ports } = draw(
      container({ ports: [tcp(3000), tcp(5432), tcp(6379), tcp(8080)] }),
    )

    ports()[2]?.click()
    menus[0]?.actions[1]?.run()
    menus[1]?.actions[0]?.run()

    expect(menus[0]?.actions.map((action) => action.label)).toEqual([
      'localhost:6379',
      'localhost:8080',
    ])
    expect(opened).toEqual(['http://localhost:8080'])
  })
})
