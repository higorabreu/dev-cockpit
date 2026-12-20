import {
  BUILT_IN_CONNECTORS,
  type CodeReviewEntry,
  type ConnectorEntry,
  GITHUB_ENTRY,
  GITLAB_ENTRY,
  type IssueTrackerAccount,
  type IssueTrackerEntry,
  JIRA_ENTRY,
} from '@dck/connectors'
import { trackerEntry } from '@dck/connectors/testing'
import {
  type CodeReviewSource,
  type ErrorBody,
  errorBody,
  fail,
  type HttpClient,
  type HttpRequest,
  type IssueTrackerSource,
  type Logger,
  ok,
  type Result,
  type SecretStore,
  silentLogger,
} from '@dck/core'
import { FakeClock, MemorySecretStore, TRACKER_CONNECTOR } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import { createAccountChecks } from './account-checks.ts'
import { builtInConnectors } from './connector-sources.ts'

const offline: HttpClient = { get: async () => fail(errorBody('DCK-NET-001', 'offline')) }

function checksOf(
  connectors: readonly ConnectorEntry[],
  options: { secrets?: SecretStore; logger?: Logger; http?: HttpClient } = {},
) {
  const context = { http: options.http ?? offline, clock: new FakeClock(1_000), keepLimits: false }
  return createAccountChecks({
    secrets: options.secrets ?? new MemorySecretStore(),
    profile: 'dev',
    logger: options.logger ?? silentLogger,
    connectors: builtInConnectors(connectors, context),
  })
}

// A code review connector with GitLab's or GitHub's own rules and its client faked
function codeReview(entry: CodeReviewEntry, valid = true) {
  const seen: { url: string; token: string }[] = []
  const source: CodeReviewSource = {
    currentUser: async () =>
      valid
        ? ok({ id: '7', username: 'ana', name: 'Ana Souza' })
        : fail(errorBody('DCK-GLB-001', 'HTTP 401')),
    mergeRequests: async () => ok([]),
  }
  const faked: CodeReviewEntry = {
    ...entry,
    clients: () => (url, token) => {
      seen.push({ url, token })
      return source
    },
  }
  return { entry: faked, seen }
}

// Jira's own rules, with its client faked
function jira(valid = true) {
  const seen: { account: IssueTrackerAccount; token: string }[] = []
  const source: IssueTrackerSource = {
    currentUser: async () =>
      valid
        ? ok({ id: '5b10a2844c20165700ede21g', name: 'Ana Souza' })
        : fail(errorBody('DCK-JRA-001', 'HTTP 401')),
    assignedIssues: async () => ok([]),
  }
  const entry: IssueTrackerEntry = {
    ...JIRA_ENTRY,
    clients: () => (account, token) => {
      seen.push({ account, token })
      return source
    },
  }
  return { entry, seen }
}

// Every message and context a logger received, to look for what must not be there
function recordingLogger() {
  const logged: unknown[] = []
  const record = (message: string, context?: unknown) => void logged.push(message, context)
  const logger: Logger = { info: record, warn: record, error: record }
  return { logger, logged }
}

const site = 'https://acme.atlassian.net'
const gitlab = 'https://gitlab.example.com'

describe('createAccountChecks', () => {
  it('should build one checker per connector of the registry when given the built-in list', () => {
    // Act
    const checks = checksOf(BUILT_IN_CONNECTORS)

    // Assert
    expect([...checks.keys()]).toEqual(['github', 'gitlab', 'jira'])
  })

  it('should check a connector added only to the registry with its own rules and token key', async () => {
    // Arrange
    const created: { url: string; token: string }[] = []
    const tracker = trackerEntry(
      {
        currentUser: async () => ok({ id: '1', username: 'ana', name: 'Ana' }),
        mergeRequests: async () => ok([]),
      },
      created,
    )
    const secrets = new MemorySecretStore()
    await secrets.set('dev:tracker.token', 'stored')
    const checker = checksOf([...BUILT_IN_CONNECTORS, tracker], { secrets }).get(
      TRACKER_CONNECTOR.id,
    )

    // Act
    const refused = await checker?.verify({ url: 'http://tracker.example.com' }, 'secret')
    const connected = await checker?.verify({ url: 'https://tracker.example.com/' }, 'secret')
    const status = await checker?.status({ url: 'https://tracker.example.com' })

    // Assert
    expect(refused).toEqual({ kind: 'error', url: undefined, code: tracker.invalidAddress })
    expect(connected).toMatchObject({
      kind: 'connected',
      account: { url: 'https://tracker.example.com' },
    })
    expect(status?.kind).toBe('connected')
    expect(created).toEqual([
      { url: 'https://tracker.example.com', token: 'secret' },
      { url: 'https://tracker.example.com', token: 'stored' },
    ])
  })
})

describe('verify a code review account', () => {
  it('should give the address as the service keeps it and the user when the token is valid', async () => {
    // Arrange
    const { entry, seen } = codeReview(GITLAB_ENTRY)
    const checker = checksOf([entry]).get('gitlab')

    // Act
    const check = await checker?.verify({ url: `${gitlab}/` }, 'glpat-x')

    // Assert
    expect(check).toEqual({
      kind: 'connected',
      account: { url: gitlab },
      user: { username: 'ana', name: 'Ana Souza' },
    })
    expect(seen).toEqual([{ url: gitlab, token: 'glpat-x' }])
  })

  it('should report the code with the address when the service refuses the token', async () => {
    // Arrange
    const { entry } = codeReview(GITLAB_ENTRY, false)

    // Act
    const check = await checksOf([entry]).get('gitlab')?.verify({ url: gitlab }, 'glpat-x')

    // Assert
    expect(check).toEqual({ kind: 'error', url: gitlab, code: 'DCK-GLB-001' })
  })

  it('should refuse the address without calling GitLab when it is not secure', async () => {
    // Arrange
    const { entry, seen } = codeReview(GITLAB_ENTRY)

    // Act
    const check = await checksOf([entry])
      .get('gitlab')
      ?.verify({ url: 'http://gitlab.example.com' }, 'glpat-x')

    // Assert
    expect(check).toEqual({ kind: 'error', url: undefined, code: 'DCK-GLB-007' })
    expect(seen).toEqual([])
  })

  it('should check github.com when the GitHub address is left empty', async () => {
    // Arrange
    const { entry, seen } = codeReview(GITHUB_ENTRY)

    // Act
    const check = await checksOf([entry]).get('github')?.verify({ url: '' }, 'ghp_x')

    // Assert
    expect(check).toMatchObject({ kind: 'connected', account: { url: 'https://github.com' } })
    expect(seen).toEqual([{ url: 'https://github.com', token: 'ghp_x' }])
  })

  it('should keep only the root of an Enterprise address when a pull request link is pasted', async () => {
    // Arrange
    const { entry } = codeReview(GITHUB_ENTRY)
    const checker = checksOf([entry]).get('github')

    // Act
    const check = await checker?.verify(
      { url: 'https://github.example.com/acme/backend/pull/3' },
      'ghp_x',
    )

    // Assert
    expect(check).toMatchObject({
      kind: 'connected',
      account: { url: 'https://github.example.com' },
    })
  })

  it("should refuse the address with GitHub's own code without calling GitHub when it is not secure", async () => {
    // Arrange
    const { entry, seen } = codeReview(GITHUB_ENTRY)

    // Act
    const check = await checksOf([entry])
      .get('github')
      ?.verify({ url: 'http://github.example.com' }, 'ghp_x')

    // Assert
    expect(check).toEqual({ kind: 'error', url: undefined, code: 'DCK-GHB-007' })
    expect(seen).toEqual([])
  })

  it('should ask GitHub again on the next check when the last one hit a rate limit', async () => {
    // Arrange
    const asked: string[] = []
    const http: HttpClient = {
      async get(request: HttpRequest) {
        asked.push(request.url)
        return ok({ status: 429, headers: { 'retry-after': '60' }, body: '' })
      },
    }
    const github = checksOf(BUILT_IN_CONNECTORS, { http }).get('github')

    // Act
    const first = await github?.verify({ url: '' }, 'token-a')
    const second = await github?.verify({ url: '' }, 'token-b')

    // Assert
    expect(first).toMatchObject({ kind: 'error', code: 'DCK-GHB-004' })
    expect(second).toMatchObject({ kind: 'error', code: 'DCK-GHB-004' })
    expect(asked).toHaveLength(2)
  })
})

describe('verify an issue tracker account', () => {
  it('should give the site root, the trimmed e-mail and the display name when Jira accepts them', async () => {
    // Arrange
    const { entry, seen } = jira()

    // Act
    const check = await checksOf([entry])
      .get('jira')
      ?.verify({ url: `${site}/`, email: ' ana@example.com ' }, 'atlassian-token')

    // Assert
    expect(check).toEqual({
      kind: 'connected',
      account: { url: site, email: 'ana@example.com' },
      user: { username: 'Ana Souza', name: 'Ana Souza' },
    })
    expect(seen).toEqual([
      { account: { url: site, email: 'ana@example.com' }, token: 'atlassian-token' },
    ])
  })

  it('should check the site root when a board link is pasted as the address', async () => {
    // Arrange
    const { entry } = jira()
    const url = `${site}/jira/software/projects/ACME/boards/1?selectedIssue=ACME-1`

    // Act
    const check = await checksOf([entry])
      .get('jira')
      ?.verify({ url, email: 'ana@example.com' }, 'atlassian-token')

    // Assert
    expect(check).toMatchObject({ kind: 'connected', account: { url: site } })
  })

  it('should report the code with the site when Jira refuses the credentials', async () => {
    // Arrange
    const { entry } = jira(false)

    // Act
    const check = await checksOf([entry])
      .get('jira')
      ?.verify({ url: site, email: 'ana@example.com' }, 'wrong')

    // Assert
    expect(check).toEqual({ kind: 'error', url: site, code: 'DCK-JRA-001' })
  })

  it.each([
    ['plain http to another machine', 'http://acme.atlassian.net'],
    ['no scheme', 'acme.atlassian.net'],
    ['a user in the address', 'https://ana:pw@acme.atlassian.net'],
  ])('should refuse the address without calling Jira when it has %s', async (_label, url) => {
    // Arrange
    const { entry, seen } = jira()

    // Act
    const check = await checksOf([entry])
      .get('jira')
      ?.verify({ url, email: 'ana@example.com' }, 'atlassian-token')

    // Assert
    expect(check).toEqual({ kind: 'error', url: undefined, code: 'DCK-JRA-007' })
    expect(seen).toEqual([])
  })

  it.each([
    ['empty', ''],
    ['missing', undefined],
    ['not an address', 'ana'],
  ])('should refuse the e-mail without calling Jira when it is %s', async (_label, email) => {
    // Arrange
    const { entry, seen } = jira()

    // Act
    const check = await checksOf([entry])
      .get('jira')
      ?.verify({ url: site, email }, 'atlassian-token')

    // Assert
    expect(check).toEqual({ kind: 'error', url: undefined, code: 'DCK-JRA-008' })
    expect(seen).toEqual([])
  })

  it('should accept plain http on the local machine when verifying', async () => {
    // Arrange
    const { entry } = jira()

    // Act
    const check = await checksOf([entry])
      .get('jira')
      ?.verify({ url: 'http://localhost:8080', email: 'ana@example.com' }, 'atlassian-token')

    // Assert
    expect(check?.kind).toBe('connected')
  })
})

describe('status', () => {
  it('should be none when the account has no token stored', async () => {
    // Arrange
    const { entry, seen } = codeReview(GITLAB_ENTRY)

    // Act
    const check = await checksOf([entry]).get('gitlab')?.status({ url: gitlab })

    // Assert
    expect(check).toEqual({ kind: 'none' })
    expect(seen).toEqual([])
  })

  it("should check the stored account with its profile's token when both exist", async () => {
    // Arrange
    const { entry, seen } = codeReview(GITLAB_ENTRY)
    const secrets = new MemorySecretStore()
    await secrets.set('gitlab.token', 'token-of-the-installed-app')
    await secrets.set('dev:gitlab.token', 'glpat-x')

    // Act
    const check = await checksOf([entry], { secrets }).get('gitlab')?.status({ url: gitlab })

    // Assert
    expect(check?.kind).toBe('connected')
    expect(seen).toEqual([{ url: gitlab, token: 'glpat-x' }])
  })

  it('should report the code with the address when the stored token stopped working', async () => {
    // Arrange
    const { entry } = jira(false)
    const secrets = new MemorySecretStore()
    await secrets.set('dev:jira.token', 'atlassian-token')

    // Act
    const check = await checksOf([entry], { secrets })
      .get('jira')
      ?.status({ url: site, email: 'ana@example.com' })

    // Assert
    expect(check).toEqual({ kind: 'error', url: site, code: 'DCK-JRA-001' })
  })

  it('should be none without reading the keyring when an issue tracker account has no e-mail', async () => {
    // Arrange
    const { entry, seen } = jira()
    const secrets = new MemorySecretStore()
    await secrets.set('dev:jira.token', 'atlassian-token')

    // Act
    const check = await checksOf([entry], { secrets }).get('jira')?.status({ url: site })

    // Assert
    expect(check).toEqual({ kind: 'none' })
    expect(seen).toEqual([])
  })

  it("should report the keyring's code with the address when the token cannot be read", async () => {
    // Arrange
    const { entry, seen } = codeReview(GITLAB_ENTRY)
    const secrets: SecretStore = {
      get: async (): Promise<Result<string | undefined, ErrorBody>> =>
        fail(errorBody('DCK-SEC-001', 'secret-tool missing')),
      set: async () => ok(undefined),
      delete: async () => ok(undefined),
    }

    // Act
    const check = await checksOf([entry], { secrets }).get('gitlab')?.status({ url: gitlab })

    // Assert
    expect(check).toEqual({ kind: 'error', url: gitlab, code: 'DCK-SEC-001' })
    expect(seen).toEqual([])
  })
})

describe('what the logs carry', () => {
  it('should keep the token and the e-mail out of the logs when a check succeeds, fails or is refused', async () => {
    // Arrange
    const { logger, logged } = recordingLogger()
    const good = checksOf([jira().entry], { logger }).get('jira')
    const bad = checksOf([jira(false).entry], { logger }).get('jira')

    // Act
    await good?.verify({ url: site, email: 'ana@example.com' }, 'atlassian-secret')
    await bad?.verify({ url: site, email: 'ana@example.com' }, 'atlassian-secret')
    await good?.verify({ url: site, email: 'not-an-email' }, 'atlassian-secret')

    // Assert
    expect(logged.length).toBeGreaterThan(0)
    expect(JSON.stringify(logged)).not.toContain('ana@example.com')
    expect(JSON.stringify(logged)).not.toContain('not-an-email')
    expect(JSON.stringify(logged)).not.toContain('atlassian-secret')
  })

  it('should log with the connector id when a check fails and when an account is refused', async () => {
    // Arrange
    const messages: string[] = []
    const record = (message: string) => void messages.push(message)
    const logger: Logger = { info: record, warn: record, error: record }

    // Act
    await checksOf([jira().entry], { logger })
      .get('jira')
      ?.verify({ url: site, email: 'ana@example.com' }, 'token')
    await checksOf([jira(false).entry], { logger })
      .get('jira')
      ?.verify({ url: site, email: 'ana@example.com' }, 'token')
    await checksOf([jira().entry], { logger })
      .get('jira')
      ?.verify({ url: site, email: 'ana' }, 'token')

    // Assert
    expect(messages).toEqual(['jira connection failed', 'jira account refused before checking'])
  })
})
