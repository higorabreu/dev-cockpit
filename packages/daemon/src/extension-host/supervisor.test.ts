import {
  type ChildChannel,
  createHub,
  DckError,
  type ErrorBody,
  type Handler,
  HOST_METHODS,
  type HostLimits,
  type Logger,
  type Result,
  silentLogger,
} from '@dck/core'
import { connectLoopback, FakeClock, FakeScheduler } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import { createHostSupervisor, type HostExtension } from './supervisor.ts'

const LIMITS: HostLimits = {
  startMs: 100,
  callMs: 1_000,
  pingMs: 200,
  idleMs: 60_000,
  deactivateMs: 50,
}

const EXTENSION: HostExtension = {
  id: 'acme.tracker',
  version: '1.0.0',
  location: 'file:///home/ana/.local/share/dck/extensions/acme.tracker/',
  main: 'index.mjs',
  connectors: ['acme-tracker'],
  permissions: { network: ['connection'] },
}

const ACCOUNT = { url: 'https://tracker.example.com', token: 'acme-token-123' }
const ITEMS = { connector: 'acme-tracker', view: 'acme-tasks', account: ACCOUNT }

const never = () => new Promise<never>(() => undefined)
const codeOf = (result: Result<unknown, ErrorBody>) =>
  result.ok ? undefined : result.error.data?.code
const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

interface FakeChild extends ChildChannel {
  readonly killed: () => boolean
  // The process dies on its own
  exit(): void
}

function fakeChild(handlers: Readonly<Record<string, Handler>>): FakeChild {
  const transport = connectLoopback(createHub(handlers, silentLogger))
  const listeners = new Set<() => void>()
  let exited = false
  const exit = () => {
    if (exited) return
    exited = true
    transport.close()
    for (const listener of listeners) listener()
  }
  return {
    transport,
    killed: () => exited,
    kill: exit,
    exit,
    onExit(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

function setup(overrides: Readonly<Record<string, Handler>> = {}) {
  const calls: string[] = []
  const counted =
    (method: string, handler: Handler): Handler =>
    (params, peer, signal) => {
      calls.push(method)
      return handler(params, peer, signal)
    }
  const defaults: Record<string, Handler> = {
    [HOST_METHODS.initialize]: () => ({ apiVersion: 1 }),
    [HOST_METHODS.activate]: () => ({ connectors: ['acme-tracker'] }),
    [HOST_METHODS.items]: () => ({ ok: true, value: [] }),
    [HOST_METHODS.currentUser]: () => ({ ok: true, value: { name: 'Ana' } }),
    [HOST_METHODS.ping]: () => 'pong',
    [HOST_METHODS.shutdown]: () => null,
  }
  const handlers = Object.fromEntries(
    Object.entries({ ...defaults, ...overrides }).map(([method, handler]) => [
      method,
      counted(method, handler),
    ]),
  )
  const children: FakeChild[] = []
  const logs: { level: string; message: string; context?: Record<string, unknown> }[] = []
  const record =
    (level: string): Logger['info'] =>
    (message, context) =>
      void logs.push({ level, message, context })
  const clock = new FakeClock()
  const scheduler = new FakeScheduler()
  const supervisor = createHostSupervisor({
    spawn: () => {
      const child = fakeChild(handlers)
      children.push(child)
      return child
    },
    clock,
    scheduler,
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
    appVersion: '0.18.0',
    limits: LIMITS,
  })
  // The clock and the timers move together, as they do in the daemon
  const advance = async (milliseconds: number) => {
    await flush()
    clock.time += milliseconds
    scheduler.advance(milliseconds)
    await flush()
  }
  const logged = (message: string) => logs.filter((entry) => entry.message === message)
  const count = (method: string) => calls.filter((called) => called === method).length
  return { supervisor, children, advance, logged, count, calls }
}

describe('host supervisor', () => {
  it('should start no host when no connector is called', async () => {
    // Arrange
    const { supervisor, children } = setup()

    // Act
    await supervisor.shutdown()

    // Assert
    expect(children).toHaveLength(0)
  })

  it('should start one host and activate the extension once when calls arrive together', async () => {
    // Arrange
    const { supervisor, children, count } = setup()

    // Act
    const results = await Promise.all([
      supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS),
      supervisor.call(EXTENSION, HOST_METHODS.currentUser, {
        connector: 'acme-tracker',
        account: ACCOUNT,
      }),
      supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS),
    ])

    // Assert
    expect(results.map((result) => result.ok)).toEqual([true, true, true])
    expect(children).toHaveLength(1)
    expect(count(HOST_METHODS.initialize)).toBe(1)
    expect(count(HOST_METHODS.activate)).toBe(1)
  })

  it('should send the initialize and activate parameters the host expects', async () => {
    // Arrange
    const seen: unknown[] = []
    const { supervisor } = setup({
      [HOST_METHODS.initialize]: (params) => {
        seen.push(params)
        return { apiVersion: 1 }
      },
      [HOST_METHODS.activate]: (params) => {
        seen.push(params)
        return { connectors: ['acme-tracker'] }
      },
    })

    // Act
    await supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)

    // Assert
    expect(seen).toEqual([
      { apiVersion: 1, apiMinor: 0, appVersion: '0.18.0' },
      {
        extension: 'acme.tracker',
        version: '1.0.0',
        location: EXTENSION.location,
        main: 'index.mjs',
        connectors: ['acme-tracker'],
        permissions: { network: ['connection'] },
      },
    ])
  })

  it('should start a new host after the backoff delay when the host crashes', async () => {
    // Arrange
    const { supervisor, children, advance, logged } = setup()
    await supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)
    children[0]?.exit()

    // Act
    const pending = supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)
    await advance(499)
    const beforeDelay = children.length
    await advance(1)
    const result = await pending

    // Assert
    expect(beforeDelay).toBe(1)
    expect(children).toHaveLength(2)
    expect(result.ok).toBe(true)
    expect(logged('extension host crashed')[0]?.context).toEqual({
      reason: 'exited',
      active: ['acme.tracker'],
      calls: [],
    })
  })

  it('should fail with DCK-EXT-010 when the host crashes for the fourth time in five minutes', async () => {
    // Arrange
    const { supervisor, children, advance, logged } = setup()
    for (let crash = 0; crash < 4; crash++) {
      const pending = supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)
      await advance(5_000)
      await pending
      children.at(-1)?.exit()
    }

    // Act
    const result = await supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-010')
    expect(children).toHaveLength(4)
    expect(logged('extension host stopped after repeated failures')).toHaveLength(1)
  })

  it('should start the host again when the extensions change after it stopped', async () => {
    // Arrange
    const { supervisor, children, advance } = setup()
    for (let crash = 0; crash < 4; crash++) {
      const pending = supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)
      await advance(5_000)
      await pending
      children.at(-1)?.exit()
    }

    // Act
    await supervisor.reset()
    const result = await supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)

    // Assert
    expect(result.ok).toBe(true)
    expect(children).toHaveLength(5)
  })

  it('should fail with DCK-EXT-011 and cancel the request when a call misses its deadline', async () => {
    // Arrange
    let cancelled = false
    const { supervisor, children, advance } = setup({
      [HOST_METHODS.items]: (_params, _peer, signal) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            cancelled = true
            resolve(null)
          })
        }),
    })

    // Act
    const pending = supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)
    await advance(LIMITS.callMs)
    const result = await pending
    await advance(LIMITS.pingMs)

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-011')
    expect(cancelled).toBe(true)
    expect(children[0]?.killed()).toBe(false)
  })

  it('should kill the host and count a crash when it does not answer a ping after a missed deadline', async () => {
    // Arrange
    const { supervisor, children, advance, logged } = setup({
      [HOST_METHODS.items]: never,
      [HOST_METHODS.ping]: never,
    })
    const pending = supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)
    await advance(LIMITS.callMs)
    await pending

    // Act
    await advance(LIMITS.pingMs)

    // Assert
    expect(children[0]?.killed()).toBe(true)
    expect(logged('extension host crashed')[0]?.context).toMatchObject({ reason: 'unresponsive' })
  })

  it('should name the extensions with calls in flight when the host crashes', async () => {
    // Arrange
    const { supervisor, children, logged } = setup({ [HOST_METHODS.items]: never })
    const pending = supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)
    await flush()

    // Act
    children[0]?.exit()
    const result = await pending

    // Assert
    expect(result.ok).toBe(false)
    expect(logged('extension host crashed')[0]?.context).toEqual({
      reason: 'exited',
      active: ['acme.tracker'],
      calls: ['acme.tracker'],
    })
  })

  it('should fail with DCK-EXT-009 and count a crash when the host does not start in time', async () => {
    // Arrange
    const { supervisor, children, advance, logged } = setup({ [HOST_METHODS.initialize]: never })

    // Act
    const pending = supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)
    await advance(LIMITS.startMs)
    const result = await pending

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-009')
    expect(children[0]?.killed()).toBe(true)
    expect(logged('extension host crashed')[0]?.context).toMatchObject({
      reason: 'start timed out',
    })
  })

  it('should fail with DCK-EXT-009 and keep the host when an extension fails to activate', async () => {
    // Arrange
    const { supervisor, children, logged } = setup({
      [HOST_METHODS.activate]: () => {
        throw new DckError('DCK-EXT-009', 'activate threw')
      },
    })

    // Act
    const result = await supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-009')
    expect(children[0]?.killed()).toBe(false)
    expect(logged('extension host crashed')).toHaveLength(0)
    expect(logged('extension could not start')[0]?.context).toEqual({
      extension: 'acme.tracker',
      code: 'DCK-EXT-009',
    })
  })

  it('should log the declared connectors an extension never registered', async () => {
    // Arrange
    const extension = { ...EXTENSION, connectors: ['acme-tracker', 'acme-other'] }
    const { supervisor, logged } = setup()

    // Act
    const result = await supervisor.call(extension, HOST_METHODS.items, {
      ...ITEMS,
      connector: 'acme-other',
    })

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-009')
    expect(logged('declared connectors never registered')[0]?.context).toEqual({
      extension: 'acme.tracker',
      connectors: ['acme-other'],
    })
  })

  it('should stop the host without counting a crash when no call arrives for a while', async () => {
    // Arrange
    const { supervisor, children, advance, logged, count } = setup()
    await supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)

    // Act
    await advance(LIMITS.idleMs)
    const result = await supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)

    // Assert
    expect(count(HOST_METHODS.shutdown)).toBe(1)
    expect(children[0]?.killed()).toBe(true)
    expect(logged('extension host crashed')).toHaveLength(0)
    expect(logged('extension host stopped')[0]?.context).toEqual({ reason: 'idle' })
    expect(result.ok).toBe(true)
    expect(children).toHaveLength(2)
  })

  it('should ask the host to shut down and then kill it when the daemon stops', async () => {
    // Arrange
    const { supervisor, children, count } = setup()
    await supervisor.call(EXTENSION, HOST_METHODS.items, ITEMS)

    // Act
    await supervisor.shutdown()

    // Assert
    expect(count(HOST_METHODS.shutdown)).toBe(1)
    expect(children[0]?.killed()).toBe(true)
  })
})
