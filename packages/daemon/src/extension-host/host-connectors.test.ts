import {
  type Connector,
  type ErrorBody,
  errorBody,
  type FailureKind,
  fail,
  type Logger,
  ok,
  type Result,
  silentLogger,
} from '@dck/core'
import { describe, expect, it } from 'vitest'
import { hostConnector, VIEW_ITEMS_MAX } from './host-connectors.ts'
import type { HostExtension, HostSupervisor } from './supervisor.ts'

const EXTENSION: HostExtension = {
  id: 'acme.tracker',
  version: '1.0.0',
  location: '/home/ana/.local/share/dck/extensions/acme.tracker',
  main: 'index.mjs',
  connectors: ['acme-tracker'],
  permissions: { network: ['connection'] },
}

const CONNECTOR: Connector = {
  id: 'acme-tracker',
  name: 'Acme Tracker',
  connection: {
    address: { placeholder: 'https://tracker.example.com' },
    email: { placeholder: 'ana@example.com' },
    token: { label: 'connections.jira.token', hint: 'connections.jira.token.hint' },
  },
  views: [
    {
      id: 'acme-tasks',
      kind: 'issue',
      title: 'views.tasks',
      description: 'views.tasks.description',
      empty: 'views.empty.tasks',
    },
  ],
}

const TOKEN = 'acme-token-123'
const ACCOUNT = { url: 'https://tracker.example.com', email: 'ana@example.com', token: TOKEN }

const ISSUE = {
  kind: 'issue',
  id: '91',
  key: 'ACME-12',
  summary: 'Add the login page',
  url: 'https://tracker.example.com/i/ACME-12',
  project: 'ACME',
  type: 'Task',
  status: 'Doing',
  statusCategory: 'progress',
  updatedAt: '2026-12-18T10:00:00.000Z',
}

const codeOf = (result: Result<unknown, ErrorBody>) =>
  result.ok ? undefined : result.error.data?.code

function setup(answer: Result<unknown, ErrorBody>, connector: Connector = CONNECTOR) {
  const calls: { method: string; params: unknown }[] = []
  const supervisor: Pick<HostSupervisor, 'call'> = {
    call: async (_extension, method, params) => {
      calls.push({ method, params })
      return answer
    },
  }
  const logs: { message: string; context?: Record<string, unknown> }[] = []
  const logger: Logger = {
    ...silentLogger,
    warn: (message, context) => void logs.push({ message, context }),
  }
  const daemonConnector = hostConnector({ extension: EXTENSION, connector, supervisor, logger })
  return { daemonConnector, calls, logs }
}

describe('host connector', () => {
  it('should return the items when the extension answers valid items of the view kind', async () => {
    // Arrange
    const { daemonConnector, calls } = setup(ok({ ok: true, value: [ISSUE] }))

    // Act
    const result = await daemonConnector.source.items('acme-tasks', ACCOUNT)

    // Assert
    expect(result).toEqual({ ok: true, value: [ISSUE] })
    expect(calls).toEqual([
      {
        method: 'connector.items',
        params: { connector: 'acme-tracker', view: 'acme-tasks', account: ACCOUNT },
      },
    ])
  })

  it('should return the user when the extension answers one', async () => {
    // Arrange
    const { daemonConnector } = setup(ok({ ok: true, value: { username: 'ana', name: 'Ana' } }))

    // Act
    const result = await daemonConnector.source.currentUser(ACCOUNT)

    // Assert
    expect(result).toEqual({ ok: true, value: { username: 'ana', name: 'Ana' } })
  })

  it.each<[FailureKind, string]>([
    ['unauthorized', 'DCK-CON-001'],
    ['forbidden', 'DCK-CON-002'],
    ['notFound', 'DCK-CON-003'],
    ['rateLimited', 'DCK-CON-004'],
    ['unavailable', 'DCK-CON-005'],
    ['invalidResponse', 'DCK-CON-006'],
    ['invalidAddress', 'DCK-CON-007'],
  ])('should fail with the connection code when the extension reports %s', async (kind, code) => {
    // Arrange
    const { daemonConnector } = setup(ok({ ok: false, error: { kind, detail: 'status 401' } }))

    // Act
    const result = await daemonConnector.source.items('acme-tasks', ACCOUNT)

    // Assert
    expect(codeOf(result)).toBe(code)
  })

  it('should pass the supervisor failure through when the host cannot answer', async () => {
    // Arrange
    const { daemonConnector } = setup(fail(errorBody('DCK-EXT-011', 'acme-tracker')))

    // Act
    const result = await daemonConnector.source.currentUser(ACCOUNT)

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-011')
  })

  it.each([
    ['more items than a view holds', Array.from({ length: VIEW_ITEMS_MAX + 1 }, () => ISSUE)],
    ['an item of another kind', [{ ...ISSUE, kind: 'mergeRequest' }]],
    ['an item that does not match its kind', [{ ...ISSUE, key: undefined }]],
  ])(
    'should fail with DCK-EXT-012 without logging the account when the extension answers %s',
    async (_case, value) => {
      // Arrange
      const { daemonConnector, logs } = setup(ok({ ok: true, value }))

      // Act
      const result = await daemonConnector.source.items('acme-tasks', ACCOUNT)

      // Assert
      expect(codeOf(result)).toBe('DCK-EXT-012')
      expect(logs).toHaveLength(1)
      expect(logs[0]?.message).toBe('invalid data from an extension')
      expect(logs[0]?.context).toMatchObject({
        extension: 'acme.tracker',
        connector: 'acme-tracker',
        view: 'acme-tasks',
      })
      expect(JSON.stringify(logs)).not.toContain(TOKEN)
      expect(JSON.stringify(logs)).not.toContain(ACCOUNT.email)
    },
  )

  it('should fail with DCK-EXT-012 when the extension answers a malformed user', async () => {
    // Arrange
    const { daemonConnector } = setup(ok({ ok: true, value: { username: 'ana' } }))

    // Act
    const result = await daemonConnector.source.currentUser(ACCOUNT)

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-012')
  })

  it('should fail with DCK-IPC-003 without calling the host when the view is not declared', async () => {
    // Arrange
    const { daemonConnector, calls } = setup(ok({ ok: true, value: [] }))

    // Act
    const result = await daemonConnector.source.items('acme-other', ACCOUNT)

    // Assert
    expect(codeOf(result)).toBe('DCK-IPC-003')
    expect(calls).toHaveLength(0)
  })

  it('should keep the views apart from the built-in caches and from other extensions', () => {
    // Arrange
    const { daemonConnector } = setup(ok(null))

    // Act
    const file = daemonConnector.cacheFile

    // Assert
    expect(file).toBe('extension-acme.tracker-acme-tracker-views-cache.json')
  })

  it('should fail with DCK-CON-007 when the address is not a service address', () => {
    // Arrange
    const { daemonConnector } = setup(ok(null))

    // Act
    const parsed = daemonConnector.parse({ url: 'not an address', email: 'ana@example.com' })

    // Assert
    expect(parsed).toBe('DCK-CON-007')
  })

  it('should fail with DCK-CON-008 when the connector asks an e-mail and the e-mail is invalid', () => {
    // Arrange
    const { daemonConnector } = setup(ok(null))

    // Act
    const parsed = daemonConnector.parse({ url: 'https://tracker.example.com', email: 'ana' })

    // Assert
    expect(parsed).toBe('DCK-CON-008')
  })

  it('should take no e-mail when the connector does not ask one', () => {
    // Arrange
    const { email: _email, ...connection } = CONNECTOR.connection
    const { daemonConnector } = setup(ok(null), { ...CONNECTOR, connection })

    // Act
    const parsed = daemonConnector.parse({ url: 'https://tracker.example.com', email: 'ana' })

    // Assert
    expect(parsed).toEqual({ url: 'https://tracker.example.com' })
    expect(daemonConnector.complete({ url: 'https://tracker.example.com' })).toBe(true)
  })

  it('should treat an account without e-mail as incomplete when the connector asks one', () => {
    // Arrange
    const { daemonConnector } = setup(ok(null))

    // Act
    const complete = daemonConnector.complete({ url: 'https://tracker.example.com' })

    // Assert
    expect(complete).toBe(false)
  })
})
