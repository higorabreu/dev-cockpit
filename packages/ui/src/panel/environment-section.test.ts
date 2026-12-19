// @vitest-environment happy-dom
import {
  type ComposeContainer,
  type ComposeRequest,
  type ComposeStatus,
  type ContainerState,
  createTranslator,
  type ErrorBody,
  errorBody,
  fail,
  ok,
  type Result,
} from '@dck/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MenuAction } from '../tabs/tab-menu.ts'
import { createEnvironmentSection } from './environment-section.ts'

const container = (service: string, state: ContainerState): ComposeContainer => ({
  service,
  name: `acme-${service}-1`,
  state,
  health: undefined,
  ports: [],
  status: state === 'running' ? 'Up 2 hours' : 'Exited (0) 1 hour ago',
})

interface Menu {
  actions: readonly MenuAction[]
  pointer: boolean
}

// The section drawn into the page as the panel does: every render replaces the body
function draw(containers: readonly ComposeContainer[], language: 'en' | 'pt-BR' = 'en') {
  let status: ComposeStatus = { kind: 'ok', project: 'acme', containers }
  const requests: ComposeRequest[] = []
  const menus: Menu[] = []
  let answer: (result: Result<ComposeStatus, ErrorBody>) => void = () => undefined
  const section = createEnvironmentSection(
    {
      status: () => status,
      act: (request) => {
        requests.push(request)
        return new Promise((resolve) => {
          answer = resolve
        })
      },
      openMenu: (actions, _x, _y, pointer) => void menus.push({ actions, pointer }),
      render: () => document.body.replaceChildren(section.body()),
    },
    createTranslator(language),
    { open: () => undefined, copy: () => undefined, menu: () => undefined },
  )
  document.body.replaceChildren(section.body())
  const row = (service: string) =>
    document.querySelector<HTMLElement>(`[data-focus="erow-acme-${service}-1"]`)
  const buttons = (host: HTMLElement | null) =>
    [...(host?.querySelectorAll<HTMLButtonElement>('.eaction') ?? [])].map((button) => ({
      action: button.dataset.action,
      tip: button.dataset.tip,
      label: button.getAttribute('aria-label'),
      disabled: button.disabled,
    }))
  const header = () => document.querySelector<HTMLElement>('.ehead')
  const press = (host: HTMLElement | null, action: string) =>
    host?.querySelector<HTMLButtonElement>(`.eaction[data-action="${action}"]`)?.click()
  const settle = async (result: Result<ComposeStatus, ErrorBody>, next?: ComposeStatus) => {
    if (next) status = next
    answer(result)
    await Promise.resolve()
    await Promise.resolve()
  }
  return { requests, menus, row, buttons, header, press, settle, section }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('createEnvironmentSection actions', () => {
  it('should say there is no container in the summary when the project has none', () => {
    // Act
    const { section } = draw([], 'pt-BR')

    // Assert
    expect(section.summary()).toBe('Nenhum container')
  })

  it('should count the containers in the summary when the project has some', () => {
    // Act
    const { section } = draw([container('api', 'running')], 'pt-BR')

    // Assert
    expect(section.summary()).toBe('1 container')
  })

  it('should offer Restart and Stop with the tooltip and the service in the label when a container runs', () => {
    const { row, buttons } = draw([container('api', 'running')])

    expect(buttons(row('api'))).toEqual([
      { action: 'restart', tip: 'Restart', label: 'Restart api', disabled: false },
      { action: 'stop', tip: 'Stop', label: 'Stop api', disabled: false },
    ])
  })

  it('should offer only Start when a container is stopped', () => {
    const { row, buttons } = draw([container('db', 'stopped')], 'pt-BR')

    expect(buttons(row('db'))).toEqual([
      { action: 'start', tip: 'Iniciar', label: 'Iniciar db', disabled: false },
    ])
  })

  it('should offer nothing when a container is paused', () => {
    const { row, buttons } = draw([container('cache', 'paused')])

    expect(buttons(row('cache'))).toEqual([])
    expect(row('cache')?.querySelector('.eactions')).toBeNull()
  })

  it('should offer Compose Up and Down on the project row when a container is stopped', () => {
    const { header, buttons } = draw([container('api', 'running'), container('db', 'stopped')])

    expect(buttons(header())).toEqual([
      { action: 'up', tip: 'Compose Up', label: 'Compose Up, project acme', disabled: false },
      { action: 'down', tip: 'Compose Down', label: 'Compose Down, project acme', disabled: false },
    ])
  })

  it('should offer only Compose Up when the project has no container', () => {
    const { header, buttons } = draw([])

    expect(buttons(header()).map((button) => button.action)).toEqual(['up'])
  })

  it('should make the rows and the project row focusable when the list is drawn', () => {
    const { row, header } = draw([container('api', 'running')])

    expect(row('api')?.tabIndex).toBe(0)
    expect(header()?.tabIndex).toBe(0)
  })

  it('should ask for the restart of the service when its button is pressed', () => {
    const { press, row, requests } = draw([container('api', 'running')])

    press(row('api'), 'restart')

    expect(requests).toEqual([{ project: 'acme', action: { kind: 'restart', service: 'api' } }])
  })

  it('should show the busy text and disable the buttons while the action runs', () => {
    const { press, row, buttons } = draw([container('api', 'running')], 'pt-BR')

    press(row('api'), 'stop')

    expect(row('api')?.dataset.busy).toBe('true')
    expect(row('api')?.querySelector('.estate')?.textContent).toBe('parando')
    expect(row('api')?.querySelector('.glyph-busy')).not.toBeNull()
    expect(buttons(row('api')).every((button) => button.disabled)).toBe(true)
  })

  it('should run one action at a time on a row when pressed twice', () => {
    const { press, row, requests } = draw([container('api', 'running')])

    press(row('api'), 'restart')
    press(row('api'), 'stop')

    expect(requests).toHaveLength(1)
  })

  it('should draw the new state when the action ends', async () => {
    const { press, row, buttons, settle } = draw([container('api', 'running')])
    const stopped: ComposeStatus = {
      kind: 'ok',
      project: 'acme',
      containers: [container('api', 'stopped')],
    }

    press(row('api'), 'stop')
    await settle(ok(stopped), stopped)

    expect(row('api')?.dataset.busy).toBeUndefined()
    expect(buttons(row('api')).map((button) => button.action)).toEqual(['start'])
  })

  it('should show the code message on the row for a few seconds when the action fails', async () => {
    vi.useFakeTimers()
    const { press, row, settle } = draw([container('api', 'running')])

    press(row('api'), 'restart')
    await settle(fail(errorBody('DCK-DKR-001', 'restart')))

    expect(row('api')?.querySelector('.efail')?.textContent).toBe('The Docker command failed')
    vi.advanceTimersByTime(6000)
    expect(row('api')?.querySelector('.efail')).toBeNull()
  })

  it('should show the code message under the project when Compose Up fails', async () => {
    const { press, header, settle } = draw([container('db', 'stopped')], 'pt-BR')

    press(header(), 'up')
    await settle(fail(errorBody('DCK-DKR-002', 'up')))

    expect(document.querySelector('p.efail')?.textContent).toBe('O Docker não terminou a tempo')
    expect(document.querySelector('p.efail')?.getAttribute('role')).toBe('alert')
  })

  it('should key each button by its row so the focus survives a redraw', () => {
    const { row } = draw([container('api', 'running')])

    const targets = [...(row('api')?.querySelectorAll('.eaction') ?? [])].map((button) =>
      button.getAttribute('data-focus'),
    )

    expect(targets).toEqual(['restart', 'stop'].map((kind) => `erow-acme-api-1-${kind}`))
  })

  it('should keep the Docker status as the tooltip of the name when the state text is covered', () => {
    const { row } = draw([container('api', 'running')])

    expect(row('api')?.querySelector('.etext')?.getAttribute('data-tip')).toBe('Up 2 hours')
  })

  it('should lock the rows while Compose Up runs on the project', () => {
    const { press, header, row, buttons } = draw([container('db', 'stopped')], 'pt-BR')

    press(header(), 'up')

    expect(header()?.querySelector('.ehead-state')?.textContent).toBe('iniciando o projeto')
    expect(buttons(row('db')).every((button) => button.disabled)).toBe(true)
  })
})

describe('createEnvironmentSection Compose Down', () => {
  it('should ask before running when Compose Down is pressed', () => {
    const { press, header, requests } = draw([container('api', 'running')])

    press(header(), 'down')

    expect(requests).toEqual([])
    expect(document.querySelector('.econfirm-text')?.textContent).toBe(
      'Stop and remove the containers of acme?Volumes are kept.',
    )
    expect(document.activeElement?.getAttribute('data-focus')).toBe('edown-cancel')
  })

  it('should run Compose Down when the confirmation is accepted', () => {
    const { press, header, requests } = draw([container('api', 'running')])

    press(header(), 'down')
    document.querySelector<HTMLButtonElement>('[data-focus="edown-confirm"]')?.click()

    expect(requests).toEqual([{ project: 'acme', action: { kind: 'down' } }])
    expect(document.querySelector('.econfirm')).toBeNull()
  })

  it('should cancel Compose Down when Esc is pressed in the confirmation', () => {
    const { press, header, requests } = draw([container('api', 'running')])

    press(header(), 'down')
    document
      .querySelector('[data-focus="edown-cancel"]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    expect(requests).toEqual([])
    expect(document.querySelector('.econfirm')).toBeNull()
    expect(document.activeElement?.getAttribute('data-focus')).toBe('ehead')
  })

  it('should cancel Compose Down when Cancel is pressed', () => {
    const { press, header, requests } = draw([container('api', 'running')], 'pt-BR')

    press(header(), 'down')
    const cancel = document.querySelector<HTMLButtonElement>('[data-focus="edown-cancel"]')
    const text = cancel?.textContent
    cancel?.click()

    expect(text).toBe('Cancelar')
    expect(requests).toEqual([])
    expect(document.querySelector('.econfirm')).toBeNull()
  })
})

describe('createEnvironmentSection menu', () => {
  it('should open the row actions as a menu when the row is right clicked', () => {
    const { row, menus } = draw([container('api', 'running')], 'pt-BR')

    row('api')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))

    expect(menus.map((menu) => menu.actions.map((action) => action.label))).toEqual([
      ['Reiniciar', 'Parar'],
    ])
    expect(menus[0]?.pointer).toBe(true)
  })

  it('should open the menu from the keyboard when Shift+F10 or the Menu key is pressed on the row', () => {
    const { row, menus } = draw([container('db', 'stopped')])
    const key = (init: KeyboardEventInit) =>
      row('db')?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }))

    key({ key: 'F10', shiftKey: true })
    key({ key: 'ContextMenu' })

    expect(menus.map((menu) => [menu.pointer, menu.actions.map((action) => action.label)])).toEqual(
      [
        [false, ['Start']],
        [false, ['Start']],
      ],
    )
  })

  it('should run the action when its menu item is chosen', () => {
    const { row, menus, requests } = draw([container('db', 'stopped')])

    row('db')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    menus[0]?.actions[0]?.run()

    expect(requests).toEqual([{ project: 'acme', action: { kind: 'start', service: 'db' } }])
  })

  it('should give the project row Compose Up and Down, Down asking first, when right clicked', () => {
    const { header, menus, requests } = draw([container('db', 'stopped')])

    header()?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    const labels = menus[0]?.actions.map((action) => action.label)
    menus[0]?.actions[1]?.run()

    expect(labels).toEqual(['Compose Up', 'Compose Down'])
    expect(requests).toEqual([])
    expect(document.querySelector('.econfirm')).not.toBeNull()
  })

  it('should disable the menu items while an action runs on the row', () => {
    const { row, press, menus } = draw([container('api', 'running')])

    press(row('api'), 'restart')
    row('api')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))

    expect(menus[0]?.actions.every((action) => !action.enabled)).toBe(true)
  })

  it('should open no menu when the container is paused', () => {
    const { row, menus } = draw([container('cache', 'paused')])

    row('cache')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))

    expect(menus).toEqual([])
  })
})
