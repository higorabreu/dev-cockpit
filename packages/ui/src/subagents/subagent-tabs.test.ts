// @vitest-environment happy-dom
import { createTranslator, type HostApi, type TranscriptUpdate } from '@dck/core'
import { describe, expect, it } from 'vitest'
import { createSubagentTabs } from './subagent-tabs.ts'
import { createSubagentView } from './subagent-view.ts'

const TRANSCRIPT = '/home/ana/.claude/projects/-home-ana-acme/s/subagents/agent-a1.jsonl'

function setup(answer: number | undefined = 7) {
  const calls: string[] = []
  let deliver: (id: number, update: TranscriptUpdate) => void = () => undefined
  const api: Pick<HostApi, 'subagents'> = {
    subagents: {
      follow: async (path) => {
        calls.push(`follow ${path}`)
        return answer
      },
      unfollow: (id) => void calls.push(`unfollow ${id}`),
      onUpdate(listener) {
        deliver = listener
        return () => undefined
      },
    },
  }
  const host = document.createElement('div')
  document.body.replaceChildren(host)
  let changes = 0
  const view = createSubagentView({
    i18n: createTranslator('en'),
    now: () => 90_000,
    back: () => void calls.push('back'),
  })
  const tabs = createSubagentTabs({
    api,
    view,
    host: () => host,
    label: () => 'backend',
    now: () => 90_000,
    onChange: () => {
      changes++
    },
  })
  tabs.apply('tab-1', {
    kind: 'start',
    id: 'a1',
    type: 'Explore',
    task: 'List notes file',
    transcript: TRANSCRIPT,
    at: 30_000,
  })
  const send = (id: number, text: string) =>
    deliver(id, { entries: [{ kind: 'text', text }], reset: false, cut: false })
  const said = () => [...host.querySelectorAll('.sv-entry')].map((entry) => entry.textContent)
  return { tabs, view, host, calls, send, said, changes: () => changes }
}

describe('createSubagentTabs', () => {
  it("should follow the subagent's transcript and show its steps when it opens", async () => {
    // Arrange
    const { tabs, host, calls, send, said } = setup()

    // Act
    const opened = await tabs.open('tab-1', 'hook:a1')
    send(7, 'Reading notes.txt')
    send(8, 'from another follow')

    // Assert
    expect(opened).toBe(true)
    expect(calls).toEqual([`follow ${TRANSCRIPT}`])
    expect(said()).toEqual(['Reading notes.txt'])
    expect(host.hasAttribute('data-subagent-shown')).toBe(true)
    expect(host.querySelector('.sv-type')?.textContent).toBe('Explore')
  })

  it('should keep the steps that arrive before the host answers with the follow', async () => {
    // Arrange
    const { tabs, send, said } = setup()

    // Act
    const opening = tabs.open('tab-1', 'hook:a1')
    send(7, 'early')
    await opening

    // Assert
    expect(said()).toEqual(['early'])
  })

  it('should let the follow go and hide the view when it closes', async () => {
    // Arrange
    const { tabs, host, calls } = setup()
    await tabs.open('tab-1', 'hook:a1')

    // Act
    tabs.close()

    // Assert
    expect(calls).toEqual([`follow ${TRANSCRIPT}`, 'unfollow 7'])
    expect(host.hasAttribute('data-subagent-shown')).toBe(false)
    expect(tabs.shownOn('tab-1')).toBe(false)
  })

  it('should say the subagent finished and keep its steps when it stops while shown', async () => {
    // Arrange
    const { tabs, host, send, said, changes } = setup()
    await tabs.open('tab-1', 'hook:a1')
    send(7, 'Done reading')

    // Act
    tabs.apply('tab-1', { kind: 'stop', id: 'a1' })

    // Assert
    expect(tabs.list('tab-1')).toEqual([])
    expect(host.querySelector('.sv-state')?.textContent).toBe('Finished')
    expect(host.querySelector('.sv-time')?.textContent).toBe('1 min')
    expect(said()).toEqual(['Done reading'])
    expect(changes()).toBe(2)
  })

  it('should close the view and forget the subagents when the tab closes', async () => {
    // Arrange
    const { tabs, calls } = setup()
    await tabs.open('tab-1', 'hook:a1')

    // Act
    tabs.forget('tab-1')

    // Assert
    expect(calls.at(-1)).toBe('unfollow 7')
    expect(tabs.list('tab-1')).toEqual([])
  })

  it('should open nothing when the subagent has no transcript', async () => {
    // Arrange
    const { tabs, calls } = setup()
    tabs.apply('tab-1', {
      kind: 'report',
      child: { id: 'tests', status: 'working' },
      at: 1,
    })

    // Act
    const opened = await tabs.open('tab-1', 'program:tests')

    // Assert
    expect(opened).toBe(false)
    expect(calls).toEqual([])
  })

  it('should let go of a follow that answers after the view closed', async () => {
    // Arrange
    const { tabs, calls } = setup()

    // Act
    const opening = tabs.open('tab-1', 'hook:a1')
    tabs.close()
    await opening

    // Assert
    expect(calls).toEqual([`follow ${TRANSCRIPT}`, 'unfollow 7'])
  })

  it('should go back when Esc is pressed in the view', async () => {
    // Arrange
    const { tabs, view, calls } = setup()
    await tabs.open('tab-1', 'hook:a1')

    // Act
    view.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    // Assert
    expect(calls.at(-1)).toBe('back')
  })
})
