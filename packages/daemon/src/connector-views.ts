import { join } from 'node:path'
import {
  type Clock,
  connectorTokenKey,
  createViewsService,
  type Logger,
  type SecretStore,
  type StateFiles,
  type ViewsService,
} from '@dck/core'
import type { DaemonConnector } from './connector-sources.ts'
import { createFileViewCache } from './file-view-cache.ts'

export interface ConnectorViewsOptions {
  readonly stateDir: string
  // Where each connector keeps its last lists
  readonly files: StateFiles
  readonly clock: Clock
  readonly logger: Logger
  // The store the window writes the tokens to
  readonly secrets: SecretStore
  // Same profile as the shell, so both read the same keyring keys
  readonly profile?: string
  // The daemon refreshes the same accounts for its whole life, so these sources keep a service's limits
  readonly connectors: readonly DaemonConnector[]
}

// One views service per connector, by id, each with its own cache file. The token comes from the keyring
// on every fetch and is never kept in the process
export function createConnectorViews(
  options: ConnectorViewsOptions,
): ReadonlyMap<string, ViewsService> {
  const { stateDir, files, clock, logger, secrets } = options

  const viewsOf = (found: DaemonConnector): ViewsService => {
    const { connector, cacheFile, complete, source } = found
    const tokenKey = connectorTokenKey(connector.id, options.profile, found.extension)
    return createViewsService({
      views: connector.views.map((view) => view.id),
      source: async (account) => {
        if (!complete(account)) return undefined
        const token = await secrets.get(tokenKey)
        if (!token.ok) {
          logger.warn(`could not read the ${connector.id} token`, { code: token.error.data?.code })
          return undefined
        }
        const found = token.value
        if (!found) return undefined
        return { items: (view) => source.items(view, { ...account, token: found }) }
      },
      cache: createFileViewCache(join(stateDir, cacheFile), logger, files),
      clock,
      logger,
    })
  }

  return new Map(options.connectors.map((found) => [found.connector.id, viewsOf(found)]))
}
