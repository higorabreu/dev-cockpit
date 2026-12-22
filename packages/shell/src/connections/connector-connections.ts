import {
  type Connection,
  type ConnectionFields,
  connectorTokenKey,
  type Logger,
  type SecretStore,
} from '@dck/core'
import type { ConnectorsGateway } from '../daemon/connectors-gateway.ts'
import { createAccountConnection } from './account-connection.ts'

export interface ConnectionService extends Connection {
  // The address was erased another way (file, restore all): the token is not left orphaned
  forgetToken(): Promise<void>
}

export interface ConnectorConnectionsDeps {
  readonly secrets: SecretStore
  // Same profile as the daemon, so both read the same keyring keys
  readonly profile: string | undefined
  // The non-secret fields kept in the settings for one connector; null erases them
  account(id: string): {
    get(): ConnectionFields | null
    set(fields: ConnectionFields | null): Promise<unknown>
  }
  // The daemon checks every account, with the connector's code that only it runs
  readonly checks: ConnectorsGateway
  readonly logger: Logger
  // The connectors by id; an installed one names its extension, whose id is part of its keyring key
  readonly connectors: readonly ConnectorEntry[]
}

export interface ConnectorEntry {
  readonly id: string
  readonly installedBy?: string
}

// One connection service per connector given, by id
export function createConnectorConnections(
  deps: ConnectorConnectionsDeps,
): ReadonlyMap<string, ConnectionService> {
  const connectionOf = ({ id, installedBy }: ConnectorEntry): ConnectionService =>
    createAccountConnection({
      connector: id,
      secrets: deps.secrets,
      tokenKey: connectorTokenKey(id, deps.profile, installedBy),
      checks: deps.checks,
      account: deps.account(id),
      logger: deps.logger,
    })
  return new Map(deps.connectors.map((entry) => [entry.id, connectionOf(entry)]))
}
