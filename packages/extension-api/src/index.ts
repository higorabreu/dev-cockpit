// The contract between Dev Cockpit and an extension's code, version 1 (D112). Types only: the cockpit hands
// the `Dck` object to `activate`, so an extension imports nothing from it at run time. The comments are
// docblocks because an author reads them in the editor, not here

/** The outcome of an operation that can fail in an expected way; nothing is thrown. */
export type Result<T, F> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: F }

/** Why a call to a service failed. The cockpit shows the user its own text for each kind. */
export type FailureKind =
  /** The service rejected the token. */
  | 'unauthorized'
  /** The token is valid but may not read this. */
  | 'forbidden'
  /** Nothing answers at the address, or the resource does not exist. */
  | 'notFound'
  /** The service asked to slow down. */
  | 'rateLimited'
  /** No response: network, DNS, timeout or a server error. */
  | 'unavailable'
  /** The service answered with something the extension cannot read. */
  | 'invalidResponse'
  /** The address the user typed cannot be used, checked before any request. */
  | 'invalidAddress'

export interface Failure {
  readonly kind: FailureKind
  /** Context for the log, such as `HTTP 401`. Never a token or other secret. */
  readonly detail?: string
}

export type LogFields = Readonly<Record<string, string | number | boolean>>

/** Lines in the cockpit's log, tagged with the extension's id. Never log a token or other secret. */
export interface Log {
  info(message: string, fields?: LogFields): void
  warn(message: string, fields?: LogFields): void
  error(message: string, fields?: LogFields): void
}

export interface HttpRequest {
  readonly url: string
  readonly headers?: Readonly<Record<string, string>>
  readonly timeoutMs?: number
  /** Pass the call's signal so a cancelled call stops its requests. */
  readonly signal?: AbortSignal
}

export interface HttpResponse {
  readonly status: number
  /** Lowercase names. */
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
}

/** Reaches only the hosts the manifest declares under `permissions.network`. */
export interface Http {
  /** Fails only when there is no response (`unavailable`); an error status is a response. */
  get(request: HttpRequest): Promise<Result<HttpResponse, Failure>>
}

/** An account the user connected, with its token. The token is read for each call; do not keep it. */
export interface Account {
  /** The address as the connector's address rule normalized it. */
  readonly url: string
  /** Present when the connector asks for one. */
  readonly email?: string
  readonly token: string
}

export interface User {
  /** Absent when the service has none; the cockpit then shows the name. */
  readonly username?: string
  /** The name people recognize. */
  readonly name: string
}

/** The CI state of a merge request. `none`: it has none. `unknown`: it could not be read. */
export type PipelineState =
  'success' | 'failed' | 'running' | 'pending' | 'canceled' | 'none' | 'unknown'

/** What separates the project from the number in a reference: `acme/backend!12`, `acme/backend#12`. */
export type ReferenceMark = '!' | '#'

export interface MergeRequestSummary {
  readonly id: string
  readonly number: number
  readonly title: string
  readonly url: string
  readonly project: string
  readonly author: string
  readonly sourceBranch: string
  readonly targetBranch: string
  readonly draft: boolean
  /** An ISO 8601 date. */
  readonly updatedAt: string
  readonly hasConflicts: boolean
  readonly openDiscussions: boolean
  readonly pipeline: PipelineState
  /** `!` when absent. */
  readonly referenceMark?: ReferenceMark
}

export type IssueStatusCategory = 'todo' | 'progress'

export interface IssueSummary {
  readonly id: string
  /** What people say and type, such as `ACME-123`. */
  readonly key: string
  readonly summary: string
  readonly url: string
  readonly project: string
  readonly type: string
  readonly status: string
  readonly statusCategory: IssueStatusCategory
  /** An ISO 8601 date. */
  readonly updatedAt: string
}

/** One row of a view; every item of a view is of the kind the view declares. */
export type ViewItem =
  | ({ readonly kind: 'mergeRequest' } & MergeRequestSummary)
  | ({ readonly kind: 'issue' } & IssueSummary)

/** A connector's code. `signal` aborts when the cockpit cancels the call or its deadline passes. */
export interface ConnectorImplementation {
  currentUser(account: Account, signal: AbortSignal): Promise<Result<User, Failure>>
  /** At most 1000 items of the view's declared kind. */
  items(
    view: string,
    account: Account,
    signal: AbortSignal,
  ): Promise<Result<readonly ViewItem[], Failure>>
}

export interface Connectors {
  /** Only the ids the manifest declares under `contributes.connectors`, once each. */
  register(id: string, connector: ConnectorImplementation): void
}

/** What an extension is given when it activates. */
export interface Dck {
  /** `version` is the manifest's `apiVersion`; `minor` grows with each addition. */
  readonly api: { readonly version: 1; readonly minor: number }
  readonly extension: { readonly id: string; readonly version: string }
  readonly log: Log
  readonly http: Http
  readonly connectors: Connectors
}

/** The module the manifest's main field points to. `deactivate` has 2 seconds. */
export interface ExtensionModule {
  activate(dck: Dck): void | Promise<void>
  deactivate?(): void | Promise<void>
}
