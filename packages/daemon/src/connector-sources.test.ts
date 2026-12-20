import {
  BUILT_IN_CONNECTORS,
  type CodeReviewEntry,
  GITHUB_ENTRY,
  type IssueTrackerAccount,
  type IssueTrackerEntry,
  JIRA_ENTRY,
} from '@dck/connectors'
import {
  type CodeReviewSource,
  type ConnectorAccount,
  errorBody,
  fail,
  type IssueSummary,
  type IssueTrackerSource,
  type MergeRequestSummary,
  type MergeRequestView,
  ok,
} from '@dck/core'
import { FakeClock } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import { builtInConnectors, type DaemonConnector } from './connector-sources.ts'

const context = {
  http: { get: async () => fail(errorBody('DCK-NET-001', 'offline')) },
  clock: new FakeClock(1_000),
  keepLimits: true,
}

const pullRequest: MergeRequestSummary = {
  id: 'acme/backend#12',
  number: 12,
  title: 'Add rate limiting',
  url: 'https://github.example.com/acme/backend/pull/12',
  project: 'acme/backend',
  author: 'bruno',
  sourceBranch: 'feat/limits',
  targetBranch: 'main',
  draft: false,
  updatedAt: '2026-11-10T10:00:00Z',
  hasConflicts: false,
  openDiscussions: false,
  pipeline: 'success',
  referenceMark: '#',
}

const task: IssueSummary = {
  id: '10001',
  key: 'ACME-1',
  summary: 'Add rate limiting',
  url: 'https://acme.example.com/browse/ACME-1',
  project: 'ACME',
  type: 'Story',
  status: 'In Progress',
  statusCategory: 'progress',
  updatedAt: '2026-11-10T10:00:00.000Z',
}

const only = (connectors: readonly DaemonConnector[]): DaemonConnector => {
  const [found] = connectors
  if (!found) throw new Error('invariant: one connector expected')
  return found
}

// GitHub's own rules and lists, with its client faked; `seen` records each client and `asked` each list
function github(failing = false) {
  const seen: { url: string; token: string }[] = []
  const asked: MergeRequestView[] = []
  const client: CodeReviewSource = {
    currentUser: async () =>
      failing
        ? fail(errorBody('DCK-GHB-001', 'HTTP 401'))
        : ok({ id: '7', username: 'ana', name: 'Ana Souza' }),
    mergeRequests: async (view) => {
      asked.push(view)
      return failing ? fail(errorBody('DCK-GHB-004', 'HTTP 429')) : ok([pullRequest])
    },
  }
  const entry: CodeReviewEntry = {
    ...GITHUB_ENTRY,
    clients: () => (url, token) => {
      seen.push({ url, token })
      return client
    },
  }
  return { connector: only(builtInConnectors([entry], context)), seen, asked }
}

// Jira's own rules, with its client faked; `seen` records each client
function jira(failing = false) {
  const seen: { account: IssueTrackerAccount; token: string }[] = []
  const client: IssueTrackerSource = {
    currentUser: async () =>
      failing
        ? fail(errorBody('DCK-JRA-001', 'HTTP 401'))
        : ok({ id: '5b10a2844c20165700ede21g', name: 'Ana Souza' }),
    assignedIssues: async () => (failing ? fail(errorBody('DCK-JRA-001', 'HTTP 401')) : ok([task])),
  }
  const entry: IssueTrackerEntry = {
    ...JIRA_ENTRY,
    clients: () => (account, token) => {
      seen.push({ account, token })
      return client
    },
  }
  return { connector: only(builtInConnectors([entry], context)), seen }
}

const githubAccount: ConnectorAccount = { url: 'https://github.example.com', token: 'gh-token' }
const jiraAccount: ConnectorAccount = {
  url: 'https://acme.example.com',
  email: 'ana@example.com',
  token: 'jira-token',
}

describe('builtInConnectors', () => {
  it('should keep the order, the declarations and the cache files of the registry when it wraps the built-in list', () => {
    // Act
    const connectors = builtInConnectors(BUILT_IN_CONNECTORS, context)

    // Assert
    expect(connectors.map(({ connector, cacheFile }) => [connector, cacheFile])).toEqual(
      BUILT_IN_CONNECTORS.map(({ connector, cacheFile }) => [connector, cacheFile]),
    )
    expect(connectors.map(({ cacheFile }) => cacheFile)).toEqual([
      'github-views-cache.json',
      'views-cache.json',
      'jira-views-cache.json',
    ])
  })

  it.each([
    ['github', { url: 'not an address' }, 'DCK-GHB-007'],
    ['gitlab', { url: 'not an address' }, 'DCK-GLB-007'],
    ['jira', { url: 'not an address', email: 'ana@example.com' }, 'DCK-JRA-007'],
    ['jira', { url: 'https://acme.example.com', email: 'ana' }, 'DCK-JRA-008'],
  ])(
    'should refuse the account of %s with its own code when a field cannot be used',
    (id, fields, code) => {
      // Arrange
      const connector = builtInConnectors(BUILT_IN_CONNECTORS, context).find(
        (found) => found.connector.id === id,
      )

      // Act
      const parsed = connector?.parse(fields)

      // Assert
      expect(parsed).toBe(code)
    },
  )

  it('should treat a stored issue tracker account without an e-mail as not connected', () => {
    // Arrange
    const { connector } = jira()

    // Act
    const complete = [
      connector.complete({ url: 'https://acme.example.com' }),
      connector.complete({ url: 'https://acme.example.com', email: 'ana@example.com' }),
    ]

    // Assert
    expect(complete).toEqual([false, true])
  })
})

describe('a code review source', () => {
  it('should ask for the list the view stands for and give merge request items', async () => {
    // Arrange
    const { connector, seen, asked } = github()

    // Act
    const result = await connector.source.items('github-mine', githubAccount)

    // Assert
    expect(seen).toEqual([{ url: 'https://github.example.com', token: 'gh-token' }])
    expect(asked).toEqual(['mine'])
    expect(result).toEqual({ ok: true, value: [{ kind: 'mergeRequest', ...pullRequest }] })
  })

  it('should pass the failure on when the service refuses', async () => {
    // Arrange
    const { connector } = github(true)

    // Act
    const result = await connector.source.items('github-review', githubAccount)

    // Assert
    expect(!result.ok && result.error.data?.code).toBe('DCK-GHB-004')
  })

  it.each(['review', 'toString'])(
    'should refuse %s without asking the service when it is not one of the views',
    async (view) => {
      // Arrange
      const { connector, asked } = github()

      // Act
      const result = await connector.source.items(view, githubAccount)

      // Assert
      expect(!result.ok && result.error.data?.code).toBe('DCK-IPC-003')
      expect(asked).toEqual([])
    },
  )

  it('should give the username and the name when the service accepts the token', async () => {
    // Arrange
    const { connector } = github()

    // Act
    const user = await connector.source.currentUser(githubAccount)

    // Assert
    expect(user).toEqual({ ok: true, value: { username: 'ana', name: 'Ana Souza' } })
  })

  it('should pass the failure on when the service rejects the token', async () => {
    // Arrange
    const { connector } = github(true)

    // Act
    const user = await connector.source.currentUser(githubAccount)

    // Assert
    expect(!user.ok && user.error.data?.code).toBe('DCK-GHB-001')
  })
})

describe('an issue tracker source', () => {
  it('should list the assigned issues as issue items for the account and its e-mail', async () => {
    // Arrange
    const { connector, seen } = jira()

    // Act
    const result = await connector.source.items('tasks', jiraAccount)

    // Assert
    expect(seen).toEqual([
      {
        account: { url: 'https://acme.example.com', email: 'ana@example.com' },
        token: 'jira-token',
      },
    ])
    expect(result).toEqual({ ok: true, value: [{ kind: 'issue', ...task }] })
  })

  it('should pass the failure on when the tracker refuses', async () => {
    // Arrange
    const { connector } = jira(true)

    // Act
    const result = await connector.source.items('tasks', jiraAccount)

    // Assert
    expect(!result.ok && result.error.data?.code).toBe('DCK-JRA-001')
  })

  it('should refuse a view the connector does not declare', async () => {
    // Arrange
    const { connector, seen } = jira()

    // Act
    const result = await connector.source.items('review', jiraAccount)

    // Assert
    expect(!result.ok && result.error.data?.code).toBe('DCK-IPC-003')
    expect(seen).toEqual([])
  })

  it('should give the display name with no username when the tracker accepts the token', async () => {
    // Arrange
    const { connector } = jira()

    // Act
    const user = await connector.source.currentUser(jiraAccount)

    // Assert
    expect(user).toEqual({ ok: true, value: { name: 'Ana Souza' } })
  })
})
