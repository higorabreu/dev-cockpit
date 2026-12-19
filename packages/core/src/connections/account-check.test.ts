import { describe, expect, it } from 'vitest'
import { parseAccountCheck } from './account-check.ts'

describe('parseAccountCheck', () => {
  it('should keep the account the service keeps and its user when the check connected', () => {
    // Arrange
    const data = {
      kind: 'connected',
      account: { url: 'https://acme.atlassian.net', email: 'ana@example.com' },
      user: { username: 'Ana', name: 'Ana' },
    }

    // Act
    const check = parseAccountCheck(data)

    // Assert
    expect(check).toEqual(data)
  })

  it('should keep a known code and the address when the check failed', () => {
    // Arrange
    const data = { kind: 'error', url: 'https://gitlab.example.com', code: 'DCK-GLB-001' }

    // Act
    const check = parseAccountCheck(data)

    // Assert
    expect(check).toEqual(data)
  })

  it('should turn a code this build does not know into the generic one when the check failed', () => {
    // Arrange
    const data = { kind: 'error', code: 'DCK-ZZZ-001' }

    // Act
    const check = parseAccountCheck(data)

    // Assert
    expect(check).toEqual({ kind: 'error', url: undefined, code: 'DCK-IPC-002' })
  })

  it.each([
    ['an unknown kind', { kind: 'maybe' }],
    [
      'a connected check with no account',
      { kind: 'connected', user: { username: 'a', name: 'a' } },
    ],
    [
      'an empty address',
      { kind: 'connected', account: { url: '' }, user: { username: 'a', name: 'a' } },
    ],
    ['nothing', null],
  ])('should refuse the answer when it has %s', (_label, data) => {
    // Act
    const check = parseAccountCheck(data)

    // Assert
    expect(check).toBeUndefined()
  })
})
