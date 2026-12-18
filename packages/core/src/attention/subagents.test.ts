import { describe, expect, it } from 'vitest'
import { MAX_SUBAGENTS, type Subagent, subagentsAfter } from './subagents.ts'

const start = (id: string, at = 1000) =>
  subagentsAfter([], { kind: 'start', id, type: 'Explore', task: 'List files', at })

describe('subagentsAfter', () => {
  it('should add a subagent when it starts', () => {
    // Act
    const list = subagentsAfter([], {
      kind: 'start',
      id: 'a1',
      type: 'Explore',
      task: 'List files',
      transcript: '/home/ana/.claude/projects/-home-ana-backend/s/subagents/agent-a1.jsonl',
      at: 1000,
    })

    // Assert
    expect(list).toEqual([
      {
        key: 'hook:a1',
        source: 'hook',
        id: 'a1',
        type: 'Explore',
        task: 'List files',
        transcript: '/home/ana/.claude/projects/-home-ana-backend/s/subagents/agent-a1.jsonl',
        state: 'working',
        startedAt: 1000,
      },
    ])
  })

  it('should remove a subagent when it stops', () => {
    expect(subagentsAfter(start('a1'), { kind: 'stop', id: 'a1' })).toEqual([])
  })

  it('should keep the same list when an unknown subagent stops', () => {
    // Arrange: the agent's own helpers stop without having been seen to start
    const list = start('a1')

    // Act
    const after = subagentsAfter(list, { kind: 'stop', id: 'helper' })

    // Assert
    expect(after).toBe(list)
  })

  it('should keep the first start time when the same subagent starts again', () => {
    const list = subagentsAfter(start('a1', 1000), { kind: 'start', id: 'a1', at: 5000 })

    expect(list.map((item) => item.startedAt)).toEqual([1000])
  })

  it("should show a program's child while it works or is blocked and drop it when it rests", () => {
    // Arrange
    const working = subagentsAfter([], {
      kind: 'report',
      child: { id: 'tests', status: 'working', title: 'Tests' },
      at: 10,
    })

    // Act
    const blocked = subagentsAfter(working, {
      kind: 'report',
      child: { id: 'tests', status: 'needs-you' },
      at: 20,
    })
    const done = subagentsAfter(blocked, {
      kind: 'report',
      child: { id: 'tests', status: 'your-turn' },
      at: 30,
    })

    // Assert
    expect(blocked.map((item) => [item.state, item.startedAt])).toEqual([['needs-you', 10]])
    expect(done).toEqual([])
  })

  it('should drop a cleared record and every record beneath it', () => {
    // Arrange
    let list: readonly Subagent[] = []
    for (const id of ['build', 'build/test', 'buildx', 'lint'])
      list = subagentsAfter(list, { kind: 'report', child: { id, status: 'working' }, at: 1 })

    // Act
    const after = subagentsAfter(list, {
      kind: 'report',
      child: { id: 'build', status: 'ended' },
      at: 2,
    })

    // Assert
    expect(after.map((item) => item.id)).toEqual(['buildx', 'lint'])
  })

  it("should show one row with the program's state when a record has a hook subagent's id", () => {
    // Arrange: Claude Code writes `id=<agent_id>:title=<description>` for the subagent its hook reported
    const list = start('a190b57b67af9b14b', 1000)

    // Act
    const working = subagentsAfter(list, {
      kind: 'report',
      child: { id: 'a190b57b67af9b14b', status: 'working', title: 'Current US president' },
      at: 2000,
    })
    const blocked = subagentsAfter(working, {
      kind: 'report',
      child: { id: 'a190b57b67af9b14b', status: 'needs-you' },
      at: 3000,
    })

    // Assert
    expect(working).toBe(list)
    expect(blocked).toEqual([{ ...list[0], state: 'needs-you' }])
  })

  it("should turn a program's row into the hook's when the hook starts after the record", () => {
    // Arrange: the record reaches the terminal before the hook goes through the daemon
    let list = subagentsAfter([], {
      kind: 'report',
      child: { id: 'tests', status: 'working' },
      at: 1,
    })
    list = subagentsAfter(list, {
      kind: 'report',
      child: { id: 'a1', status: 'needs-you', title: 'List files' },
      at: 10,
    })

    // Act
    const after = subagentsAfter(list, {
      kind: 'start',
      id: 'a1',
      type: 'Explore',
      task: 'List files',
      transcript: '/home/ana/.claude/projects/-home-ana-backend/s/subagents/agent-a1.jsonl',
      at: 20,
    })

    // Assert
    expect(after).toEqual([
      list[0],
      {
        key: 'hook:a1',
        source: 'hook',
        id: 'a1',
        type: 'Explore',
        task: 'List files',
        transcript: '/home/ana/.claude/projects/-home-ana-backend/s/subagents/agent-a1.jsonl',
        state: 'needs-you',
        startedAt: 10,
      },
    ])
  })

  it("should drop a hook subagent when the program's record with its id is cleared", () => {
    // Act
    const after = subagentsAfter(start('a1'), {
      kind: 'report',
      child: { id: 'a1', status: 'ended' },
      at: 2,
    })

    // Assert
    expect(after).toEqual([])
  })

  it('should keep a program record apart when no hook subagent has its id', () => {
    // Act
    const list = subagentsAfter(start('a1'), {
      kind: 'report',
      child: { id: 'review', status: 'working', title: 'Review' },
      at: 2,
    })

    // Assert
    expect(list.map((item) => item.key)).toEqual(['hook:a1', 'program:review'])
  })

  it('should forget every subagent when the agent itself ends', () => {
    expect(subagentsAfter(start('a1'), { kind: 'clear' })).toEqual([])
  })

  it('should keep only the newest ones when a program reports more than the cap', () => {
    // Arrange
    let list: readonly Subagent[] = []

    // Act
    for (let n = 0; n < MAX_SUBAGENTS + 3; n++)
      list = subagentsAfter(list, { kind: 'start', id: `a${n}`, at: n })

    // Assert
    expect(list).toHaveLength(MAX_SUBAGENTS)
    expect(list[0]?.id).toBe('a3')
  })
})
