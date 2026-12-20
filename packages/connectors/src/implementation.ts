import type {
  BuiltInConnector,
  Clock,
  CodeReviewSource,
  ErrorCode,
  HttpClient,
  IssueTrackerSource,
  MergeRequestView,
} from '@dck/core'

// What a connector's client needs from the process that creates it
export interface ClientContext {
  readonly http: HttpClient
  readonly clock: Clock
  // The views read one account for the daemon's whole life, so a limit the service reported holds for its
  // next client; an account check may bring a new token, so each of its clients starts clean (D57)
  readonly keepLimits: boolean
}

interface CommonEntry extends BuiltInConnector {
  // The file in the daemon's state directory that keeps the connector's last lists
  readonly cacheFile: string
  // The address as the service keeps it, or undefined when it cannot be used; checked before any request
  parseAddress(input: string): string | undefined
  readonly invalidAddress: ErrorCode
}

// An address and a token, the account of a code review service
export interface CodeReviewEntry extends CommonEntry {
  readonly kind: 'codeReview'
  // Which list of the code review port each declared view shows
  readonly lists: Readonly<Record<string, MergeRequestView>>
  clients(context: ClientContext): (url: string, token: string) => CodeReviewSource
}

export interface IssueTrackerAccount {
  readonly url: string
  readonly email: string
}

// An address, the account's e-mail and a token, the account of an issue tracker
export interface IssueTrackerEntry extends CommonEntry {
  readonly kind: 'issueTracker'
  parseEmail(input: string): string | undefined
  readonly invalidEmail: ErrorCode
  clients(
    context: ClientContext,
  ): (account: IssueTrackerAccount, token: string) => IssueTrackerSource
}

// Everything the app needs of one connector; the daemon, the window and the CLI derive theirs from it
export type ConnectorEntry = CodeReviewEntry | IssueTrackerEntry
