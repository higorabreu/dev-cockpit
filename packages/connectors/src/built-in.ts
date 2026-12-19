import { createGitHubClient, createRateGate, type RateGate } from '@dck/adapter-github'
import { createGitLabClient } from '@dck/adapter-gitlab'
import { createJiraClient } from '@dck/adapter-jira'
import {
  GITHUB_CONNECTOR,
  GITHUB_EXTENSION,
  GITLAB_CONNECTOR,
  GITLAB_EXTENSION,
  JIRA_CONNECTOR,
  JIRA_EXTENSION,
  parseAccountEmail,
  parseGitHubUrl,
  parseJiraSiteUrl,
  parseServerUrl,
} from '@dck/core'
import type { CodeReviewEntry, ConnectorEntry, IssueTrackerEntry } from './implementation.ts'

export const GITHUB_ENTRY: CodeReviewEntry = {
  kind: 'codeReview',
  extension: GITHUB_EXTENSION,
  connector: GITHUB_CONNECTOR,
  cacheFile: 'github-views-cache.json',
  parseAddress: parseGitHubUrl,
  invalidAddress: 'DCK-GHB-007',
  lists: { 'github-review': 'review', 'github-mine': 'mine' },
  clients({ http, clock, keepLimits }) {
    const gates = new Map<string, RateGate>()
    const gateOf = (url: string) => {
      if (!keepLimits) return undefined
      const found = gates.get(url) ?? createRateGate(clock)
      gates.set(url, found)
      return found
    }
    return (url, token) => createGitHubClient({ http, baseUrl: url, token, gate: gateOf(url) })
  },
}

export const GITLAB_ENTRY: CodeReviewEntry = {
  kind: 'codeReview',
  extension: GITLAB_EXTENSION,
  connector: GITLAB_CONNECTOR,
  // The name from before connectors, so a stored list still shows on the first open
  cacheFile: 'views-cache.json',
  parseAddress: parseServerUrl,
  invalidAddress: 'DCK-GLB-007',
  lists: { review: 'review', mine: 'mine' },
  clients:
    ({ http }) =>
    (url, token) =>
      createGitLabClient({ http, baseUrl: url, token }),
}

export const JIRA_ENTRY: IssueTrackerEntry = {
  kind: 'issueTracker',
  extension: JIRA_EXTENSION,
  connector: JIRA_CONNECTOR,
  cacheFile: 'jira-views-cache.json',
  parseAddress: parseJiraSiteUrl,
  invalidAddress: 'DCK-JRA-007',
  parseEmail: parseAccountEmail,
  invalidEmail: 'DCK-JRA-008',
  clients:
    ({ http }) =>
    ({ url, email }, token) =>
      createJiraClient({ http, baseUrl: url, email, token }),
}

// The one list of connectors the app ships; adding one here is all the wiring it needs
export const BUILT_IN_CONNECTORS: readonly ConnectorEntry[] = [
  GITHUB_ENTRY,
  GITLAB_ENTRY,
  JIRA_ENTRY,
]
