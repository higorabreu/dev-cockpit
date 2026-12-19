import type { ClientContext, ConnectorEntry } from '@dck/connectors'
import {
  type Clock,
  type Connection,
  type ConnectionFields,
  connectorTokenKey,
  type HttpClient,
  type Logger,
  type SecretStore,
} from '@dck/core'
import { createCodeReviewConnection } from './code-review-connection.ts'
import { createIssueTrackerConnection } from './issue-tracker-connection.ts'

export interface ConnectionService extends Connection {
  // The address was erased another way (file, restore all): the token is not left orphaned
  forgetToken(): Promise<void>
}

export interface ConnectorConnectionsDeps {
  readonly secrets: SecretStore
  readonly http: HttpClient
  readonly clock: Clock
  // Same profile as the daemon, so both read the same keyring keys
  readonly profile: string | undefined
  // The non-secret fields kept in the settings for one connector; null erases them
  account(id: string): {
    get(): ConnectionFields | null
    set(fields: ConnectionFields | null): Promise<unknown>
  }
  readonly logger: Logger
  // The connector registry (`@dck/connectors`)
  readonly connectors: readonly ConnectorEntry[]
}

// One connection service per connector of the registry, by id
export function createConnectorConnections(
  deps: ConnectorConnectionsDeps,
): ReadonlyMap<string, ConnectionService> {
  const { secrets, logger } = deps
  // Each check may come with a new token, which must not inherit the limit an earlier one reached
  const context: ClientContext = { http: deps.http, clock: deps.clock, keepLimits: false }
  // A code review account keeps only its address in the settings
  const address = (id: string) => {
    const account = deps.account(id)
    return {
      get: () => account.get()?.url ?? null,
      set: (url: string | null) => account.set(url === null ? null : { url }),
    }
  }
  const connectionOf = (entry: ConnectorEntry): ConnectionService => {
    const { id } = entry.connector
    const common = {
      service: id,
      secrets,
      tokenKey: connectorTokenKey(id, deps.profile),
      parseAddress: entry.parseAddress,
      invalidAddress: entry.invalidAddress,
      logger,
    }
    return entry.kind === 'codeReview'
      ? createCodeReviewConnection({
          ...common,
          createSource: entry.clients(context),
          address: address(id),
        })
      : createIssueTrackerConnection({
          ...common,
          parseEmail: entry.parseEmail,
          invalidEmail: entry.invalidEmail,
          createSource: entry.clients(context),
          account: deps.account(id),
        })
  }
  return new Map(deps.connectors.map((entry) => [entry.connector.id, connectionOf(entry)]))
}
