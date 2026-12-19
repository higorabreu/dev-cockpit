import { createFetchHttpClient } from '@dck/adapter-node-fetch'
import type { ClientContext, ConnectorEntry } from '@dck/connectors'
import type { Logger, SecretStore, StateFiles, ViewsService } from '@dck/core'
import { createCodeReviewViews } from './code-review-views.ts'
import { createIssueTrackerViews } from './issue-tracker-views.ts'

export interface ConnectorViewsOptions {
  readonly stateDir: string
  // Where each connector keeps its last lists
  readonly files: StateFiles
  readonly logger: Logger
  // The store the window writes the tokens to
  readonly secrets: SecretStore
  // Same profile as the shell, so both read the same keyring keys
  readonly profile?: string
  // The connector registry (`@dck/connectors`)
  readonly connectors: readonly ConnectorEntry[]
}

// One views service per connector of the registry, by id, each with its own cache file
export function createConnectorViews(
  options: ConnectorViewsOptions,
): ReadonlyMap<string, ViewsService> {
  // The daemon refreshes the same accounts for its whole life, so a service's limits are kept
  const context: ClientContext = {
    http: createFetchHttpClient(),
    clock: { now: Date.now },
    keepLimits: true,
  }
  const { stateDir, files, logger, secrets, profile } = options
  const common = { stateDir, files, logger, secrets, profile }
  const viewsOf = (entry: ConnectorEntry): ViewsService =>
    entry.kind === 'codeReview'
      ? createCodeReviewViews({
          ...common,
          connector: entry.connector,
          lists: entry.lists,
          cacheFile: entry.cacheFile,
          createSource: entry.clients(context),
        })
      : createIssueTrackerViews({
          ...common,
          connector: entry.connector,
          cacheFile: entry.cacheFile,
          createSource: entry.clients(context),
        })
  return new Map(options.connectors.map((entry) => [entry.connector.id, viewsOf(entry)]))
}
