import {
  type Connector,
  type ConnectorSource,
  currentUserResult,
  type ErrorBody,
  type ErrorCode,
  errorBody,
  type Failure,
  type FailureKind,
  fail,
  HOST_METHODS,
  itemsResult,
  type Logger,
  ok,
  parseAccountEmail,
  parseServerUrl,
  type Result,
  type ViewItem,
  viewItemSchema,
} from '@dck/core'
import type { DaemonConnector } from '../connector-sources.ts'
import type { HostExtension, HostSupervisor } from './supervisor.ts'

// The built-ins' own ceiling for one view
export const VIEW_ITEMS_MAX = 1000

// An installed connector names no service in its errors: they show under the connector's own name
const FAILURE_CODES: Readonly<Record<FailureKind, ErrorCode>> = {
  unauthorized: 'DCK-CON-001',
  forbidden: 'DCK-CON-002',
  notFound: 'DCK-CON-003',
  rateLimited: 'DCK-CON-004',
  unavailable: 'DCK-CON-005',
  invalidResponse: 'DCK-CON-006',
  invalidAddress: 'DCK-CON-007',
}

const failureBody = (failure: Failure): ErrorBody =>
  errorBody(FAILURE_CODES[failure.kind], failure.detail)

export interface HostConnectorOptions {
  readonly extension: HostExtension
  readonly connector: Connector
  readonly supervisor: Pick<HostSupervisor, 'call'>
  readonly logger: Logger
}

// One connector of a code extension as the daemon runs it: its calls go to the host, and nothing the host
// answers reaches the views or the window before it is checked here
export function hostConnector(options: HostConnectorOptions): DaemonConnector {
  const { extension, connector, supervisor, logger } = options
  const asksEmail = connector.connection.email !== undefined

  // The account and its token never go to the log
  const invalid = (reason: string, view?: string) => {
    logger.warn('invalid data from an extension', {
      extension: extension.id,
      connector: connector.id,
      reason,
      ...(view === undefined ? {} : { view }),
    })
    return fail(errorBody('DCK-EXT-012', reason))
  }

  function readItems(view: string, kind: ViewItem['kind'], value: readonly unknown[]) {
    if (value.length > VIEW_ITEMS_MAX) return invalid(`more than ${VIEW_ITEMS_MAX} items`, view)
    const items: ViewItem[] = []
    for (const raw of value) {
      const item = viewItemSchema.safeParse(raw)
      if (!item.success) return invalid('an item does not match its kind', view)
      if (item.data.kind !== kind) return invalid(`an item is not of kind ${kind}`, view)
      items.push(item.data)
    }
    return ok(items)
  }

  const source: ConnectorSource = {
    async currentUser(account) {
      const answer = await supervisor.call(extension, HOST_METHODS.currentUser, {
        connector: connector.id,
        account,
      })
      if (!answer.ok) return answer
      const result = currentUserResult.safeParse(answer.value)
      if (!result.success) return invalid('malformed user')
      return result.data.ok ? ok(result.data.value) : fail(failureBody(result.data.error))
    },

    async items(view, account): Promise<Result<readonly ViewItem[], ErrorBody>> {
      const declared = connector.views.find((found) => found.id === view)
      if (!declared) return fail(errorBody('DCK-IPC-003', `unknown view ${view}`))
      const answer = await supervisor.call(extension, HOST_METHODS.items, {
        connector: connector.id,
        view,
        account,
      })
      if (!answer.ok) return answer
      const result = itemsResult.safeParse(answer.value)
      if (!result.success) return invalid('malformed items', view)
      if (!result.data.ok) return fail(failureBody(result.data.error))
      return readItems(view, declared.kind, result.data.value)
    },
  }

  return {
    connector,
    // Apart from the built-ins' files, and named by the extension too, so a later extension that reuses the
    // connector id never shows the items cached for another
    cacheFile: `extension-${extension.id}-${connector.id}-views-cache.json`,
    parse(fields) {
      const url = parseServerUrl(fields.url)
      if (!url) return 'DCK-CON-007'
      if (!asksEmail) return { url }
      const email = parseAccountEmail(fields.email ?? '')
      return email ? { url, email } : 'DCK-CON-008'
    },
    complete: (account) => !asksEmail || account.email !== undefined,
    source,
    extension: extension.id,
  }
}
