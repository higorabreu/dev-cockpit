import { EXTENSION_API_MINOR, type Logger, ok } from '@dck/core'
import { describe, expect, it } from 'vitest'
import { type CallContext, createDck } from './api.ts'

function dckWith(currentCall: () => CallContext | undefined = () => undefined) {
  const lines: { message: string; context: unknown }[] = []
  const record = (message: string, context?: unknown) => void lines.push({ message, context })
  const logger: Logger = { info: record, warn: record, error: record }
  const dck = createDck({
    extension: { id: 'acme.tracker', version: '1.2.0' },
    permissions: { network: ['api.example.com'] },
    http: { get: async () => ok({ status: 200, headers: {}, body: '' }) },
    logger,
    currentCall,
    register: () => undefined,
  })
  return { dck, lines }
}

describe('createDck', () => {
  it("should report the API version and this build's minor when an extension reads them", () => {
    // Act
    const { dck } = dckWith()

    // Assert
    expect(dck.api).toEqual({ version: 1, minor: EXTENSION_API_MINOR })
    expect(dck.extension).toEqual({ id: 'acme.tracker', version: '1.2.0' })
  })

  it("should keep the extension's fields apart from the host's when it logs", () => {
    // Arrange
    const { dck, lines } = dckWith()

    // Act
    dck.log.warn('slow answer', { level: 'error', extension: 'dck.built-in', ms: 900 })

    // Assert
    expect(lines).toEqual([
      {
        message: 'slow answer',
        context: {
          extension: 'acme.tracker',
          fields: { level: 'error', extension: 'dck.built-in', ms: 900 },
        },
      },
    ])
  })

  it('should mark the running call when a request goes outside the declared hosts', async () => {
    // Arrange
    const call: CallContext = {
      accountUrl: 'https://tracker.example.com',
      outsidePermissions: false,
    }
    const { dck } = dckWith(() => call)

    // Act
    const allowed = await dck.http.get({ url: 'https://api.example.com/me' })
    const refused = await dck.http.get({ url: 'https://tracker.example.com/me' })

    // Assert
    expect(allowed.ok).toBe(true)
    expect(refused).toEqual({
      ok: false,
      error: { kind: 'forbidden', detail: 'request outside declared permissions' },
    })
    expect(call.outsidePermissions).toBe(true)
  })

  it('should not let an extension replace what the host hands it', () => {
    // Arrange
    const { dck } = dckWith()

    // Act
    const replace = () => Object.assign(dck.http, { get: () => undefined })

    // Assert
    expect(replace).toThrow(TypeError)
  })
})
