import { errorBody, fail, type Logger, ok, silentLogger } from '@dck/core'
import { describe, expect, it } from 'vitest'
import { createConnectorsGateway } from './connectors-gateway.ts'

const connected = {
  kind: 'connected',
  account: { url: 'https://gitlab.example.com' },
  user: { username: 'ana', name: 'Ana' },
}

function setup(reply: unknown, logger: Logger = silentLogger) {
  const calls: { method: string; params: unknown }[] = []
  const gateway = createConnectorsGateway({
    logger,
    request: async (method, params) => {
      calls.push({ method, params })
      return reply === 'down' ? fail(errorBody('DCK-DMN-002', 'no connection')) : ok(reply)
    },
  })
  return { gateway, calls }
}

describe('createConnectorsGateway', () => {
  it('should send the typed account and the token to the daemon and return its check when verifying', async () => {
    // Arrange
    const { gateway, calls } = setup(connected)

    // Act
    const check = await gateway.verify('gitlab', { url: 'https://gitlab.example.com/' }, 'glpat-x')

    // Assert
    expect(check).toEqual(connected)
    expect(calls).toEqual([
      {
        method: 'connectors.verify',
        params: {
          connector: 'gitlab',
          fields: { url: 'https://gitlab.example.com/' },
          token: 'glpat-x',
        },
      },
    ])
  })

  it('should send the stored account to the daemon and return its check when asking the status', async () => {
    // Arrange
    const { gateway, calls } = setup({ kind: 'none' })
    const account = { url: 'https://acme.atlassian.net', email: 'ana@example.com' }

    // Act
    const check = await gateway.status('jira', account)

    // Assert
    expect(check).toEqual({ kind: 'none' })
    expect(calls).toEqual([{ method: 'connectors.status', params: { connector: 'jira', account } }])
  })

  it('should report the daemon as unreachable with the stored address when it has no connection', async () => {
    // Arrange
    const { gateway } = setup('down')

    // Act
    const status = await gateway.status('gitlab', { url: 'https://gitlab.example.com' })
    const verified = await gateway.verify(
      'gitlab',
      { url: 'https://gitlab.example.com' },
      'glpat-x',
    )

    // Assert
    expect(status).toEqual({
      kind: 'error',
      url: 'https://gitlab.example.com',
      code: 'DCK-DMN-002',
    })
    expect(verified).toEqual({ kind: 'error', url: undefined, code: 'DCK-DMN-002' })
  })

  it('should report an unexpected answer when the daemon sends a check of the wrong shape', async () => {
    // Arrange
    const { gateway } = setup({ kind: 'connected', user: { username: 'ana', name: 'Ana' } })

    // Act
    const check = await gateway.verify('gitlab', { url: '' }, 'glpat-x')

    // Assert
    expect(check).toEqual({ kind: 'error', url: undefined, code: 'DCK-IPC-002' })
  })

  it('should keep the token out of the logs when the daemon cannot be reached', async () => {
    // Arrange
    const logged: unknown[] = []
    const record = (message: string, context?: unknown) => void logged.push(message, context)
    const { gateway } = setup('down', { info: record, warn: record, error: record })

    // Act
    await gateway.verify('gitlab', { url: 'https://gitlab.example.com' }, 'glpat-secret')

    // Assert
    expect(logged.length).toBeGreaterThan(0)
    expect(JSON.stringify(logged)).not.toContain('glpat-secret')
  })
})
