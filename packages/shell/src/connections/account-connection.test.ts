import {
  type AccountCheck,
  type ConnectionFields,
  type ErrorBody,
  errorBody,
  fail,
  type Logger,
  ok,
  type Result,
  type SecretStore,
  silentLogger,
} from '@dck/core'
import { MemorySecretStore } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import type { ConnectorsGateway } from '../daemon/connectors-gateway.ts'
import { createAccountConnection } from './account-connection.ts'

const site = 'https://acme.atlassian.net'
const user = { username: 'Ana Souza', name: 'Ana Souza' }
const accepted: AccountCheck = {
  kind: 'connected',
  account: { url: site, email: 'ana@example.com' },
  user,
}

// The daemon, answering every check with the same result and recording what it was asked
function fakeChecks(answer: AccountCheck) {
  const asked: unknown[] = []
  const checks: ConnectorsGateway = {
    async verify(connector, fields, token) {
      asked.push({ verify: connector, fields, token })
      return answer
    },
    async status(connector, account) {
      asked.push({ status: connector, account })
      return answer
    },
  }
  return { checks, asked }
}

function setup(
  options: {
    answer?: AccountCheck
    stored?: ConnectionFields | null
    secrets?: SecretStore
    logger?: Logger
  } = {},
) {
  const secrets = options.secrets ?? new MemorySecretStore()
  let stored: ConnectionFields | null = options.stored ?? null
  const saved: unknown[] = []
  const { checks, asked } = fakeChecks(options.answer ?? accepted)
  const connection = createAccountConnection({
    connector: 'jira',
    secrets,
    tokenKey: 'dev:jira.token',
    checks,
    account: {
      get: () => stored,
      set: async (fields) => {
        saved.push(fields)
        stored = fields
      },
    },
    logger: options.logger ?? silentLogger,
  })
  return { connection, secrets, asked, saved, stored: () => stored }
}

describe('connect', () => {
  it('should keep the token in the keyring and the account the daemon gave in the settings when it is accepted', async () => {
    // Arrange
    const { connection, secrets, stored, asked } = setup()

    // Act
    const status = await connection.connect(
      { url: `${site}/`, email: ' ana@example.com ' },
      'atlassian-token',
    )

    // Assert
    expect(status).toEqual({ kind: 'connected', url: site, user })
    expect(asked).toEqual([
      {
        verify: 'jira',
        fields: { url: `${site}/`, email: ' ana@example.com ' },
        token: 'atlassian-token',
      },
    ])
    expect(await secrets.get('dev:jira.token')).toEqual({ ok: true, value: 'atlassian-token' })
    expect(stored()).toEqual({ url: site, email: 'ana@example.com' })
  })

  it.each([
    ['the service refuses the token', { kind: 'error', url: site, code: 'DCK-JRA-001' }],
    ['the address is refused', { kind: 'error', url: undefined, code: 'DCK-JRA-007' }],
    ['the daemon cannot be reached', { kind: 'error', url: undefined, code: 'DCK-DMN-002' }],
  ] as const)('should keep nothing and give the check when %s', async (_label, answer) => {
    // Arrange
    const { connection, secrets, saved } = setup({ answer })

    // Act
    const status = await connection.connect(
      { url: site, email: 'ana@example.com' },
      'atlassian-token',
    )

    // Assert
    expect(status).toEqual(answer)
    expect(await secrets.get('dev:jira.token')).toEqual({ ok: true, value: undefined })
    expect(saved).toEqual([])
  })

  it("should report the keyring's code and keep no account when the token cannot be stored", async () => {
    // Arrange
    const secrets: SecretStore = {
      get: async () => ok(undefined),
      set: async (): Promise<Result<void, ErrorBody>> => fail(errorBody('DCK-SEC-002', 'refused')),
      delete: async () => ok(undefined),
    }
    const { connection, saved } = setup({ secrets })

    // Act
    const status = await connection.connect(
      { url: site, email: 'ana@example.com' },
      'atlassian-token',
    )

    // Assert
    expect(status).toEqual({ kind: 'error', url: site, code: 'DCK-SEC-002' })
    expect(saved).toEqual([])
  })
})

describe('status', () => {
  it('should be none without asking the daemon when there is no address', async () => {
    // Arrange
    const { connection, asked } = setup()

    // Act
    const status = await connection.status()

    // Assert
    expect(status).toEqual({ kind: 'none' })
    expect(asked).toEqual([])
  })

  it('should give the check of the stored account when there is one', async () => {
    // Arrange
    const account = { url: site, email: 'ana@example.com' }
    const { connection, asked } = setup({ stored: account })

    // Act
    const status = await connection.status()

    // Assert
    expect(status).toEqual({ kind: 'connected', url: site, user })
    expect(asked).toEqual([{ status: 'jira', account }])
  })

  it('should give the code with the address when the stored token stopped working', async () => {
    // Arrange
    const answer = { kind: 'error', url: site, code: 'DCK-JRA-001' } as const
    const { connection } = setup({ answer, stored: { url: site, email: 'ana@example.com' } })

    // Act
    const status = await connection.status()

    // Assert
    expect(status).toEqual(answer)
  })
})

describe('disconnect', () => {
  it('should remove the token and erase the account when disconnecting', async () => {
    // Arrange
    const { connection, secrets, stored, saved } = setup()
    await connection.connect({ url: site, email: 'ana@example.com' }, 'atlassian-token')

    // Act
    const status = await connection.disconnect()

    // Assert
    expect(status).toEqual({ kind: 'none' })
    expect(await secrets.get('dev:jira.token')).toEqual({ ok: true, value: undefined })
    expect(stored()).toBeNull()
    expect(saved.at(-1)).toBeNull()
  })

  it('should not remove the token of another profile when disconnecting', async () => {
    // Arrange
    const secrets = new MemorySecretStore()
    await secrets.set('jira.token', 'token-of-the-installed-app')
    const { connection } = setup({ secrets })

    // Act
    await connection.disconnect()

    // Assert
    expect(await secrets.get('jira.token')).toEqual({
      ok: true,
      value: 'token-of-the-installed-app',
    })
  })
})

describe('where the token and the account go', () => {
  it('should keep the token out of the logs and the settings and the e-mail and the name out of the logs', async () => {
    // Arrange
    const logged: unknown[] = []
    const record = (message: string, context?: unknown) => void logged.push(message, context)
    const logger: Logger = { info: record, warn: record, error: record }
    const good = setup({ logger })
    const bad = setup({ logger, answer: { kind: 'error', url: site, code: 'DCK-JRA-001' } })

    // Act
    await good.connection.connect({ url: site, email: 'ana@example.com' }, 'atlassian-secret')
    await bad.connection.connect({ url: site, email: 'ana@example.com' }, 'atlassian-secret')
    await good.connection.disconnect()

    // Assert
    expect(logged).toEqual(['jira connected', { url: site }, 'jira disconnected', undefined])
    expect(JSON.stringify([good.saved, bad.saved])).not.toContain('atlassian-secret')
  })
})
