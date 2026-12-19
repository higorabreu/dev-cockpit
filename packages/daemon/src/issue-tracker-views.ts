import { join } from 'node:path'
import type { IssueTrackerAccount } from '@dck/connectors'
import {
  type Connector,
  connectorTokenKey,
  createViewsService,
  errorBody,
  fail,
  type IssueTrackerSource,
  type Logger,
  ok,
  type SecretStore,
  type StateFiles,
  type ViewSource,
  type ViewsService,
} from '@dck/core'
import { createFileViewCache } from './file-view-cache.ts'

// Each assigned issue becomes a view item of its kind, in every view the connector declares
export function issueViews(client: IssueTrackerSource, views: readonly string[]): ViewSource {
  return {
    async items(view) {
      if (!views.includes(view)) return fail(errorBody('DCK-IPC-003', `unknown view ${view}`))
      const result = await client.assignedIssues()
      return result.ok
        ? ok(result.value.map((item) => ({ kind: 'issue' as const, ...item })))
        : result
    },
  }
}

export interface IssueTrackerViewsOptions {
  readonly stateDir: string
  readonly files: StateFiles
  readonly logger: Logger
  readonly secrets: SecretStore
  // Same profile as the shell, so both read the same keyring key
  readonly profile?: string
  readonly connector: Connector
  // The file in the state directory that keeps the last lists of this connector
  readonly cacheFile: string
  createSource(account: IssueTrackerAccount, token: string): IssueTrackerSource
}

// The token comes from the keyring on every fetch and is never kept in the process
export function createIssueTrackerViews(options: IssueTrackerViewsOptions): ViewsService {
  const { stateDir, logger, secrets, connector } = options
  const tokenKey = connectorTokenKey(connector.id, options.profile)
  const views = connector.views.map((view) => view.id)
  return createViewsService({
    views,
    source: async ({ url, email }) => {
      if (email === undefined) return undefined
      const token = await secrets.get(tokenKey)
      if (!token.ok) {
        logger.warn(`could not read the ${connector.id} token`, { code: token.error.data?.code })
        return undefined
      }
      return token.value
        ? issueViews(options.createSource({ url, email }, token.value), views)
        : undefined
    },
    cache: createFileViewCache(join(stateDir, options.cacheFile), logger, options.files),
    clock: { now: Date.now },
    logger,
  })
}
