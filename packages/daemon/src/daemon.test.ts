import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectTo } from '@dck/adapter-node-net'
import { createClient, DAEMON_PROTOCOL, silentLogger } from '@dck/core'
import { createFakeViews } from '@dck/core/testing'
import { afterEach, describe, expect, it } from 'vitest'
import type { AccountChecker } from './account-checks.ts'
import { type RunningDaemon, startDaemon } from './daemon.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function boot(checks: ReadonlyMap<string, AccountChecker> = new Map()) {
  const endpoint = join(mkdtempSync(join(tmpdir(), 'dck-daemon-')), 'daemon.sock')
  const started = await startDaemon({
    endpoint,
    logger: silentLogger,
    views: new Map([['gitlab', createFakeViews()]]),
    checks,
  })
  if (!started.ok) throw new Error(started.error.message)
  const daemon: RunningDaemon = started.value
  cleanups.push(() => daemon.stop())
  const newClient = async () => {
    const connected = await connectTo(endpoint, silentLogger)
    if (!connected.ok) throw new Error(connected.error.message)
    const client = createClient(connected.value)
    cleanups.push(async () => client.close())
    return client
  }
  return { endpoint, newClient }
}

describe('startDaemon', () => {
  it('should answer ping when the daemon is running', async () => {
    const { newClient } = await boot()
    const client = await newClient()

    const result = await client.request('ping')

    expect(result).toEqual({ ok: true, value: 'pong' })
  })

  it('should report no delivery when a toggle is requested and no window is connected', async () => {
    const { newClient } = await boot()
    const client = await newClient()

    const result = await client.request('window.toggle')

    expect(result).toEqual({ ok: true, value: { delivered: 0 } })
  })

  it('should deliver a toggle event to the window when the window subscribed', async () => {
    const { newClient } = await boot()
    const window = await newClient()
    const received: unknown[] = []
    await window.subscribe('window', (data) => received.push(data))
    const cli = await newClient()

    const result = await cli.request('window.toggle')
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(result).toEqual({ ok: true, value: { delivered: 1 } })
    expect(received).toEqual([{ action: 'toggle' }])
  })

  it('should refuse to start when another daemon owns the endpoint', async () => {
    const { endpoint } = await boot()

    const second = await startDaemon({
      endpoint,
      logger: silentLogger,
      views: new Map([['gitlab', createFakeViews()]]),
      checks: new Map(),
    })

    expect(second.ok).toBe(false)
  })

  it('should relay an agent signal to a subscriber when the cli signals', async () => {
    const { newClient } = await boot()
    const window = await newClient()
    const received: unknown[] = []
    await window.subscribe('agent', (data) => received.push(data))
    const cli = await newClient()

    const result = await cli.request('agent.signal', { ptyId: 3, state: 'needs-you' })
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(result).toEqual({ ok: true, value: { delivered: 1 } })
    expect(received).toEqual([{ ptyId: 3, state: 'needs-you' }])
  })

  it('should relay a subagent signal to a subscriber when the cli signals one', async () => {
    const { newClient } = await boot()
    const window = await newClient()
    const received: unknown[] = []
    await window.subscribe('subagent', (data) => received.push(data))
    const cli = await newClient()

    const signal = { ptyId: 3, id: 'a1', running: true, type: 'Explore' }
    const result = await cli.request('agent.subagent', signal)
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(result).toEqual({ ok: true, value: { delivered: 1 } })
    expect(received).toEqual([signal])
  })

  it('should reject an agent signal when the state is unknown', async () => {
    const { newClient } = await boot()
    const cli = await newClient()

    const result = await cli.request('agent.signal', { ptyId: 3, state: 'done' })

    expect(!result.ok && result.error.data?.code).toBe('DCK-IPC-003')
  })

  it('should report its protocol version when asked for info', async () => {
    const { newClient } = await boot()
    const client = await newClient()

    expect(await client.request('info')).toEqual({ ok: true, value: { protocol: DAEMON_PROTOCOL } })
  })

  it('should answer and then call the shutdown hook when asked to shut down', async () => {
    let stopped = 0
    const endpoint = join(mkdtempSync(join(tmpdir(), 'dck-daemon-')), 'daemon.sock')
    const started = await startDaemon({
      views: new Map([['gitlab', createFakeViews()]]),
      checks: new Map(),
      endpoint,
      logger: silentLogger,
      onShutdown: () => {
        stopped += 1
      },
    })
    if (!started.ok) throw new Error(started.error.message)
    cleanups.push(() => started.value.stop())
    const connected = await connectTo(endpoint, silentLogger)
    if (!connected.ok) throw new Error(connected.error.message)
    const client = createClient(connected.value)
    cleanups.push(async () => client.close())

    const reply = await client.request('shutdown')
    await new Promise((resolve) => setTimeout(resolve, 120))

    expect(reply).toEqual({ ok: true, value: { stopping: true } })
    expect(stopped).toBe(1)
  })
})

describe('views methods', () => {
  it('should answer a snapshot for the view when it is asked', async () => {
    const { newClient } = await boot()
    const client = await newClient()
    await client.request('views.configure', {
      connector: 'gitlab',
      account: { url: 'https://gl.test' },
    })

    const result = await client.request('views.snapshot', { view: 'review' })

    expect(result).toMatchObject({ ok: true, value: { view: 'review', state: 'idle', items: [] } })
  })

  it('should publish the new state to the subscribers when a view is refreshed', async () => {
    const { newClient } = await boot()
    const window = await newClient()
    const states: string[] = []
    await window.subscribe('views', (data) => states.push((data as { state: string }).state))
    const other = await newClient()
    await other.request('views.configure', {
      connector: 'gitlab',
      account: { url: 'https://gl.test' },
    })

    await other.request('views.refresh', { view: 'mine' })
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(states).toContain('refreshing')
    expect(states.at(-1)).toBe('idle')
  })

  it.each([
    ['an unknown view', { view: 'other' }],
    ['a negative age', { view: 'review', maxAgeMs: -1 }],
    ['no view', {}],
  ])('should refuse the request when it has %s', async (_label, params) => {
    const { newClient } = await boot()
    const client = await newClient()

    const result = await client.request('views.refresh', params)

    expect(result.ok).toBe(false)
  })
})

describe('views per connector', () => {
  it('should refuse to configure a connector the daemon has no code for', async () => {
    const { newClient } = await boot()
    const client = await newClient()

    const result = await client.request('views.configure', {
      connector: 'acme',
      account: { url: 'https://acme.example.com' },
    })

    expect(result.ok).toBe(false)
  })

  it('should leave the views unconfigured when the connector is configured with no account', async () => {
    const { newClient } = await boot()
    const client = await newClient()
    await client.request('views.configure', {
      connector: 'gitlab',
      account: { url: 'https://gl.test' },
    })

    await client.request('views.configure', { connector: 'gitlab', account: null })
    const result = await client.request('views.snapshot', { view: 'mine' })

    expect(result).toMatchObject({ ok: true, value: { view: 'mine', state: 'unconfigured' } })
  })
})

// Records what each check received and answers as a connected account
function recordingChecker() {
  const asked: unknown[] = []
  const checker: AccountChecker = {
    async verify(fields, token) {
      asked.push({ verify: fields, token })
      return { kind: 'connected', account: { url: 'https://gitlab.example.com' }, user: ana }
    },
    async status(account) {
      asked.push({ status: account })
      return { kind: 'error', url: account.url, code: 'DCK-GLB-001' }
    },
  }
  return { checker, asked }
}

const ana = { username: 'ana', name: 'Ana' }

describe('account checks', () => {
  it("should check the typed account with the connector's checker when the window verifies one", async () => {
    // Arrange
    const { checker, asked } = recordingChecker()
    const { newClient } = await boot(new Map([['gitlab', checker]]))
    const window = await newClient()

    // Act
    const result = await window.request('connectors.verify', {
      connector: 'gitlab',
      fields: { url: 'https://gitlab.example.com/acme/' },
      token: 'glpat-secret',
    })

    // Assert
    expect(result).toEqual({
      ok: true,
      value: { kind: 'connected', account: { url: 'https://gitlab.example.com' }, user: ana },
    })
    expect(asked).toEqual([
      { verify: { url: 'https://gitlab.example.com/acme/' }, token: 'glpat-secret' },
    ])
  })

  it("should check the stored account with the connector's checker when the window asks its status", async () => {
    // Arrange
    const { checker, asked } = recordingChecker()
    const { newClient } = await boot(new Map([['gitlab', checker]]))
    const window = await newClient()

    // Act
    const result = await window.request('connectors.status', {
      connector: 'gitlab',
      account: { url: 'https://gitlab.example.com' },
    })

    // Assert
    expect(result).toEqual({
      ok: true,
      value: { kind: 'error', url: 'https://gitlab.example.com', code: 'DCK-GLB-001' },
    })
    expect(asked).toEqual([{ status: { url: 'https://gitlab.example.com' } }])
  })

  it('should refuse a connector this daemon has no code for when the window verifies an account', async () => {
    // Arrange
    const { newClient } = await boot(new Map([['gitlab', recordingChecker().checker]]))
    const window = await newClient()

    // Act
    const result = await window.request('connectors.verify', {
      connector: 'tracker',
      fields: { url: 'https://tracker.example.com' },
      token: 'secret',
    })

    // Assert
    expect(!result.ok && result.error.data?.code).toBe('DCK-IPC-003')
  })

  it.each([
    ['an empty token', { connector: 'gitlab', fields: { url: '' }, token: '' }],
    ['no fields', { connector: 'gitlab', token: 'glpat-secret' }],
    [
      'an address too long',
      { connector: 'gitlab', fields: { url: 'x'.repeat(513) }, token: 'glpat-secret' },
    ],
  ])(
    'should refuse the request without echoing the token when it has %s',
    async (_label, params) => {
      // Arrange
      const { checker, asked } = recordingChecker()
      const { newClient } = await boot(new Map([['gitlab', checker]]))
      const window = await newClient()

      // Act
      const result = await window.request('connectors.verify', params)

      // Assert
      expect(!result.ok && result.error.data?.code).toBe('DCK-IPC-003')
      expect(JSON.stringify(result)).not.toContain('glpat-secret')
      expect(asked).toEqual([])
    },
  )

  it('should refuse a stored account with no address when the window asks its status', async () => {
    // Arrange
    const { checker, asked } = recordingChecker()
    const { newClient } = await boot(new Map([['gitlab', checker]]))
    const window = await newClient()

    // Act
    const result = await window.request('connectors.status', {
      connector: 'gitlab',
      account: { url: '' },
    })

    // Assert
    expect(!result.ok && result.error.data?.code).toBe('DCK-IPC-003')
    expect(asked).toEqual([])
  })
})
