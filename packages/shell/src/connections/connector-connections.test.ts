import { BUILT_IN_DECLARATIONS } from '@dck/connectors/declarations'
import { type AccountCheck, type ConnectionFields, silentLogger } from '@dck/core'
import { MemorySecretStore, TRACKER_CONNECTOR } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import type { ConnectorsGateway } from '../daemon/connectors-gateway.ts'
import { type ConnectorEntry, createConnectorConnections } from './connector-connections.ts'

const BUILT_IN: readonly ConnectorEntry[] = BUILT_IN_DECLARATIONS.map(({ connector }) => connector)

function setup(connectors = BUILT_IN) {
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
    const { connections, secrets, accounts, verified } = setup([...BUILT_IN, TRACKER_CONNECTOR])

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

  it('should keep the token of an installed connector under its extension id when it connects', async () => {
    // Arrange
    const installed = { id: 'acme-tracker', installedBy: 'acme.tracker' }
    const { connections, secrets } = setup([...BUILT_IN, installed])

    // Act
    await connections.get('acme-tracker')?.connect({ url: 'https://tracker.example.com' }, 'secret')

    // Assert
    expect(await secrets.get('dev:ext.acme.tracker.acme-tracker.token')).toEqual({
      ok: true,
      value: 'secret',
    })
  })
})
