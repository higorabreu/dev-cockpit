import type { IssueTrackerAccount } from '@dck/connectors'
import {
  type ConnectionFields,
  type ConnectionStatus,
  type ErrorBody,
  type ErrorCode,
  errorCodeOf,
  type IssueTrackerSource,
  type Logger,
  type SecretStore,
} from '@dck/core'
import type { ConnectionService } from './connector-connections.ts'

// An address, the account's e-mail and a token, the account of an issue tracker such as Jira
export interface IssueTrackerConnectionDeps {
  // The connector id, which names the service in the logs
  readonly service: string
  readonly secrets: SecretStore
  // Token key in the keyring; comes from the profile, so dev mode does not touch the installed app's token
  readonly tokenKey: string
  // The address as the service keeps it, or undefined when it cannot be used; checked before any request
  readonly parseAddress: (input: string) => string | undefined
  readonly invalidAddress: ErrorCode
  readonly parseEmail: (input: string) => string | undefined
  readonly invalidEmail: ErrorCode
  readonly createSource: (account: IssueTrackerAccount, token: string) => IssueTrackerSource
  // The address and the e-mail kept in the settings; the token never goes there
  readonly account: {
    get(): ConnectionFields | null
    set(fields: ConnectionFields | null): Promise<unknown>
  }
  readonly logger: Logger
}

// The e-mail is personal data, so the logs carry only the site address and the code
export function createIssueTrackerConnection(deps: IssueTrackerConnectionDeps): ConnectionService {
  const { service, secrets, account, logger } = deps

  const failed = (url: string | undefined, body: ErrorBody): ConnectionStatus => {
    const code = errorCodeOf(body)
    logger.warn(`${service} connection failed`, { url, code })
    return { kind: 'error', url, code }
  }

  const refused = (code: ErrorCode): ConnectionStatus => {
    logger.warn(`${service} account refused before checking`, { code })
    return { kind: 'error', url: undefined, code }
  }

  // An issue tracker account may have no username; the display name is what the user recognizes
  async function check(stored: IssueTrackerAccount, token: string): Promise<ConnectionStatus> {
    const user = await deps.createSource(stored, token).currentUser()
    if (!user.ok) return failed(stored.url, user.error)
    return {
      kind: 'connected',
      url: stored.url,
      user: { username: user.value.name, name: user.value.name },
    }
  }

  const forgetToken = async () => {
    const removed = await secrets.delete(deps.tokenKey)
    if (!removed.ok)
      logger.warn(`could not remove the ${service} token`, { code: errorCodeOf(removed.error) })
  }

  return {
    async status() {
      const stored = account.get()
      if (!stored?.url || !stored.email) return { kind: 'none' }
      const token = await secrets.get(deps.tokenKey)
      if (!token.ok) return failed(stored.url, token.error)
      if (token.value === undefined) return { kind: 'none' }
      return check({ url: stored.url, email: stored.email }, token.value)
    },

    async connect(fields, token) {
      const url = deps.parseAddress(fields.url)
      if (!url) return refused(deps.invalidAddress)
      const email = deps.parseEmail(fields.email ?? '')
      if (!email) return refused(deps.invalidEmail)
      const status = await check({ url, email }, token)
      if (status.kind !== 'connected') return status
      const stored = await secrets.set(deps.tokenKey, token)
      if (!stored.ok) return failed(url, stored.error)
      await account.set({ url, email })
      logger.info(`${service} connected`, { url })
      return status
    },

    async disconnect() {
      await forgetToken()
      await account.set(null)
      logger.info(`${service} disconnected`)
      return { kind: 'none' }
    },

    forgetToken,
  }
}
