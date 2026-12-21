import { join } from 'node:path'
import {
  type Client,
  createClient,
  createHub,
  errorBody,
  fail,
  HOST_METHODS,
  type HttpClient,
  type HttpRequest,
  type Logger,
  ok,
} from '@dck/core'
import { connectLoopback } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import { createHost } from './host.ts'

const fixtures = join(import.meta.dirname, 'testing')
const account = { url: 'https://tracker.example.com', token: 'good-token' }

function recordingLogger() {
  const lines: { message: string; context: unknown }[] = []
  const record = (message: string, context?: unknown) => void lines.push({ message, context })
  const logger: Logger = { info: record, warn: record, error: record }
  return { logger, lines }
}

function hostWith(http: HttpClient = { get: async () => fail(errorBody('DCK-NET-001')) }) {
  const { logger, lines } = recordingLogger()
  const requested: HttpRequest[] = []
  const recording: HttpClient = {
    get: (request) => {
      requested.push(request)
      return http.get(request)
    },
  }
  const hub = createHub(
    createHost({ http: recording, logger, load: (url) => import(url), deactivateMs: 50 }),
    logger,
  )
  return { client: createClient(connectLoopback(hub)), lines, requested }
}

const activation = (main: string, overrides: Record<string, unknown> = {}) => ({
  extension: 'acme.tracker',
  version: '1.0.0',
  location: fixtures,
  main,
  connectors: ['acme-tracker'],
  permissions: { network: ['connection'] },
  ...overrides,
})

async function activated(main = 'acme-tracker.mjs', http?: HttpClient) {
  const host = hostWith(http)
  await host.client.request(HOST_METHODS.initialize, {
    apiVersion: 1,
    apiMinor: 0,
    appVersion: '0.18.0',
  })
  const result = await host.client.request(HOST_METHODS.activate, activation(main))
  return { ...host, result }
}

const items = (client: Client, view: string) =>
  client.request(HOST_METHODS.items, { connector: 'acme-tracker', view, account })

const codeOf = (result: Awaited<ReturnType<Client['request']>>) =>
  result.ok ? undefined : result.error.data?.code

describe('createHost', () => {
  it('should refuse to initialize when the daemon speaks another API version', async () => {
    // Arrange
    const { client } = hostWith()

    // Act
    const result = await client.request(HOST_METHODS.initialize, {
      apiVersion: 2,
      apiMinor: 0,
      appVersion: '0.18.0',
    })

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-003')
  })

  it('should activate an extension and answer with the connectors it registered', async () => {
    // Act
    const { result, lines } = await activated()

    // Assert
    expect(result).toEqual({ ok: true, value: { connectors: ['acme-tracker'] } })
    expect(lines).toContainEqual({
      message: 'activated',
      context: { extension: 'acme.tracker', fields: { minor: 0 } },
    })
  })

  it('should answer a call with the implementation result when the extension is active', async () => {
    // Arrange
    const { client } = await activated()

    // Act
    const user = await client.request(HOST_METHODS.currentUser, {
      connector: 'acme-tracker',
      account,
    })
    const tasks = await items(client, 'acme-tasks')

    // Assert
    expect(user).toEqual({
      ok: true,
      value: { ok: true, value: { username: 'ana', name: 'Ana Souza' } },
    })
    expect(tasks.ok && tasks.value).toMatchObject({ ok: true, value: [{ key: 'ACME-12' }] })
  })

  it('should pass a failure of the service on as a value when the implementation returns one', async () => {
    // Arrange
    const { client } = await activated()

    // Act
    const user = await client.request(HOST_METHODS.currentUser, {
      connector: 'acme-tracker',
      account: { ...account, token: 'bad-token' },
    })

    // Assert
    expect(user).toEqual({
      ok: true,
      value: { ok: false, error: { kind: 'unauthorized', detail: 'HTTP 401' } },
    })
  })

  it('should refuse an undeclared connector and a second registration, and log both', async () => {
    // Act
    const { result, lines } = await activated('undeclared.mjs')

    // Assert
    expect(result).toEqual({ ok: true, value: { connectors: ['acme-tracker'] } })
    const refused = lines.filter((line) => line.message === 'connector registration refused')
    expect(refused.map((line) => line.context)).toEqual([
      { extension: 'acme.tracker', connector: 'acme-tracker' },
      { extension: 'acme.tracker', connector: 'other-tracker' },
    ])
  })

  it('should fail with the could not start code when the activation throws', async () => {
    // Act
    const { result, lines } = await activated('broken.mjs')

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-009')
    expect(lines.map((line) => line.message)).toContain('extension could not start')
  })

  it.each([
    ['../escape.mjs', 'outside its folder'],
    ['missing.mjs', 'missing'],
  ])('should fail with the could not start code when main is %s', async (main) => {
    // Act
    const { result } = await activated(main)

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-009')
  })

  it('should fail with the invalid data code when the implementation throws or answers badly', async () => {
    // Arrange
    const { client, lines } = await activated()

    // Act
    const threw = await items(client, 'acme-throws')
    const malformed = await items(client, 'acme-malformed')

    // Assert
    expect([codeOf(threw), codeOf(malformed)]).toEqual(['DCK-EXT-012', 'DCK-EXT-012'])
    expect(lines.filter((line) => line.message === 'extension call failed')).toHaveLength(2)
  })

  it('should fail with the could not start code when the connector is not registered', async () => {
    // Arrange
    const { client } = hostWith()

    // Act
    const result = await items(client, 'acme-tasks')

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-009')
  })

  it("should reach the account's host when the permission is connection", async () => {
    // Arrange
    const http: HttpClient = {
      get: async () => ok({ status: 200, headers: {}, body: '[]' }),
    }
    const { client, requested } = await activated('acme-tracker.mjs', http)

    // Act
    const result = await items(client, 'acme-fetch')

    // Assert
    expect(result).toEqual({ ok: true, value: { ok: true, value: [] } })
    expect(requested.map((request) => request.url)).toEqual(['https://tracker.example.com/items'])
  })

  it('should fail the call and log only the host when the extension asks for an undeclared one', async () => {
    // Arrange
    const { client, requested, lines } = await activated()

    // Act
    const result = await items(client, 'acme-outside')

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-013')
    expect(requested).toEqual([])
    expect(lines).toContainEqual({
      message: 'request outside declared permissions',
      context: { extension: 'acme.tracker', host: 'elsewhere.example.com' },
    })
  })

  it("should abort the implementation's signal when the daemon cancels the call", async () => {
    // Arrange
    const { client } = await activated()
    const controller = new AbortController()

    // Act
    const pending = client.request(
      HOST_METHODS.items,
      { connector: 'acme-tracker', view: 'acme-wait', account },
      { signal: controller.signal, failure: errorBody('DCK-IPC-002', 'cancelled') },
    )
    await new Promise((resolve) => setTimeout(resolve, 10))
    controller.abort()

    // Assert
    expect(codeOf(await pending)).toBe('DCK-IPC-002')
  })

  it("should call each extension's deactivate and drop its connectors when the host shuts down", async () => {
    // Arrange
    const { client, lines } = await activated()

    // Act
    const shutdown = await client.request(HOST_METHODS.shutdown)
    const after = await items(client, 'acme-tasks')

    // Assert
    expect(shutdown).toEqual({ ok: true, value: {} })
    expect(lines).toContainEqual({ message: 'deactivated', context: { extension: 'acme.tracker' } })
    expect(codeOf(after)).toBe('DCK-EXT-009')
  })

  it('should never put the token in a log line when calls fail', async () => {
    // Arrange
    const { client, lines } = await activated()

    // Act
    await items(client, 'acme-throws')
    await items(client, 'acme-outside')

    // Assert
    expect(JSON.stringify(lines)).not.toContain('good-token')
  })
})
