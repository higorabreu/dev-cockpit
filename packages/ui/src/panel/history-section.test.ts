// @vitest-environment happy-dom
import {
  type ConversationPage,
  type ConversationQuery,
  createTranslator,
  type PastConversation,
} from '@dck/core'
import { describe, expect, it, vi } from 'vitest'
import { createHistorySection, HISTORY_PAGE, type HistorySource } from './history-section.ts'

const NOW = 10_000_000_000

const conversation = (n: number): PastConversation => ({
  agent: n % 2 === 0 ? 'codex' : 'claude-code',
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  title: `Task ${n}`,
  cwd: '/home/ana/acme/backend',
  branch: 'main',
  updatedAt: NOW - n * 60_000,
})

function setup(options: { total?: number; folder?: string } = {}) {
  const total = options.total ?? 3
  const queries: ConversationQuery[] = []
  const resumed: string[] = []
  const all = Array.from({ length: total }, (_, index) => conversation(index + 1))
  const source: HistorySource = {
    async list(query): Promise<ConversationPage> {
      queries.push(query)
      const found = all.filter((item) => item.title.toLowerCase().includes(query.search.trim()))
      return { items: found.slice(0, query.limit), more: found.length > query.limit }
    },
    folder: async () => options.folder,
    resume: (item) => void resumed.push(item.title),
    afterPointer: () => undefined,
    now: () => NOW,
  }
  const section = createHistorySection(source, createTranslator('en'))
  const body = document.createElement('div')
  document.body.replaceChildren(body)
  section.mount?.(body)
  const settle = () => vi.waitFor(() => expect(body.querySelector('[role="status"]')).toBeTruthy())
  const titles = () => [...body.querySelectorAll('.hname')].map((element) => element.textContent)
  return { section, body, queries, resumed, settle, titles }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('history section', () => {
  it('should read nothing when the section was never woken', async () => {
    // Arrange
    const { queries } = setup()

    // Act
    await flush()

    // Assert
    expect(queries).toEqual([])
  })

  it('should ask for the first page of the folder when the section opens in a project', async () => {
    // Arrange
    const { section, queries, titles } = setup({ folder: '/home/ana/acme' })

    // Act
    section.wake()
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    // Assert
    expect(queries).toEqual([{ search: '', limit: HISTORY_PAGE, within: '/home/ana/acme' }])
    expect(titles()).toEqual(['Task 1', 'Task 2', 'Task 3'])
  })

  it('should not read again when it is woken again soon in the same folder', async () => {
    // Arrange
    const { section, queries, titles } = setup({ folder: '/home/ana/acme' })
    section.wake()
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    // Act
    section.wake()
    await flush()

    // Assert
    expect(queries).toHaveLength(1)
  })

  it('should search every folder with no filter in the box when the tab has no folder', async () => {
    // Arrange
    const { section, queries, body, titles } = setup()

    // Act
    section.wake()
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    // Assert
    expect(queries[0]?.within).toBeUndefined()
    expect(body.querySelector<HTMLButtonElement>('.hscope')?.hidden).toBe(true)
    expect(body.querySelector<HTMLInputElement>('.hsearch')?.placeholder).toBe(
      'Search conversations',
    )
  })

  it('should say in the box which folder it searches when the tab has a project', async () => {
    // Arrange
    const { section, body, titles } = setup({ folder: '/home/ana/acme' })

    // Act
    section.wake()
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    // Assert
    const toggle = body.querySelector<HTMLButtonElement>('.hscope')
    const input = body.querySelector<HTMLInputElement>('.hsearch')
    expect(toggle?.hidden).toBe(false)
    expect(toggle?.getAttribute('aria-pressed')).toBe('true')
    expect(toggle?.getAttribute('aria-label')).toBe('In this folder')
    expect(input?.placeholder).toBe('Search in acme')
    expect(input?.getAttribute('aria-label')).toBe('Search in acme')
  })

  it('should search every folder and back when the folder filter is toggled', async () => {
    // Arrange
    const { section, queries, body, titles } = setup({ folder: '/home/ana/acme' })
    section.wake()
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    const toggle = body.querySelector<HTMLButtonElement>('.hscope')
    const input = body.querySelector<HTMLInputElement>('.hsearch')

    // Act
    toggle?.click()
    await vi.waitFor(() => expect(queries).toHaveLength(2))
    const off = { pressed: toggle?.getAttribute('aria-pressed'), placeholder: input?.placeholder }
    toggle?.click()
    await vi.waitFor(() => expect(queries).toHaveLength(3))

    // Assert
    expect(queries[1]?.within).toBeUndefined()
    expect(off).toEqual({ pressed: 'false', placeholder: 'Search every folder' })
    expect(queries[2]?.within).toBe('/home/ana/acme')
    expect(toggle?.getAttribute('aria-pressed')).toBe('true')
  })

  it('should name the folder in Portuguese when the interface is in Portuguese', async () => {
    // Arrange
    const source: HistorySource = {
      list: async () => ({ items: [], more: false }),
      folder: async () => '/home/ana/acme',
      resume: () => undefined,
      afterPointer: () => undefined,
      now: () => NOW,
    }
    const section = createHistorySection(source, createTranslator('pt-BR'))
    const body = document.createElement('div')
    section.mount?.(body)

    // Act
    section.wake()

    // Assert
    await vi.waitFor(() =>
      expect(body.querySelector<HTMLInputElement>('.hsearch')?.placeholder).toBe('Buscar em acme'),
    )
    expect(body.querySelector('.hscope')?.getAttribute('data-tip')).toBe('Nesta pasta')
  })

  it('should ask for the next page when Show more is clicked', async () => {
    // Arrange
    const { section, queries, body, titles } = setup({ total: 30 })
    section.wake()
    await vi.waitFor(() => expect(queries).toHaveLength(1))
    await flush()
    const more = body.querySelector<HTMLButtonElement>('.hmore')

    // Act
    more?.click()
    await vi.waitFor(() => expect(queries).toHaveLength(2))
    await flush()

    // Assert
    expect(queries[1]?.limit).toBe(HISTORY_PAGE * 2)
    expect(more?.hidden).toBe(true)
    expect(titles().length).toBeGreaterThan(0)
  })

  it('should search after a pause when the user types', async () => {
    // Arrange
    const { section, queries, body, titles } = setup({ total: 12 })
    section.wake()
    await vi.waitFor(() => expect(queries).toHaveLength(1))
    const input = body.querySelector<HTMLInputElement>('.hsearch')
    if (!input) throw new Error('invariant: no search box')

    // Act
    input.value = 'task 12'
    input.dispatchEvent(new Event('input'))
    await vi.waitFor(() => expect(queries).toHaveLength(2))

    // Assert
    expect(queries[1]?.search).toBe('task 12')
    await vi.waitFor(() => expect(titles()).toEqual(['Task 12']))
  })

  it('should say nothing was found when a search matches no conversation', async () => {
    // Arrange
    const { section, queries, body } = setup()
    section.wake()
    await vi.waitFor(() => expect(queries).toHaveLength(1))
    const input = body.querySelector<HTMLInputElement>('.hsearch')
    if (!input) throw new Error('invariant: no search box')

    // Act
    input.value = 'redis'
    input.dispatchEvent(new Event('input'))
    await vi.waitFor(() => expect(queries).toHaveLength(2))

    // Assert
    await vi.waitFor(() =>
      expect(body.querySelector('.hstatus')?.textContent).toBe('No conversation found'),
    )
  })

  it('should resume the conversation when its row is clicked', async () => {
    // Arrange
    const { section, body, resumed, titles } = setup()
    section.wake()
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    // Act
    body.querySelectorAll<HTMLButtonElement>('.hrow')[1]?.click()

    // Assert
    expect(resumed).toEqual(['Task 2'])
  })

  it('should clear the search and list everything again when a found conversation is opened', async () => {
    // Arrange
    const { section, body, queries, resumed, titles } = setup()
    section.wake()
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    const input = body.querySelector<HTMLInputElement>('.hsearch')
    if (!input) throw new Error('invariant: the search box is drawn')
    input.value = '2'
    input.dispatchEvent(new Event('input'))
    await vi.waitFor(() => expect(titles()).toEqual(['Task 2']))

    // Act
    body.querySelector<HTMLButtonElement>('.hrow')?.click()

    // Assert
    expect(resumed).toEqual(['Task 2'])
    expect(input.value).toBe('')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    expect(queries.at(-1)?.search).toBe('')
  })

  it('should name the agent and the folder, branch and age on each row when drawn', async () => {
    // Arrange
    const { section, body, titles } = setup()

    // Act
    section.wake()
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    // Assert
    const first = body.querySelector('.hrow')
    expect(first?.querySelector('.hmeta')?.textContent).toBe('backend · main · 1 min ago')
    expect(first?.querySelector('.smeta')?.textContent).toBe('claude')
  })

  it('should keep the typed search when the panel draws the section again', async () => {
    // Arrange
    const { section, body } = setup()
    const input = body.querySelector<HTMLInputElement>('.hsearch')
    if (!input) throw new Error('invariant: no search box')
    input.value = 'login'
    const next = document.createElement('div')

    // Act
    section.mount?.(next)

    // Assert
    expect(next.querySelector<HTMLInputElement>('.hsearch')?.value).toBe('login')
    expect(body.childElementCount).toBe(0)
  })
})
