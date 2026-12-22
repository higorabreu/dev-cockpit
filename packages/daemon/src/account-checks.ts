import {
  type AccountCheck,
  type ConnectionFields,
  connectorTokenKey,
  type ErrorBody,
  errorCodeOf,
  type Logger,
  type SecretStore,
} from '@dck/core'
import type { DaemonConnector } from './connector-sources.ts'

// One connector's account checks, which the window asks for; the daemon stores nothing here
export interface AccountChecker {
  // The account as the user typed it, with a token that is not stored yet
  verify(fields: ConnectionFields, token: string): Promise<AccountCheck>
  // The stored account, with the token the window stored in the keyring
  status(account: ConnectionFields): Promise<AccountCheck>
}

export interface AccountChecksOptions {
  // The store the window writes the tokens to
  readonly secrets: SecretStore
  // Same profile as the shell, so both read the same keyring keys
  readonly profile?: string
  readonly logger: Logger
  // Each check may come with a new token, so these sources keep no limit an earlier one reached (D57)
  readonly connectors: readonly DaemonConnector[]
}

// One checker per connector, by id. The e-mail is personal data and the token a secret, so
// the logs carry only the connector, the site address and the code
export function createAccountChecks(
  options: AccountChecksOptions,
): ReadonlyMap<string, AccountChecker> {
  const { secrets, logger } = options

  const checkerOf = (found: DaemonConnector): AccountChecker => {
    const { connector, parse, complete, source } = found
    const { id } = connector
    const tokenKey = connectorTokenKey(id, options.profile, found.extension)

    const failed = (url: string | undefined, body: ErrorBody): AccountCheck => {
      const code = errorCodeOf(body)
      logger.warn(`${id} connection failed`, { url, code })
      return { kind: 'error', url, code }
    }

    async function check(account: ConnectionFields, token: string): Promise<AccountCheck> {
      const user = await source.currentUser({ ...account, token })
      if (!user.ok) return failed(account.url, user.error)
      // Without a username, the display name is what the user recognizes
      const { username = user.value.name, name } = user.value
      return { kind: 'connected', account, user: { username, name } }
    }

    return {
      async verify(fields, token) {
        const parsed = parse(fields)
        if (typeof parsed !== 'string') return check(parsed, token)
        logger.warn(`${id} account refused before checking`, { code: parsed })
        return { kind: 'error', url: undefined, code: parsed }
      },

      async status(account) {
        if (!complete(account)) return { kind: 'none' }
        const token = await secrets.get(tokenKey)
        if (!token.ok) return failed(account.url, token.error)
        if (token.value === undefined) return { kind: 'none' }
        return check(account, token.value)
      },
    }
  }

  return new Map(options.connectors.map((found) => [found.connector.id, checkerOf(found)]))
}
