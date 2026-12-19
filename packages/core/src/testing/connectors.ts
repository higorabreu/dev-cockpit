import type { Connector } from '../connectors/connector.ts'
import { GITHUB_CONNECTOR, GITHUB_EXTENSION } from '../connectors/github.ts'
import { GITLAB_CONNECTOR, GITLAB_EXTENSION } from '../connectors/gitlab.ts'
import { JIRA_CONNECTOR, JIRA_EXTENSION } from '../connectors/jira.ts'
import type { BuiltInConnector } from '../extensions/built-in.ts'

// The declarations the registry in `@dck/connectors` ships, for the tests of the core and the window
export const BUILT_IN_CONNECTOR_DECLARATIONS: readonly BuiltInConnector[] = [
  { extension: GITHUB_EXTENSION, connector: GITHUB_CONNECTOR },
  { extension: GITLAB_EXTENSION, connector: GITLAB_CONNECTOR },
  { extension: JIRA_EXTENSION, connector: JIRA_CONNECTOR },
]

// A connector no build ships, to show that one added to the registry reaches every consumer
export const TRACKER_CONNECTOR = {
  id: 'tracker',
  name: 'Acme Tracker',
  connection: {
    address: { placeholder: 'https://tracker.example.com' },
    token: { label: 'connections.gitlab.token', hint: 'connections.gitlab.token.hint' },
  },
  views: [
    {
      id: 'tracker-review',
      kind: 'mergeRequest',
      title: 'views.review',
      description: 'views.review.description',
      empty: 'views.empty.review',
    },
  ],
} as const satisfies Connector

export const TRACKER_EXTENSION = {
  id: 'acme.tracker',
  name: 'Acme Tracker',
  description: 'Merge requests from the Acme Tracker',
}
