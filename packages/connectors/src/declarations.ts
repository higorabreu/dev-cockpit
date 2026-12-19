import {
  type BuiltInConnector,
  GITHUB_CONNECTOR,
  GITHUB_EXTENSION,
  GITLAB_CONNECTOR,
  GITLAB_EXTENSION,
  JIRA_CONNECTOR,
  JIRA_EXTENSION,
} from '@dck/core'

// What a process that runs no connector code needs (the window, `dck ext`): each connector's extension and
// declaration, without the clients, so it bundles no adapter (D112)
export const GITHUB_DECLARATION: BuiltInConnector = {
  extension: GITHUB_EXTENSION,
  connector: GITHUB_CONNECTOR,
}

export const GITLAB_DECLARATION: BuiltInConnector = {
  extension: GITLAB_EXTENSION,
  connector: GITLAB_CONNECTOR,
}

export const JIRA_DECLARATION: BuiltInConnector = {
  extension: JIRA_EXTENSION,
  connector: JIRA_CONNECTOR,
}

// In the order of the registry, which a test keeps
export const BUILT_IN_DECLARATIONS: readonly BuiltInConnector[] = [
  GITHUB_DECLARATION,
  GITLAB_DECLARATION,
  JIRA_DECLARATION,
]
