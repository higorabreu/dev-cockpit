import type { ClientContext, ConnectorEntry } from '@dck/connectors'
import {
  type AccountCheck,
  type Clock,
  type ConnectedUser,
  type ConnectionFields,
  connectorTokenKey,
  type ErrorBody,
  type ErrorCode,
  errorCodeOf,
  type HttpClient,
  type Logger,
  ok,
  type Result,
  type SecretStore,
} from '@dck/core'

// One connector's account checks, which the window asks for; the daemon stores nothing here
export interface AccountChecker {
  // The account as the user typed it, with a token that is not stored yet
  verify(fields: ConnectionFields, token: string): Promise<AccountCheck>
  // The stored account, with the token the window stored in the keyring
  status(account: ConnectionFields): Promise<AccountCheck>
}

export interface AccountChecksOptions {
  readonly http: HttpClient
  readonly clock: Clock
  // The store the window writes the tokens to
  readonly secrets: SecretStore
  // Same profile as the shell, so both read the same keyring keys
  readonly profile?: string
  readonly logger: Logger
  // The connector registry (`@dck/connectors`)
  readonly connectors: readonly ConnectorEntry[]
}

// Where the two kinds of account differ: the fields they need and the name the user is known by
interface AccountRules {
  // The account as the service keeps it, or the code of the field that cannot be used
  parse(fields: ConnectionFields): ConnectionFields | ErrorCode
  // A stored account missing a field this kind needs is not connected
  complete(account: ConnectionFields): boolean
  currentUser(account: ConnectionFields, token: string): Promise<Result<ConnectedUser, ErrorBody>>
}

function rulesOf(entry: ConnectorEntry, context: ClientContext): AccountRules {
  if (entry.kind === 'codeReview') {
    const createSource = entry.clients(context)
    return {
      parse(fields) {
        const url = entry.parseAddress(fields.url)
        return url ? { url } : entry.invalidAddress
      },
      complete: () => true,
      async currentUser({ url }, token) {
        const user = await createSource(url, token).currentUser()
        return user.ok ? ok({ username: user.value.username, name: user.value.name }) : user
      },
    }
  }
  const createSource = entry.clients(context)
  return {
    parse(fields) {
      const url = entry.parseAddress(fields.url)
      if (!url) return entry.invalidAddress
      const email = entry.parseEmail(fields.email ?? '')
      return email ? { url, email } : entry.invalidEmail
    },
    complete: (account) => account.email !== undefined,
    // An issue tracker account may have no username; the display name is what the user recognizes. Both
    // callers pass an account with its e-mail: `parse` gives one and `complete` refuses one without
    async currentUser({ url, email = '' }, token) {
      const user = await createSource({ url, email }, token).currentUser()
      return user.ok ? ok({ username: user.value.name, name: user.value.name }) : user
    },
  }
}

// One checker per connector of the registry, by id. The e-mail is personal data and the token a secret, so
// the logs carry only the connector, the site address and the code
export function createAccountChecks(
  options: AccountChecksOptions,
): ReadonlyMap<string, AccountChecker> {
  const { secrets, logger } = options
  // Each check may come with a new token, which must not inherit the limit an earlier one reached
  const context: ClientContext = { http: options.http, clock: options.clock, keepLimits: false }

  const checkerOf = (entry: ConnectorEntry): AccountChecker => {
    const { id } = entry.connector
    const rules = rulesOf(entry, context)
    const tokenKey = connectorTokenKey(id, options.profile)

    const failed = (url: string | undefined, body: ErrorBody): AccountCheck => {
      const code = errorCodeOf(body)
      logger.warn(`${id} connection failed`, { url, code })
      return { kind: 'error', url, code }
    }

    async function check(account: ConnectionFields, token: string): Promise<AccountCheck> {
      const user = await rules.currentUser(account, token)
      return user.ok
        ? { kind: 'connected', account, user: user.value }
        : failed(account.url, user.error)
    }

    return {
      async verify(fields, token) {
        const parsed = rules.parse(fields)
        if (typeof parsed !== 'string') return check(parsed, token)
        logger.warn(`${id} account refused before checking`, { code: parsed })
        return { kind: 'error', url: undefined, code: parsed }
      },

      async status(account) {
        if (!rules.complete(account)) return { kind: 'none' }
        const token = await secrets.get(tokenKey)
        if (!token.ok) return failed(account.url, token.error)
        if (token.value === undefined) return { kind: 'none' }
        return check(account, token.value)
      },
    }
  }

  return new Map(options.connectors.map((entry) => [entry.connector.id, checkerOf(entry)]))
}
