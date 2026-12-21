import { describe, expect, it } from 'vitest'
import { activateParams, currentUserResult, itemsParams, permissionsSchema } from './protocol.ts'

const account = { url: 'https://tracker.example.com', token: 'secret-token' }

describe('the extension host protocol', () => {
  it('should read the activation of an extension when every field is given', () => {
    // Arrange
    const params = {
      extension: 'acme.tracker',
      version: '1.2.0',
      location: '/home/ana/.config/dev-cockpit/extensions/acme.tracker',
      main: 'dist/extension.js',
      connectors: ['acme-tracker'],
      permissions: { network: ['connection', 'api.example.com'] },
    }

    // Act
    const parsed = activateParams.safeParse(params)

    // Assert
    expect(parsed.success).toBe(true)
  })

  it.each([
    ['a wildcard', '*.example.com'],
    ['an address with a scheme', 'https://api.example.com'],
    ['a path', 'api.example.com/v1'],
    ['an upper case name', 'API.example.com'],
  ])('should refuse a network entry when it is %s', (_label, entry) => {
    // Act
    const parsed = permissionsSchema.safeParse({ network: [entry] })

    // Assert
    expect(parsed.success).toBe(false)
  })

  it('should refuse a connector call when the token is empty', () => {
    // Act
    const parsed = itemsParams.safeParse({
      connector: 'acme-tracker',
      view: 'acme-tasks',
      account: { ...account, token: '' },
    })

    // Assert
    expect(parsed.success).toBe(false)
  })

  it('should read a failure of a known kind and refuse an unknown one when a call answers', () => {
    // Act
    const known = currentUserResult.safeParse({ ok: false, error: { kind: 'rateLimited' } })
    const unknown = currentUserResult.safeParse({ ok: false, error: { kind: 'teapot' } })

    // Assert
    expect(known.success).toBe(true)
    expect(unknown.success).toBe(false)
  })
})
