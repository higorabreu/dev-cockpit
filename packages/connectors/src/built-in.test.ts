import {
  builtInExtensions,
  CONTRIBUTION_POINTS,
  connectorsPoint,
  connectorTokenKey,
  contributionsFor,
  EXTENSION_API_VERSION,
  type HttpClient,
  type HttpRequest,
  loadExtensions,
  ok,
} from '@dck/core'
import { BUILT_IN_CONNECTOR_DECLARATIONS, FakeClock } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import { BUILT_IN_CONNECTORS, GITHUB_ENTRY, GITLAB_ENTRY, JIRA_ENTRY } from './built-in.ts'
import { BUILT_IN_DECLARATIONS } from './declarations.ts'

// Answers every request with a rate limit and records the addresses asked
function limitedHttp() {
  const asked: string[] = []
  const http: HttpClient = {
    async get(request: HttpRequest) {
      asked.push(request.url)
      return ok({ status: 429, headers: { 'retry-after': '60' }, body: '' })
    },
  }
  return { http, asked }
}

describe('BUILT_IN_CONNECTORS', () => {
  it('should list GitHub, GitLab and Jira once each when read', () => {
    const ids = BUILT_IN_CONNECTORS.map((entry) => entry.connector.id)

    expect(ids).toEqual(['github', 'gitlab', 'jira'])
  })

  it('should declare each connector in a built-in extension of its own when loaded', () => {
    const report = loadExtensions({
      candidates: builtInExtensions('0.3.0', BUILT_IN_CONNECTORS),
      points: CONTRIBUTION_POINTS,
      disabled: new Set(),
      apiVersion: EXTENSION_API_VERSION,
      appVersion: '0.3.0',
    })

    const declared = contributionsFor(report, connectorsPoint).map(({ extension, declaration }) => [
      extension.manifest.id,
      declaration.map((connector) => connector.id),
    ])

    expect(report.rejected).toEqual([])
    expect(declared).toEqual([
      ['dck.github', ['github']],
      ['dck.gitlab', ['gitlab']],
      ['dck.jira', ['jira']],
    ])
  })

  it('should ship the same declarations the core and window tests use when compared', () => {
    const declarations = BUILT_IN_CONNECTORS.map(({ extension, connector }) => ({
      extension,
      connector,
    }))

    expect(declarations).toEqual(BUILT_IN_CONNECTOR_DECLARATIONS)
  })

  it('should give the window and the CLI the declarations of the registry in its order when read without clients', () => {
    // Arrange
    const registry = BUILT_IN_CONNECTORS.map(({ extension, connector }) => ({
      extension,
      connector,
    }))

    // Act
    const declarations = [...BUILT_IN_DECLARATIONS]

    // Assert
    expect(declarations).toEqual(registry)
  })

  it('should give every view of a code review connector a list in the declared order when read', () => {
    for (const entry of BUILT_IN_CONNECTORS.filter((found) => found.kind === 'codeReview'))
      expect(Object.keys(entry.lists)).toEqual(entry.connector.views.map((view) => view.id))
    expect(GITHUB_ENTRY.lists).toEqual({ 'github-review': 'review', 'github-mine': 'mine' })
    expect(GITLAB_ENTRY.lists).toEqual({ review: 'review', mine: 'mine' })
  })

  it('should declare only issue views for an issue tracker when read', () => {
    for (const entry of BUILT_IN_CONNECTORS.filter((found) => found.kind === 'issueTracker'))
      expect(entry.connector.views.every((view) => view.kind === 'issue')).toBe(true)
  })

  it('should keep the stored names of before the registry when read', () => {
    const stored = BUILT_IN_CONNECTORS.map((entry) => [
      entry.cacheFile,
      connectorTokenKey(entry.connector.id, undefined),
      connectorTokenKey(entry.connector.id, 'dev'),
    ])

    expect(stored).toEqual([
      ['github-views-cache.json', 'github.token', 'dev:github.token'],
      ['views-cache.json', 'gitlab.token', 'dev:gitlab.token'],
      ['jira-views-cache.json', 'jira.token', 'dev:jira.token'],
    ])
  })

  it('should refuse an address with the code each connector had when it cannot be used', () => {
    const refused = BUILT_IN_CONNECTORS.map((entry) => [
      entry.parseAddress('http://acme.example.com'),
      entry.invalidAddress,
    ])

    expect(refused).toEqual([
      [undefined, 'DCK-GHB-007'],
      [undefined, 'DCK-GLB-007'],
      [undefined, 'DCK-JRA-007'],
    ])
    expect(JIRA_ENTRY.parseEmail('not an e-mail')).toBeUndefined()
    expect(JIRA_ENTRY.invalidEmail).toBe('DCK-JRA-008')
  })

  it('should keep each address rule of before when given a pasted link', () => {
    expect(GITHUB_ENTRY.parseAddress('')).toBe('https://github.com')
    expect(GITLAB_ENTRY.parseAddress('https://gitlab.example.com/api/v4/')).toBe(
      'https://gitlab.example.com',
    )
    expect(JIRA_ENTRY.parseAddress('https://acme.atlassian.net/browse/ACME-1')).toBe(
      'https://acme.atlassian.net',
    )
    expect(JIRA_ENTRY.parseEmail(' ana@example.com ')).toBe('ana@example.com')
  })
})

describe('GitHub rate limits', () => {
  it('should not ask the server again when a client of the same address follows a limit and limits are kept', async () => {
    // Arrange
    const { http, asked } = limitedHttp()
    const create = GITHUB_ENTRY.clients({ http, clock: new FakeClock(1_000), keepLimits: true })

    // Act
    const first = await create('https://github.example.com', 'token-a').currentUser()
    const second = await create('https://github.example.com', 'token-a').currentUser()

    // Assert
    expect(!first.ok && first.error.data?.code).toBe('DCK-GHB-004')
    expect(!second.ok && second.error.data?.code).toBe('DCK-GHB-004')
    expect(asked).toHaveLength(1)
  })

  it('should still ask another address when one address is limited and limits are kept', async () => {
    const { http, asked } = limitedHttp()
    const create = GITHUB_ENTRY.clients({ http, clock: new FakeClock(1_000), keepLimits: true })

    await create('https://github.example.com', 'token-a').currentUser()
    await create('https://github.acme.example.com', 'token-a').currentUser()

    expect(asked).toHaveLength(2)
  })

  it('should ask the server again for a new client when limits are not kept', async () => {
    const { http, asked } = limitedHttp()
    const create = GITHUB_ENTRY.clients({ http, clock: new FakeClock(1_000), keepLimits: false })

    await create('https://github.example.com', 'token-a').currentUser()
    await create('https://github.example.com', 'token-b').currentUser()

    expect(asked).toHaveLength(2)
  })
})
