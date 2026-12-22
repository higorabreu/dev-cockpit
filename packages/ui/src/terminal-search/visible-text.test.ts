// @vitest-environment happy-dom
import { type ISearchResultChangeEvent, SearchAddon } from '@xterm/addon-search'
import { Terminal } from '@xterm/xterm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { visibleText } from './visible-text.ts'

const FULL_SCREEN = '\x1b[?1049h'
const options = {
  decorations: {
    matchBorder: 'gray',
    matchOverviewRuler: 'gray',
    activeMatchBorder: 'orange',
    activeMatchColorOverviewRuler: 'orange',
  },
}

// The real terminal and addon: what is under test is how they read each other
async function setup(content: string) {
  const terminal = new Terminal({ cols: 100, rows: 10, allowProposedApi: true })
  // Selecting draws, and this terminal is in no page
  terminal.select = () => undefined
  const addon = new SearchAddon()
  terminal.loadAddon({
    activate: () => addon.activate(visibleText(terminal)),
    dispose: () => addon.dispose(),
  })
  const results: ISearchResultChangeEvent[] = []
  addon.onDidChangeResults((event) => void results.push(event))
  const written = new Promise<void>((resolve) => terminal.write(content, resolve))
  await vi.runAllTimersAsync()
  await written
  return { terminal, addon, results }
}

describe('visibleText', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('should find only the matches on screen when a full-screen program shrank', async () => {
    const past = `${'x'.repeat(60)}needle`
    const { terminal, addon, results } = await setup(`${FULL_SCREEN}needle\r\n${past}`)
    terminal.resize(40, 10)

    const found = addon.findNext('needle', options)

    expect(found).toBe(true)
    expect(results.at(-1)).toEqual({ resultIndex: 0, resultCount: 1 })
    terminal.dispose()
  })

  it('should refresh the matches without an error when a full-screen program shrinks after a search', async () => {
    const past = `${'x'.repeat(60)}needle`
    const { terminal, addon, results } = await setup(`${FULL_SCREEN}needle\r\n${past}`)
    addon.findNext('needle', options)
    const before = results.at(-1)?.resultCount

    terminal.resize(40, 10)
    await vi.runAllTimersAsync()

    expect(before).toBe(2)
    expect(results.at(-1)?.resultCount).toBe(1)
    terminal.dispose()
  })

  it('should keep every match when a shell shrinks and its lines wrap', async () => {
    const { terminal, addon, results } = await setup(`needle\r\n${'x'.repeat(37)}needle\r\n`)
    terminal.resize(40, 10)

    addon.findNext('needle', options)

    expect(results.at(-1)?.resultCount).toBe(2)
    terminal.dispose()
  })
})
