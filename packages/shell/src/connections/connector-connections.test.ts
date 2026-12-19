import { BUILT_IN_CONNECTORS } from '@dck/connectors'
import { trackerEntry } from '@dck/connectors/testing'
import {
  type ConnectionFields,
  errorBody,
  fail,
  type HttpClient,
  type HttpRequest,
  ok,
  silentLogger,
} from '@dck/core'
import { FakeClock, MemorySecretStore, TRACKER_CONNECTOR } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import { createConnectorConnections } from './connector-connections.ts'

function setup(options: { connectors?: typeof BUILT_IN_CONNECTORS; http?: HttpClient } = {}) {
  const secrets = new MemorySecretStore()
  const accounts = new Map<string, ConnectionFields | null>()
  const connections = createConnectorConnections({
    secrets,
    http: options.http ?? { get: async () => fail(errorBody('DCK-NET-001', 'offline')) },
    clock: new FakeClock(1_000),
    profile: 'dev',
    account: (id) => ({
      get: () => accounts.get(id) ?? null,
      set: async (fields) => void accounts.set(id, fields),
    }),
    logger: silentLogger,
    connectors: options.connectors ?? BUILT_IN_CONNECTORS,
  })
  return { connections, secrets, accounts }
}

describe('createConnectorConnections', () => {
  it('should build one connection per connector of the registry when given the built-in list', () => {
    const { connections } = setup()

    expect([...connections.keys()]).toEqual(['github', 'gitlab', 'jira'])
  })

  it('should connect a connector added only to the registry with its own rules, token key and account', async () => {
    // Arrange
    const created: { url: string; token: string }[] = []
    const tracker = trackerEntry(
      {
        currentUser: async () => ok({ id: '1', username: 'ana', name: 'Ana' }),
        mergeRequests: async () => ok([]),
      },
      created,
    )
    const { connections, secrets, accounts } = setup({
      connectors: [...BUILT_IN_CONNECTORS, tracker],
    })
    const connection = connections.get(TRACKER_CONNECTOR.id)

    // Act
    const refused = await connection?.connect({ url: 'http://tracker.example.com' }, 'secret')
    const connected = await connection?.connect({ url: 'https://tracker.example.com/' }, 'secret')

    // Assert
    expect(refused).toEqual({ kind: 'error', url: undefined, code: tracker.invalidAddress })
    expect(connected?.kind).toBe('connected')
    expect(created).toEqual([{ url: 'https://tracker.example.com', token: 'secret' }])
    expect(await secrets.get('dev:tracker.token')).toEqual({ ok: true, value: 'secret' })
    expect(accounts.get(TRACKER_CONNECTOR.id)).toEqual({ url: 'https://tracker.example.com' })
  })

  it('should ask GitHub again on the next check when the last one hit a rate limit', async () => {
    // Arrange
    const asked: string[] = []
    const http: HttpClient = {
      async get(request: HttpRequest) {
        asked.push(request.url)
        return ok({ status: 429, headers: { 'retry-after': '60' }, body: '' })
      },
    }
    const github = setup({ http }).connections.get('github')

    // Act
    const first = await github?.connect({ url: '' }, 'token-a')
    const second = await github?.connect({ url: '' }, 'token-b')

    // Assert
    expect(first).toMatchObject({ kind: 'error', code: 'DCK-GHB-004' })
    expect(second).toMatchObject({ kind: 'error', code: 'DCK-GHB-004' })
    expect(asked).toHaveLength(2)
  })
})
