import { describe, expect, it } from 'vitest'
import {
  BUILT_IN_CONNECTOR_DECLARATIONS,
  TRACKER_CONNECTOR,
  TRACKER_EXTENSION,
} from '../testing/connectors.ts'
import { connectedFirst, connectorCatalog, connectorOfView } from './catalog.ts'
import { GITHUB_CONNECTOR } from './github.ts'
import { GITLAB_CONNECTOR } from './gitlab.ts'
import { JIRA_CONNECTOR } from './jira.ts'

const catalog = (disabled: string[], implemented: string[] = ['github', 'gitlab', 'jira']) =>
  connectorCatalog({
    appVersion: '0.3.0',
    connectors: BUILT_IN_CONNECTOR_DECLARATIONS,
    disabled: new Set(disabled),
    implemented: new Set(implemented),
  })

describe('connectorCatalog', () => {
  it('should offer GitHub, GitLab and Jira in their order when nothing is disabled', () => {
    expect(catalog([]).ready.map((connector) => connector.id)).toEqual(['github', 'gitlab', 'jira'])
  })

  it('should offer only GitHub and Jira when GitLab is disabled', () => {
    const result = catalog(['dck.gitlab'])

    expect(result.ready).toEqual([GITHUB_CONNECTOR, JIRA_CONNECTOR])
    expect(result.disabled).toEqual([{ extension: 'dck.gitlab', id: 'gitlab', name: 'GitLab' }])
  })

  it('should leave GitLab out and list it as disabled when its extension is disabled', () => {
    const result = catalog(['dck.github', 'dck.gitlab', 'dck.jira'])

    expect(result.ready).toEqual([])
    expect(result.missing).toEqual([])
    expect(result.disabled).toEqual([
      { extension: 'dck.github', id: 'github', name: 'GitHub' },
      { extension: 'dck.gitlab', id: 'gitlab', name: 'GitLab' },
      { extension: 'dck.jira', id: 'jira', name: 'Jira' },
    ])
  })

  it('should not offer to enable a disabled connector the process has no code for', () => {
    expect(catalog(['dck.gitlab'], []).disabled).toEqual([])
  })

  it('should offer GitLab again when its extension is enabled after being disabled', () => {
    const before = catalog(['dck.gitlab'])

    const after = catalog([])

    expect(before.ready).toEqual([GITHUB_CONNECTOR, JIRA_CONNECTOR])
    expect(after.ready).toEqual([GITHUB_CONNECTOR, GITLAB_CONNECTOR, JIRA_CONNECTOR])
  })

  it('should keep GitLab when another extension is disabled', () => {
    expect(catalog(['dck.built-in']).ready).toEqual([
      GITHUB_CONNECTOR,
      GITLAB_CONNECTOR,
      JIRA_CONNECTOR,
    ])
  })

  it('should report a declared connector and leave it out when the process has no code for it', () => {
    const result = catalog([], [])

    expect(result.ready).toEqual([])
    expect(result.missing.map((connector) => connector.id)).toEqual(['github', 'gitlab', 'jira'])
  })
})

describe('connectorCatalog with a connector added to the registry', () => {
  it('should offer the added connector, ordered by its extension id, when the registry lists it', () => {
    const tracker = { extension: TRACKER_EXTENSION, connector: TRACKER_CONNECTOR }

    const result = connectorCatalog({
      appVersion: '0.3.0',
      connectors: [...BUILT_IN_CONNECTOR_DECLARATIONS, tracker],
      disabled: new Set(),
      implemented: new Set(['github', 'gitlab', 'jira', 'tracker']),
    })

    expect(result.ready.map((connector) => connector.id)).toEqual([
      'tracker',
      'github',
      'gitlab',
      'jira',
    ])
  })
})

describe('connectorOfView', () => {
  it('should find the connector that declared the view when it is listed', () => {
    expect(connectorOfView([GITLAB_CONNECTOR], 'mine')?.id).toBe('gitlab')
  })

  it('should find nothing when no listed connector declares the view', () => {
    expect(connectorOfView([GITLAB_CONNECTOR], 'tasks')).toBeUndefined()
  })

  it('should find Jira for the tasks view when both connectors are listed', () => {
    expect(connectorOfView([GITLAB_CONNECTOR, JIRA_CONNECTOR], 'tasks')?.id).toBe('jira')
  })

  it('should tell the GitHub review view from the GitLab one when both are listed', () => {
    const listed = [GITHUB_CONNECTOR, GITLAB_CONNECTOR]

    expect(connectorOfView(listed, 'github-review')?.id).toBe('github')
    expect(connectorOfView(listed, 'review')?.id).toBe('gitlab')
  })
})

describe('connectedFirst', () => {
  const ids = (list: readonly { id: string }[]) => list.map((connector) => connector.id)
  const all = [GITHUB_CONNECTOR, GITLAB_CONNECTOR, JIRA_CONNECTOR]

  it('should put GitLab above GitHub when only GitLab has an account', () => {
    expect(ids(connectedFirst(all, (id) => id === 'gitlab'))).toEqual(['gitlab', 'github', 'jira'])
  })

  it('should keep the given order inside each group when several have an account', () => {
    const connected = new Set(['jira', 'github'])

    expect(ids(connectedFirst(all, (id) => connected.has(id)))).toEqual([
      'github',
      'jira',
      'gitlab',
    ])
  })

  it('should keep the given order when none has an account', () => {
    expect(ids(connectedFirst(all, () => false))).toEqual(['github', 'gitlab', 'jira'])
  })
})
