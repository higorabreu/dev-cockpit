import {
  type AccountCheck,
  type ConnectionFields,
  type ConnectionStatus,
  errorCodeOf,
  type Logger,
  type SecretStore,
} from '@dck/core'
import type { ConnectorsGateway } from '../daemon/connectors-gateway.ts'
import type { ConnectionService } from './connector-connections.ts'

export interface AccountConnectionDeps {
  // The connector id, which names the service in the logs
  readonly connector: string
  readonly secrets: SecretStore
  // Token key in the keyring; comes from the profile, so dev mode does not touch the installed app's token
  readonly tokenKey: string
  // The daemon, which checks the account with the connector's own rules and client
  readonly checks: ConnectorsGateway
  // The non-secret fields kept in the settings; the token never goes there
  readonly account: {
    get(): ConnectionFields | null
    set(fields: ConnectionFields | null): Promise<unknown>
  }
  readonly logger: Logger
}

const statusOf = (check: AccountCheck): ConnectionStatus =>
  check.kind === 'connected'
    ? { kind: 'connected', url: check.account.url, user: check.user }
    : check

// The window keeps the token and the account; the daemon checks them (D112). The e-mail and the user's name
// are personal data, so the logs carry only the site address and the code
export function createAccountConnection(deps: AccountConnectionDeps): ConnectionService {
  const { connector, secrets, checks, account, logger } = deps

  const forgetToken = async () => {
    const removed = await secrets.delete(deps.tokenKey)
    if (!removed.ok)
      logger.warn(`could not remove the ${connector} token`, { code: errorCodeOf(removed.error) })
  }

  return {
    async status() {
      const stored = account.get()
      if (!stored?.url) return { kind: 'none' }
      return statusOf(await checks.status(connector, stored))
    },

    // The token is stored only once the service accepted it, and the account as the service keeps it
    async connect(fields, token) {
      const check = await checks.verify(connector, fields, token)
      if (check.kind !== 'connected') return statusOf(check)
      const stored = await secrets.set(deps.tokenKey, token)
      if (!stored.ok) {
        const code = errorCodeOf(stored.error)
        logger.warn(`could not store the ${connector} token`, { code })
        return { kind: 'error', url: check.account.url, code }
      }
      await account.set(check.account)
      logger.info(`${connector} connected`, { url: check.account.url })
      return statusOf(check)
    },

    async disconnect() {
      await forgetToken()
      await account.set(null)
      logger.info(`${connector} disconnected`)
      return { kind: 'none' }
    },

    forgetToken,
  }
}
