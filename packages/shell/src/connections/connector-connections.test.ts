import { BUILT_IN_DECLARATIONS } from '@dck/connectors/declarations'
import { type AccountCheck, type ConnectionFields, silentLogger } from '@dck/core'
import { MemorySecretStore, TRACKER_CONNECTOR, TRACKER_EXTENSION } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import type { ConnectorsGateway } from '../daemon/connectors-gateway.ts'
import { createConnectorConnections } from './connector-connections.ts'

function setup(connectors = BUILT_IN_DECLARATIONS) {
  const secrets = new MemorySecretStore()
  const accounts = new Map<string, ConnectionFields | null>()
  const verified: string[] = []
  const checks: ConnectorsGateway = {
    async verify(connector, fields): Promise<AccountCheck> {
      verified.push(connector)
      return {
        kind: 'connected',
        account: { url: fields.url },
        user: { username: 'ana', name: 'Ana' },
      }
    },
    status: async () => ({ kind: 'none' }),
  }
  const connections = createConnectorConnections({
    secrets,
    profile: 'dev',
    account: (id) => ({
      get: () => accounts.get(id) ?? null,
      set: async (fields) => void accounts.set(id, fields),
    }),
    checks,
    logger: silentLogger,
    connectors,
  })
  return { connections, secrets, accounts, verified }
}

describe('createConnectorConnections', () => {
  it('should build one connection per declared connector when given the built-in list', () => {
    // Act
    const { connections } = setup()

    // Assert
    expect([...connections.keys()]).toEqual(['github', 'gitlab', 'jira'])
  })

  it('should connect a connector added only to the list with its own id, token key and account', async () => {
    // Arrange
    const tracker = { extension: TRACKER_EXTENSION, connector: TRACKER_CONNECTOR }
    const { connections, secrets, accounts, verified } = setup([...BUILT_IN_DECLARATIONS, tracker])

    // Act
    const status = await connections
      .get(TRACKER_CONNECTOR.id)
      ?.connect({ url: 'https://tracker.example.com' }, 'secret')

    // Assert
    expect(status?.kind).toBe('connected')
    expect(verified).toEqual([TRACKER_CONNECTOR.id])
    expect(await secrets.get('dev:tracker.token')).toEqual({ ok: true, value: 'secret' })
    expect(accounts.get(TRACKER_CONNECTOR.id)).toEqual({ url: 'https://tracker.example.com' })
  })
})
