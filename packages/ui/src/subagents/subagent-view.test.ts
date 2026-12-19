// @vitest-environment happy-dom
import { createTranslator, type Subagent } from '@dck/core'
import { describe, expect, it } from 'vitest'
import { createSubagentView } from './subagent-view.ts'

const explore: Subagent = {
  key: 'hook:a1',
  source: 'hook',
  id: 'a1',
  type: 'Explore',
  state: 'working',
  startedAt: 0,
  transcript: '/home/ana/.claude/projects/-home-ana-acme/s/subagents/agent-a1.jsonl',
}

function setup() {
  const host = document.createElement('div')
  document.body.replaceChildren(host)
  const view = createSubagentView({
    i18n: createTranslator('pt-BR'),
    now: () => 5000,
    back: () => undefined,
  })
  view.show(host, { tab: 'backend', subagent: explore })
  const notes = () => [...host.querySelectorAll('.sv-note')].map((note) => note.textContent)
  const entries = () => [...host.querySelectorAll('.sv-entry')].map((entry) => entry.className)
  return { view, host, notes, entries }
}

describe('createSubagentView', () => {
  it('should say it waits until the first steps arrive', () => {
    const { notes, host } = setup()

    expect(notes()).toEqual(['Aguardando os primeiros passos…'])
    expect(host.querySelector('.sv-flag')?.textContent).toBe('Somente leitura')
    expect(host.querySelector('.sv-back')?.getAttribute('data-tip')).toBe('Voltar para backend')
  })

  it('should show each kind of step and note that earlier ones are left out when the view starts partway', () => {
    // Arrange
    const { view, notes, entries, host } = setup()

    // Act
    view.apply({
      entries: [
        { kind: 'request', text: 'List the files' },
        { kind: 'tool', tool: 'Bash', text: 'ls' },
        { kind: 'result', text: 'No such file', error: true },
        { kind: 'text', text: 'Nothing there' },
      ],
      reset: false,
      cut: true,
    })

    // Assert
    expect(notes()).toEqual(['Passos anteriores omitidos'])
    expect(entries()).toEqual([
      'sv-entry sv-request',
      'sv-entry sv-tool',
      'sv-entry sv-result',
      'sv-entry sv-text',
    ])
    expect(host.querySelector('.sv-failed')?.textContent).toBe('Falhou')
  })

  it('should start over when the transcript was replaced', () => {
    // Arrange
    const { view, entries } = setup()
    view.apply({ entries: [{ kind: 'text', text: 'old' }], reset: false, cut: false })

    // Act
    view.apply({ entries: [{ kind: 'text', text: 'new' }], reset: true, cut: false })

    // Assert
    expect(entries()).toEqual(['sv-entry sv-text'])
  })

  it('should keep only the latest steps when a subagent writes a great many', () => {
    // Arrange
    const { view, entries } = setup()
    const many = Array.from({ length: 1200 }, (_, n) => ({ kind: 'text' as const, text: `${n}` }))

    // Act
    view.apply({ entries: many, reset: false, cut: false })

    // Assert
    expect(entries()).toHaveLength(1000)
  })
})
