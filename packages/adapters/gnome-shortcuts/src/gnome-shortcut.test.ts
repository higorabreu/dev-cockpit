import { silentLogger } from '@dck/core'
import { describe, expect, it } from 'vitest'
import { createGnomeShortcut, type GsettingsRunner, toGnomeBinding } from './gnome-shortcut.ts'

const OWN = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/dev-cockpit/'
const PREVIEW =
  '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/dev-cockpit-preview/'
const OTHER = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/custom0/'

// Mimics gsettings: keeps the list and the fields of each path
function fakeGsettings(initial: { list?: string[]; bindings?: Record<string, string> } = {}) {
  const state = { list: initial.list ?? [], fields: {} as Record<string, string> }
  for (const [path, binding] of Object.entries(initial.bindings ?? {}))
    state.fields[`${path}binding`] = binding
  const calls: string[][] = []
  const run: GsettingsRunner = async (args) => {
    calls.push([...args])
    const [verb, target, key, value] = args
    if (target === undefined) return { status: 1, stdout: '' }
    if (target === 'org.gnome.settings-daemon.plugins.media-keys') {
      if (verb === 'get') {
        const items = state.list.map((p) => `'${p}'`).join(', ')
        return { status: 0, stdout: state.list.length ? `[${items}]\n` : '@as []\n' }
      }
      state.list = [...(value ?? '').matchAll(/'([^']*)'/g)].map((m) => m[1] ?? '')
      return { status: 0, stdout: '' }
    }
    const path = target.slice(target.indexOf(':') + 1)
    if (verb === 'get') return { status: 0, stdout: `'${state.fields[`${path}${key}`] ?? ''}'\n` }
    state.fields[`${path}${key}`] = (value ?? '').slice(1, -1).replace(/\\'/g, "'")
    return { status: 0, stdout: '' }
  }
  return { state, calls, run }
}

const shortcut = (run: GsettingsRunner) =>
  createGnomeShortcut({
    command: ['/opt/dev-cockpit/dev-cockpit', 'toggle'],
    name: 'Dev Cockpit',
    logger: silentLogger,
    run,
  })

const previewShortcut = (run: GsettingsRunner) =>
  createGnomeShortcut({
    entry: 'preview',
    command: ['/opt/dev-cockpit/dev-cockpit', 'preview'],
    name: 'Dev Cockpit (preview)',
    logger: silentLogger,
    run,
  })

describe('toGnomeBinding', () => {
  it('should convert electron accelerators when they are valid', () => {
    expect(toGnomeBinding('F12')).toBe('F12')
    expect(toGnomeBinding('f9')).toBe('F9')
    expect(toGnomeBinding('Ctrl+Shift+K')).toBe('<Control><Shift>k')
    expect(toGnomeBinding('Alt+Space')).toBe('<Alt>space')
    expect(toGnomeBinding('CommandOrControl+PageUp')).toBe('<Control>Page_Up')
  })

  it('should return undefined when the key or modifier is unknown', () => {
    expect(toGnomeBinding('ControlRight')).toBeUndefined()
    expect(toGnomeBinding('Hyper+K')).toBeUndefined()
    expect(toGnomeBinding('')).toBeUndefined()
  })
})

describe('createGnomeShortcut', () => {
  it('should create the keybinding and add it to the list when it does not exist', async () => {
    const { state, run } = fakeGsettings({ list: [OTHER], bindings: { [OTHER]: 'F10' } })

    const bound = await shortcut(run).bind('F12')

    expect(bound).toBe(true)
    expect(state.list).toEqual([OTHER, OWN])
    expect(state.fields[`${OWN}binding`]).toBe('F12')
    expect(state.fields[`${OWN}command`]).toBe("'/opt/dev-cockpit/dev-cockpit' 'toggle'")
  })

  it('should update the binding without duplicating the entry when it already exists', async () => {
    const { state, run } = fakeGsettings({ list: [OWN], bindings: { [OWN]: 'F9' } })

    const bound = await shortcut(run).bind('F12')

    expect(bound).toBe(true)
    expect(state.list).toEqual([OWN])
    expect(state.fields[`${OWN}binding`]).toBe('F12')
  })

  it('should refuse and change nothing when another custom keybinding uses the key', async () => {
    const { state, calls, run } = fakeGsettings({ list: [OTHER], bindings: { [OTHER]: 'F12' } })

    const bound = await shortcut(run).bind('F12')

    expect(bound).toBe(false)
    expect(calls.some(([verb]) => verb === 'set')).toBe(false)
    expect(state.list).toEqual([OTHER])
  })

  it('should refuse when gsettings is missing', async () => {
    const run: GsettingsRunner = async () => ({ status: 'missing', stdout: '' })

    const bound = await shortcut(run).bind('F12')

    expect(bound).toBe(false)
  })

  it('should refuse when the accelerator has no gnome equivalent', async () => {
    const { calls, run } = fakeGsettings()

    const bound = await shortcut(run).bind('ControlRight')

    expect(bound).toBe(false)
    expect(calls).toEqual([])
  })

  it('should keep an entry of its own when the shortcut has a name', async () => {
    const { state, run } = fakeGsettings({ list: [OWN], bindings: { [OWN]: 'F12' } })

    const bound = await previewShortcut(run).bind('Shift+F12')

    expect(bound).toBe(true)
    expect(state.list).toEqual([OWN, PREVIEW])
    expect(state.fields[`${OWN}binding`]).toBe('F12')
    expect(state.fields[`${PREVIEW}binding`]).toBe('<Shift>F12')
    expect(state.fields[`${PREVIEW}command`]).toBe("'/opt/dev-cockpit/dev-cockpit' 'preview'")
  })

  it('should accept the key when only another entry of the cockpit has it', async () => {
    const { run } = fakeGsettings({ list: [PREVIEW], bindings: { [PREVIEW]: 'F12' } })

    const bound = await shortcut(run).bind('F12')

    expect(bound).toBe(true)
  })

  it('should leave only the other entries in the list when unbound', async () => {
    const { state, run } = fakeGsettings({ list: [OTHER, OWN, PREVIEW] })

    await previewShortcut(run).unbind()

    expect(state.list).toEqual([OTHER, OWN])
  })

  it('should write an empty list with its type when the last entry is unbound', async () => {
    const { state, calls, run } = fakeGsettings({ list: [OWN] })

    await shortcut(run).unbind()

    expect(state.list).toEqual([])
    expect(calls.at(-1)?.at(-1)).toBe('@as []')
  })

  it('should write nothing when it is unbound without being in the list', async () => {
    const { calls, run } = fakeGsettings({ list: [OTHER] })

    await previewShortcut(run).unbind()

    expect(calls.some(([verb]) => verb === 'set')).toBe(false)
  })
})
