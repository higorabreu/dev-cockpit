import type { ErrorBody } from '../ipc/protocol.ts'
import type { Result } from '../result.ts'
import type { ConnectionFields } from './connections.ts'
import type { ViewItem } from './views.ts'

// An account with its token, read from the keyring for each call so no source keeps it between calls
export interface ConnectorAccount extends ConnectionFields {
  readonly token: string
}

// The name people recognize; an issue tracker account may have no username
export interface ConnectorUser {
  readonly username?: string
  readonly name: string
}

// One connector's service, whatever its kind and wherever its code runs (D112). A call that must not run
// too long is bounded by the source itself, so the callers pass no deadline
export interface ConnectorSource {
  currentUser(account: ConnectorAccount): Promise<Result<ConnectorUser, ErrorBody>>
  // The items of one of the connector's views, all of the view's declared kind
  items(view: string, account: ConnectorAccount): Promise<Result<readonly ViewItem[], ErrorBody>>
}
