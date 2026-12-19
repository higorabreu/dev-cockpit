import {
  type AccountCheck,
  type ConnectionFields,
  type ErrorBody,
  errorCodeOf,
  type Logger,
  parseAccountCheck,
  type Result,
} from '@dck/core'

export interface ConnectorsGatewayDeps {
  request(method: string, params?: unknown): Promise<Result<unknown, ErrorBody>>
  readonly logger: Logger
}

// The daemon checks the accounts, so no connector code runs in the window (D112)
export interface ConnectorsGateway {
  // The account as the user typed it, with a token that is not stored yet
  verify(connector: string, fields: ConnectionFields, token: string): Promise<AccountCheck>
  // The stored account, which the daemon checks with the token in the keyring
  status(connector: string, account: ConnectionFields): Promise<AccountCheck>
}

// A daemon that cannot be reached or answers what this build does not read becomes an error check
export function createConnectorsGateway(deps: ConnectorsGatewayDeps): ConnectorsGateway {
  const { logger } = deps

  async function ask(
    method: string,
    params: unknown,
    url: string | undefined,
  ): Promise<AccountCheck> {
    const result = await deps.request(method, params)
    if (!result.ok) {
      const code = errorCodeOf(result.error)
      logger.warn('account check failed', { method, code })
      return { kind: 'error', url, code }
    }
    const check = parseAccountCheck(result.value)
    if (check) return check
    logger.warn('daemon sent an unexpected account check', { method })
    return { kind: 'error', url, code: 'DCK-IPC-002' }
  }

  return {
    verify: (connector, fields, token) =>
      ask('connectors.verify', { connector, fields, token }, undefined),
    status: (connector, account) => ask('connectors.status', { connector, account }, account.url),
  }
}
