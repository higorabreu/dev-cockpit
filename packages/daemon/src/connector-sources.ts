import type {
  ClientContext,
  CodeReviewEntry,
  ConnectorEntry,
  IssueTrackerEntry,
} from '@dck/connectors'
import {
  type ConnectionFields,
  type Connector,
  type ConnectorSource,
  type ErrorCode,
  errorBody,
  fail,
  ok,
} from '@dck/core'

// One connector as the daemon runs it, whatever its kind and wherever its code runs
export interface DaemonConnector {
  readonly connector: Connector
  // The file in the daemon's state directory that keeps the connector's last lists
  readonly cacheFile: string
  // The account as the service keeps it, or the code of the field that cannot be used; checked before any
  // request
  parse(fields: ConnectionFields): ConnectionFields | ErrorCode
  // A stored account missing a field this connector needs is not connected
  complete(account: ConnectionFields): boolean
  readonly source: ConnectorSource
  // The installed extension that declares the connector, whose id is part of its keyring key
  readonly extension?: string
}

const unknownView = (view: string) => fail(errorBody('DCK-IPC-003', `unknown view ${view}`))

// Each declared view shows one list of the code review port, as merge request items
function codeReviewSource(entry: CodeReviewEntry, context: ClientContext): ConnectorSource {
  const createClient = entry.clients(context)
  return {
    async currentUser({ url, token }) {
      const user = await createClient(url, token).currentUser()
      return user.ok ? ok({ username: user.value.username, name: user.value.name }) : user
    },
    async items(view, { url, token }) {
      const list = Object.hasOwn(entry.lists, view) ? entry.lists[view] : undefined
      if (list === undefined) return unknownView(view)
      const result = await createClient(url, token).mergeRequests(list)
      return result.ok
        ? ok(result.value.map((item) => ({ kind: 'mergeRequest' as const, ...item })))
        : result
    },
  }
}

// Every declared view shows the issues assigned to the account. Both callers pass an account with its
// e-mail: `parse` gives one and `complete` refuses one without
function issueTrackerSource(entry: IssueTrackerEntry, context: ClientContext): ConnectorSource {
  const createClient = entry.clients(context)
  const views = entry.connector.views.map((view) => view.id)
  return {
    async currentUser({ url, email = '', token }) {
      const user = await createClient({ url, email }, token).currentUser()
      return user.ok ? ok({ name: user.value.name }) : user
    },
    async items(view, { url, email = '', token }) {
      if (!views.includes(view)) return unknownView(view)
      const result = await createClient({ url, email }, token).assignedIssues()
      return result.ok
        ? ok(result.value.map((item) => ({ kind: 'issue' as const, ...item })))
        : result
    },
  }
}

function builtInConnector(entry: ConnectorEntry, context: ClientContext): DaemonConnector {
  const { connector, cacheFile } = entry
  if (entry.kind === 'codeReview') {
    return {
      connector,
      cacheFile,
      parse(fields) {
        const url = entry.parseAddress(fields.url)
        return url ? { url } : entry.invalidAddress
      },
      complete: () => true,
      source: codeReviewSource(entry, context),
    }
  }
  return {
    connector,
    cacheFile,
    parse(fields) {
      const url = entry.parseAddress(fields.url)
      if (!url) return entry.invalidAddress
      const email = entry.parseEmail(fields.email ?? '')
      return email ? { url, email } : entry.invalidEmail
    },
    complete: (account) => account.email !== undefined,
    source: issueTrackerSource(entry, context),
  }
}

// The registry's connectors behind the one port; their codes, cache files and keyring keys are unchanged
export function builtInConnectors(
  entries: readonly ConnectorEntry[],
  context: ClientContext,
): readonly DaemonConnector[] {
  return entries.map((entry) => builtInConnector(entry, context))
}
