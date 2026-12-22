// @vitest-environment happy-dom
import {
  type AgentProfile,
  type AgentState,
  createTranslator,
  type FinishedCommand,
  type SessionActivityInfo,
  type Subagent,
  UNKNOWN_FOREGROUND,
} from '@dck/core'
import { describe, expect, it } from 'vitest'
import { createSessionsSection, type SessionsSource } from './sessions-section.ts'

const acme: AgentProfile = { id: 'acme', name: 'Acme Agent', processes: ['acme'] }
const running: SessionActivityInfo = {
  cwd: '/home/ana/acme',
  process: 'acme',
  activity: 'agent',
  agent: acme,
}

const noSubagents = {
  subagents: () => [],
  openSubagent: () => undefined,
  now: () => 0,
  render: () => undefined,
}

function draw(
  locale: 'en' | 'pt-BR' = 'en',
  waiting = 0,
  agents: Record<string, AgentState> = {},
  subagents: Record<string, readonly Subagent[]> = {},
) {
  const calls: string[] = []
  const source: SessionsSource = {
    tabs: () => [
      { id: 'tab-1', label: 'backend' },
      { id: 'tab-2', label: 'frontend' },
    ],
    activeId: () => 'tab-1',
    info: (id) => (id === 'tab-1' ? running : undefined),
    agent: (id) => agents[id],
    finished: () => undefined,
    needsYou: () => false,
    finishedCount: () => waiting,
    select: (id) => void calls.push(`select ${id}`),
    subagents: (id) => subagents[id] ?? [],
    openSubagent: (tabId, key) => void calls.push(`open ${tabId} ${key}`),
    now: () => 65_000,
    render: () => void calls.push('render'),
  }
  const section = createSessionsSection(source, createTranslator(locale))
  const body = section.body()
  document.body.replaceChildren(body)
  section.mount?.(body)
  return { body, calls, section }
}

describe('sessions section, rail dot', () => {
  it('should count no waiting tab when nothing waits for the user', () => {
    const { section } = draw()

    expect(section.waiting()).toBe(0)
  })

  it('should count the tabs that wait for the user when some finished out of sight', () => {
    const { section } = draw('en', 12)

    expect(section.waiting()).toBe(12)
  })
})

function stateText(
  info: SessionActivityInfo,
  locale: 'en' | 'pt-BR',
  finished?: FinishedCommand,
  asks = false,
): string | null | undefined {
  const source: SessionsSource = {
    tabs: () => [{ id: 'tab-1', label: 'backend' }],
    activeId: () => 'tab-1',
    info: () => info,
    agent: () => undefined,
    finished: () => finished,
    needsYou: () => asks,
    finishedCount: () => (finished ? 1 : 0),
    select: () => undefined,
    ...noSubagents,
  }
  const body = createSessionsSection(source, createTranslator(locale)).body()
  return body.querySelector('.sstate')?.textContent
}

describe('sessions section, unknown command', () => {
  const unknown: SessionActivityInfo = {
    cwd: '/home/ana/acme',
    process: UNKNOWN_FOREGROUND,
    activity: 'busy',
  }

  it.each([
    { locale: 'en' as const, expected: 'Running a command' },
    { locale: 'pt-BR' as const, expected: 'Executando um comando' },
  ])(
    'should say a command is running in $locale when its name is unknown',
    ({ locale, expected }) => {
      expect(stateText(unknown, locale)).toBe(expected)
    },
  )

  it('should name the command when it is known', () => {
    expect(stateText({ ...unknown, process: 'pnpm' }, 'en')).toBe('Running pnpm')
  })

  it.each([
    { locale: 'en' as const, expected: 'Finished in 42 s' },
    { locale: 'pt-BR' as const, expected: 'Terminou em 42 s' },
  ])(
    'should leave the name out in $locale when an unknown command finished',
    ({ locale, expected }) => {
      const finished = {
        process: UNKNOWN_FOREGROUND,
        durationMs: 42_000,
        source: 'command' as const,
      }

      expect(stateText(unknown, locale, finished)).toBe(expected)
    },
  )

  it.each([
    { source: 'agent' as const, expected: 'Terminou em 17 s' },
    { source: 'command' as const, expected: 'Terminou, pnpm em 17 s' },
  ])(
    'should name what finished only when it was a command, given $source',
    ({ source, expected }) => {
      const finished = { process: 'pnpm', durationMs: 17_000, source }

      expect(stateText(unknown, 'pt-BR', finished)).toBe(expected)
    },
  )
})

describe('sessions section, mascot', () => {
  const mount = (agents: Record<string, AgentState>, holder?: ReturnType<typeof draw>) => {
    const drawn = holder ?? draw('en', 0, agents)
    const body = drawn.section.body()
    document.body.replaceChildren(body)
    drawn.section.mount?.(body)
    return { drawn, body }
  }

  it("should show each row's mascot in its state when the section is mounted", () => {
    const { body } = mount({ 'tab-1': 'working' })

    const states = [...body.querySelectorAll('.srow .mascot')].map((svg) =>
      svg.getAttribute('data-state'),
    )

    expect(states).toEqual(['working', 'shell'])
  })

  it('should keep the redraw comparison stable when nothing changed', () => {
    const { section } = draw('en', 0, { 'tab-1': 'working' })

    expect(section.body().innerHTML).toBe(section.body().innerHTML)
  })

  it('should keep the same figure, so its head can turn from where it is, when the state changes', () => {
    // Arrange
    const agents: Record<string, AgentState> = { 'tab-1': 'working' }
    const drawn = draw('en', 0, agents)
    const first = mount(agents, drawn).body.querySelector('.mascot')

    // Act
    agents['tab-1'] = 'your-turn'
    const next = mount(agents, drawn).body.querySelector('.mascot')

    // Assert
    expect(next).toBe(first)
    expect(next?.getAttribute('data-state')).toBe('your-turn')
  })
})

describe('sessions section, agent text', () => {
  it.each([
    { state: 'working' as const, expected: 'Acme Agent working' },
    { state: 'your-turn' as const, expected: 'Acme Agent waiting for you' },
  ])('should say what the face shows when the agent signals $state', ({ state, expected }) => {
    const { body } = draw('en', 0, { 'tab-1': state })

    expect(body.querySelector('.sstate')?.textContent).toBe(expected)
  })

  it('should say the agent runs when it sends no signal', () => {
    const { body } = draw('en')

    expect(body.querySelector('.sstate')?.textContent).toBe('Acme Agent running')
  })

  it.each([
    { locale: 'en' as const, expected: 'Acme Agent needs you' },
    { locale: 'pt-BR' as const, expected: 'Acme Agent precisa de você' },
  ])('should name the agent in $locale when it needs the user', ({ locale, expected }) => {
    expect(stateText(running, locale, undefined, true)).toBe(expected)
  })

  it('should say an agent needs the user when the tab runs no known agent', () => {
    const shell: SessionActivityInfo = { cwd: '/home/ana/acme', process: 'bash', activity: 'idle' }

    expect(stateText(shell, 'en', undefined, true)).toBe('The agent needs you')
  })
})

describe('sessions section, subagents', () => {
  const explore: Subagent = {
    key: 'hook:a1',
    source: 'hook',
    id: 'a1',
    type: 'Explore',
    task: 'List notes file',
    state: 'working',
    startedAt: 1000,
    transcript: '/home/ana/.claude/projects/-home-ana-acme/s/subagents/agent-a1.jsonl',
  }
  const tests: Subagent = {
    key: 'program:tests',
    source: 'program',
    id: 'tests',
    type: 'Tests',
    state: 'needs-you',
    startedAt: 5000,
  }

  it('should give a row no toggle and no count when its tab runs no subagent', () => {
    const { body } = draw()

    expect(body.querySelector('.subtoggle')).toBeNull()
    expect(body.querySelector('.subcount')).toBeNull()
  })

  it('should give the row a folded toggle and the count before its folder when its agent runs subagents', () => {
    // Act
    const { body } = draw('pt-BR', 0, {}, { 'tab-1': [explore, tests] })

    // Assert
    const toggle = body.querySelector('.subtoggle')
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')
    expect(toggle?.getAttribute('aria-label')).toBe('Mostrar subagentes, 2 subagentes')
    expect(toggle?.textContent).toBe('')
    const count = body.querySelector('.subcount')
    expect(count?.textContent).toBe('+2')
    expect(count?.getAttribute('data-tip')).toBe('2 subagentes')
    expect(count?.nextElementSibling?.className).toBe('smeta')
    expect(body.querySelector('.sub')).toBeNull()
  })

  it('should drop the count when the row unfolds', () => {
    // Arrange
    const { body, section } = draw('en', 0, {}, { 'tab-1': [explore, tests] })

    // Act
    body.querySelector<HTMLElement>('.subtoggle')?.click()
    const open = section.body()

    // Assert
    expect(open.querySelector('.subcount')).toBeNull()
    expect(open.querySelector('.subtoggle')?.getAttribute('aria-expanded')).toBe('true')
  })

  it('should show each subagent with its type, task, state and time when the row unfolds', () => {
    // Arrange
    const { body, calls, section } = draw('en', 0, {}, { 'tab-1': [explore, tests] })

    // Act
    body.querySelector<HTMLElement>('.subtoggle')?.click()
    const open = section.body()
    document.body.replaceChildren(open)
    section.mount?.(open)

    // Assert
    const rows = [...open.querySelectorAll('.sub')].map((row) => [
      row.tagName,
      row.querySelector('.subglyph')?.getAttribute('aria-label'),
      row.querySelector('.subtype')?.textContent,
      row.querySelector('.subtask')?.textContent ?? '',
      row.querySelector('.subtime')?.textContent,
    ])
    expect(calls).toEqual(['render'])
    expect(rows).toEqual([
      ['BUTTON', 'Working', 'Explore', 'List notes file', '1 min 4 s'],
      ['DIV', 'Needs you', 'Tests', '', '1 min'],
    ])
    expect(open.querySelector('.subtoggle')?.getAttribute('aria-expanded')).toBe('true')
  })

  it('should open the subagent when its row is clicked', () => {
    // Arrange
    const { body, section, calls } = draw('en', 0, {}, { 'tab-1': [explore] })
    body.querySelector<HTMLElement>('.subtoggle')?.click()
    const open = section.body()

    // Act
    open.querySelector<HTMLElement>('.sub')?.click()

    // Assert
    expect(calls).toEqual(['render', 'open tab-1 hook:a1'])
  })

  it('should fold and unfold with the arrow keys when the row has the focus', () => {
    // Arrange
    const { body, section } = draw('en', 0, {}, { 'tab-1': [explore] })
    const key = (target: Element | null, name: string) =>
      target?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))

    // Act
    key(body.querySelector('.srow'), 'ArrowRight')
    const unfolded = section.body().querySelectorAll('.sub').length
    key(section.body().querySelector('.srow'), 'ArrowLeft')
    const folded = section.body().querySelectorAll('.sub').length

    // Assert
    expect([unfolded, folded]).toEqual([1, 0])
  })
})
