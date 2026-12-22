import {
  type AgentSignal,
  createHub,
  DAEMON_PROTOCOL,
  type ErrorBody,
  errorBody,
  fail,
  ok,
  type Result,
  type SubagentSignal,
  silentLogger,
  type Transport,
} from '@dck/core'
import { connectLoopback, FakeScheduler } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import { startDaemonLink } from './daemon-link.ts'

const tick = () => new Promise((resolve) => setTimeout(resolve, 10))

type Attempt = () => Result<Transport, ErrorBody>

function start(
  attempts: Attempt[],
  replaceDaemon?: (shutdown: () => Promise<boolean>) => Promise<void>,
  onAgentSignal?: (signal: AgentSignal) => void,
) {
  const scheduler = new FakeScheduler()
  const toggles: number[] = []
  const previews: number[] = []
  const signals: AgentSignal[] = []
  const subagents: SubagentSignal[] = []
  const queue = [...attempts]
  let calls = 0
  const link = startDaemonLink({
    connect: async () => {
      calls += 1
      const next = queue.shift()
      if (!next) throw new Error('unexpected connection attempt')
      return next()
    },
    scheduler,
    logger: silentLogger,
    onToggle: () => toggles.push(1),
    onPreview: () => previews.push(1),
    onAgentSignal: onAgentSignal ?? ((signal) => void signals.push(signal)),
    onSubagentSignal: (signal) => void subagents.push(signal),
    replaceDaemon,
    retryMs: 2000,
  })
  return { scheduler, toggles, previews, signals, subagents, link, calls: () => calls }
}

describe('startDaemonLink', () => {
  it('should toggle the window when the daemon publishes a toggle event', async () => {
    const hub = createHub({}, silentLogger)
    const { toggles, link } = start([() => ok(connectLoopback(hub))])
    await tick()

    hub.publish('window', { action: 'toggle' })
    await tick()

    expect(toggles).toHaveLength(1)
    link.stop()
  })

  it('should ignore the event when the daemon publishes something that is not a toggle', async () => {
    const hub = createHub({}, silentLogger)
    const { toggles, link } = start([() => ok(connectLoopback(hub))])
    await tick()

    hub.publish('window', { action: 'explode' })
    await tick()

    expect(toggles).toHaveLength(0)
    link.stop()
  })

  it('should retry after the delay when the daemon is unavailable at first', async () => {
    const hub = createHub({}, silentLogger)
    const { scheduler, toggles, link, calls } = start([
      () => fail(errorBody('DCK-DMN-002')),
      () => ok(connectLoopback(hub)),
    ])
    await tick()

    scheduler.advance(2000)
    await tick()
    hub.publish('window', { action: 'toggle' })
    await tick()

    expect(calls()).toBe(2)
    expect(toggles).toHaveLength(1)
    link.stop()
  })

  it('should reconnect when the connection to the daemon drops', async () => {
    const hub = createHub({}, silentLogger)
    const first = connectLoopback(hub)
    const { scheduler, toggles, link, calls } = start([
      () => ok(first),
      () => ok(connectLoopback(hub)),
    ])
    await tick()

    first.close()
    scheduler.advance(2000)
    await tick()
    hub.publish('window', { action: 'toggle' })
    await tick()

    expect(calls()).toBe(2)
    expect(toggles).toHaveLength(1)
    link.stop()
  })

  it('should not try again when the link was stopped before the retry', async () => {
    const { scheduler, link, calls } = start([() => fail(errorBody('DCK-DMN-002'))])
    await tick()

    link.stop()
    scheduler.advance(10000)
    await tick()

    expect(calls()).toBe(1)
  })

  it('should report the daemon as unavailable only once when several attempts fail', async () => {
    const hub = createHub({}, silentLogger)
    const scheduler = new FakeScheduler()
    let reports = 0
    const link = startDaemonLink({
      connect: async () => fail(errorBody('DCK-DMN-002')),
      scheduler,
      logger: silentLogger,
      onToggle: () => {},
      onPreview: () => {},
      onUnavailable: () => {
        reports += 1
      },
      retryMs: 2000,
    })
    await tick()
    scheduler.advance(2000)
    await tick()
    scheduler.advance(2000)
    await tick()

    expect(reports).toBe(1)
    expect(hub).toBeDefined()
    link.stop()
  })

  it('should report the daemon as unavailable again when it stops after being reached', async () => {
    // Arrange
    const hub = createHub({ info: () => ({ protocol: DAEMON_PROTOCOL }) }, silentLogger)
    const scheduler = new FakeScheduler()
    const first = connectLoopback(hub)
    const attempts: Attempt[] = [
      () => fail(errorBody('DCK-DMN-002')),
      () => ok(first),
      () => fail(errorBody('DCK-DMN-002')),
      () => fail(errorBody('DCK-DMN-002')),
    ]
    let reports = 0
    const link = startDaemonLink({
      connect: async () => attempts.shift()?.() ?? fail(errorBody('DCK-DMN-002')),
      scheduler,
      logger: silentLogger,
      onToggle: () => {},
      onPreview: () => {},
      onUnavailable: () => {
        reports += 1
      },
      retryMs: 2000,
    })
    await tick()
    scheduler.advance(2000)
    await tick()

    // Act
    first.close()
    scheduler.advance(2000)
    await tick()
    scheduler.advance(2000)
    await tick()

    // Assert
    expect(reports).toBe(2)
    link.stop()
  })

  it('should pass an agent signal to the handler when the daemon publishes a valid one', async () => {
    const hub = createHub({}, silentLogger)
    const { signals, link } = start([() => ok(connectLoopback(hub))])
    await tick()

    hub.publish('agent', { ptyId: 2, state: 'needs-you' })
    hub.publish('agent', { ptyId: 2, state: 'unknown' })
    await tick()

    expect(signals).toEqual([{ ptyId: 2, state: 'needs-you' }])
    link.stop()
  })

  it('should pass a subagent signal to the handler when the daemon publishes a valid one', async () => {
    const hub = createHub({}, silentLogger)
    const { subagents, link } = start([() => ok(connectLoopback(hub))])
    await tick()

    hub.publish('subagent', { ptyId: 2, id: 'a1', running: false })
    hub.publish('subagent', { ptyId: 2, id: '../a1', running: true })
    await tick()

    expect(subagents).toEqual([{ ptyId: 2, id: 'a1', running: false }])
    link.stop()
  })

  it('should open the preview and not the window when the daemon asks for it', async () => {
    const hub = createHub({}, silentLogger)
    const { toggles, previews, link } = start([() => ok(connectLoopback(hub))])
    await tick()

    hub.publish('window', { action: 'preview' })
    await tick()

    expect(previews).toHaveLength(1)
    expect(toggles).toHaveLength(0)
    link.stop()
  })

  it('should keep the link working when the agent signal handler throws', async () => {
    const hub = createHub({}, silentLogger)
    const { toggles, link } = start([() => ok(connectLoopback(hub))], undefined, () => {
      throw new Error('boom')
    })
    await tick()

    hub.publish('agent', { ptyId: 1, state: 'working' })
    hub.publish('window', { action: 'toggle' })
    await tick()

    expect(toggles).toHaveLength(1)
    link.stop()
  })

  describe('daemon version', () => {
    const current = () => createHub({ info: () => ({ protocol: DAEMON_PROTOCOL }) }, silentLogger)

    it('should keep the connection when the daemon speaks the current protocol', async () => {
      let replaced = 0
      const { toggles, link } = start([() => ok(connectLoopback(current()))], async () => {
        replaced += 1
      })
      await tick()

      expect(replaced).toBe(0)
      expect(toggles).toHaveLength(0)
      link.stop()
    })

    it('should ask to replace the daemon when it is older and does not know info', async () => {
      const legacy = createHub({}, silentLogger)
      const calls: string[] = []
      const { link } = start([() => ok(connectLoopback(legacy))], async (shutdown) => {
        calls.push(`replace shutdown=${await shutdown()}`)
      })
      await tick()

      expect(calls).toEqual(['replace shutdown=false'])
      link.stop()
    })

    it('should ask to replace the daemon when its protocol is different', async () => {
      const older = createHub(
        { info: () => ({ protocol: DAEMON_PROTOCOL - 1 }), shutdown: () => ({ stopping: true }) },
        silentLogger,
      )
      const calls: string[] = []
      const { link } = start([() => ok(connectLoopback(older))], async (shutdown) => {
        calls.push(`replace shutdown=${await shutdown()}`)
      })
      await tick()

      expect(calls).toEqual(['replace shutdown=true'])
      link.stop()
    })

    it('should stop trying to replace after a couple of attempts when it keeps finding an old daemon', async () => {
      const legacy = () => createHub({}, silentLogger)
      let replaced = 0
      const { scheduler, link } = start(
        [
          () => ok(connectLoopback(legacy())),
          () => ok(connectLoopback(legacy())),
          () => ok(connectLoopback(legacy())),
        ],
        async () => {
          replaced += 1
        },
      )
      await tick()
      scheduler.advance(2000)
      await tick()
      scheduler.advance(2000)
      await tick()

      expect(replaced).toBe(2)
      link.stop()
    })
  })
})
