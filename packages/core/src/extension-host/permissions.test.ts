import { describe, expect, it } from 'vitest'
import { allowsRequest } from './permissions.ts'

const account = 'https://tracker.example.com'

describe('allowsRequest', () => {
  it.each([
    [['api.example.com'], 'https://api.example.com/v1/me', true],
    [['api.example.com'], 'https://other.example.com/v1/me', false],
    [['api.example.com'], 'https://api.example.com:8443/v1/me', false],
    [['tracker.example.com:8443'], 'https://tracker.example.com:8443/me', true],
    [['connection'], 'https://tracker.example.com/rest/issues', true],
    [['connection'], 'https://evil.example.com/rest/issues', false],
    [[], 'https://tracker.example.com/rest/issues', false],
  ])('should answer for %j and %s', (network, url, allowed) => {
    // Act
    const answer = allowsRequest(network, url, account)

    // Assert
    expect(answer).toBe(allowed)
  })

  it('should refuse the account host when the request runs outside a call', () => {
    // Act
    const answer = allowsRequest(['connection'], 'https://tracker.example.com/me', undefined)

    // Assert
    expect(answer).toBe(false)
  })

  it.each([
    'http://api.example.com/me',
    'https://ana:secret@api.example.com/me',
    'not an address',
    'file:///home/ana/.ssh/id_ed25519',
  ])('should refuse %s when it is not a safe address for a token', (url) => {
    // Act
    const answer = allowsRequest(['api.example.com'], url, undefined)

    // Assert
    expect(answer).toBe(false)
  })

  it('should allow plain http when the declared host is the local machine', () => {
    // Act
    const answer = allowsRequest(['localhost:8080'], 'http://localhost:8080/me', undefined)

    // Assert
    expect(answer).toBe(true)
  })
})
