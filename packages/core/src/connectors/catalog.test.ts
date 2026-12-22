import { describe, expect, it } from 'vitest'
import { type Approvals, approve, provenanceOf } from '../extension-host/approval.ts'
import type { ExtensionCandidate } from '../extensions/load.ts'
import {
  BUILT_IN_CONNECTOR_DECLARATIONS,
  TRACKER_CONNECTOR,
  TRACKER_EXTENSION,
} from '../testing/connectors.ts'
import { connectedFirst, connectorCatalog, connectorOfView } from './catalog.ts'
import { GITHUB_CONNECTOR } from './github.ts'
import { GITLAB_CONNECTOR } from './gitlab.ts'
import { JIRA_CONNECTOR } from './jira.ts'

const catalog = (disabled: string[]) =>
  connectorCatalog({
    appVersion: '0.3.0',
    connectors: BUILT_IN_CONNECTOR_DECLARATIONS,
    disabled: new Set(disabled),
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
    expect(result.disabled).toEqual([
      { extension: 'dck.github', id: 'github', name: 'GitHub' },
      { extension: 'dck.gitlab', id: 'gitlab', name: 'GitLab' },
      { extension: 'dck.jira', id: 'jira', name: 'Jira' },
    ])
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
})

describe('connectorCatalog with a connector added to the registry', () => {
  it('should offer the added connector, ordered by its extension id, when the registry lists it', () => {
    const tracker = { extension: TRACKER_EXTENSION, connector: TRACKER_CONNECTOR }

    const result = connectorCatalog({
      appVersion: '0.3.0',
      connectors: [...BUILT_IN_CONNECTOR_DECLARATIONS, tracker],
      disabled: new Set(),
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

describe('connectorCatalog with an installed code extension', () => {
  const LOCATION = '/home/ana/.config/dev-cockpit/extensions/acme.tracker'
  const RECORD = { kind: 'folder', path: '/home/ana/src/acme-tracker' }
  const tracker = { ...TRACKER_CONNECTOR, id: 'acme-tracker' }
  const candidate = (permissions: readonly string[] = ['connection']): ExtensionCandidate => ({
    source: 'installed',
    location: LOCATION,
    record: RECORD,
    manifest: {
      id: 'acme.tracker',
      name: 'Acme Tracker',
      version: '1.0.0',
      apiVersion: 1,
      engines: { dck: '>=0.3.0' },
      main: 'extension.mjs',
      permissions: { network: permissions },
      contributes: { connectors: [tracker] },
    },
  })
  const approved = approve(
    {},
    'acme.tracker',
    {
      version: '1.0.0',
      main: true,
      permissions: { network: ['connection'] },
      provenance: provenanceOf(RECORD, LOCATION),
    },
    '2026-12-01T10:00:00.000Z',
  )
  const installedCatalog = (
    options: { approvals?: Approvals; disabled?: string[]; candidate?: ExtensionCandidate } = {},
  ) =>
    connectorCatalog({
      appVersion: '0.3.0',
      connectors: BUILT_IN_CONNECTOR_DECLARATIONS,
      disabled: new Set(options.disabled ?? []),
      installed: [options.candidate ?? candidate()],
      approvals: options.approvals ?? approved,
    })

  it('should offer its connector after the built-in ones and name its extension when it is approved', () => {
    const result = installedCatalog()

    expect(result.ready.map(({ id }) => id)).toEqual(['github', 'gitlab', 'jira', 'acme-tracker'])
    expect([...result.installed]).toEqual([['acme-tracker', 'acme.tracker']])
  })

  it('should leave its connector out when the extension is not approved', () => {
    const result = installedCatalog({ approvals: {} })

    expect(result.ready.map(({ id }) => id)).toEqual(['github', 'gitlab', 'jira'])
    expect(result.installed.size).toBe(0)
  })

  it('should leave its connector out when an update asks for more than was approved', () => {
    const result = installedCatalog({ candidate: candidate(['connection', 'api.example.com']) })

    expect(result.installed.size).toBe(0)
  })

  it('should list its connector as disabled only when it is approved', () => {
    const approvedResult = installedCatalog({ disabled: ['acme.tracker'] })
    const unapproved = installedCatalog({ disabled: ['acme.tracker'], approvals: {} })

    expect(approvedResult.disabled).toEqual([
      { extension: 'acme.tracker', id: 'acme-tracker', name: 'Acme Tracker' },
    ])
    expect([...approvedResult.installed]).toEqual([['acme-tracker', 'acme.tracker']])
    expect(unapproved.disabled).toEqual([])
    expect(unapproved.installed.size).toBe(0)
  })

  it('should not read a connector from a repository folder when one declares it', () => {
    const repository = { ...candidate(), source: 'repository' as const }

    expect(installedCatalog({ candidate: repository }).installed.size).toBe(0)
  })
})

describe('connectorCatalog with two installed extensions that declare one connector id', () => {
  const tracker = { ...TRACKER_CONNECTOR, id: 'acme-tracker' }
  const RECORD = { kind: 'folder', path: '/home/ana/src/acme-tracker' }
  const locationOf = (id: string) => `/home/ana/.config/dev-cockpit/extensions/${id}`
  const named = (id: string): ExtensionCandidate => ({
    source: 'installed',
    location: locationOf(id),
    record: RECORD,
    manifest: {
      id,
      name: id,
      version: '1.0.0',
      apiVersion: 1,
      engines: { dck: '>=0.3.0' },
      main: 'extension.mjs',
      permissions: { network: ['connection'] },
      contributes: { connectors: [tracker] },
    },
  })
  const approvalOf = (approvals: Approvals, id: string) =>
    approve(
      approvals,
      id,
      {
        version: '1.0.0',
        main: true,
        permissions: { network: ['connection'] },
        provenance: provenanceOf(RECORD, locationOf(id)),
      },
      '2026-12-01T10:00:00.000Z',
    )
  const twoCatalog = (options: { approved: string[]; disabled?: string[] }) =>
    connectorCatalog({
      appVersion: '0.3.0',
      connectors: BUILT_IN_CONNECTOR_DECLARATIONS,
      disabled: new Set(options.disabled ?? []),
      installed: [named('acme.alpha'), named('acme.beta')],
      approvals: options.approved.reduce(approvalOf, {}),
    })

  it('should keep the id with the disabled one rather than hand it to the other when the first is disabled', () => {
    const result = twoCatalog({ approved: ['acme.alpha', 'acme.beta'], disabled: ['acme.alpha'] })

    expect(result.ready.map(({ id }) => id)).toEqual(['github', 'gitlab', 'jira'])
    expect([...result.installed]).toEqual([['acme-tracker', 'acme.alpha']])
  })

  it('should give the id to the approved one when the other is not approved', () => {
    const result = twoCatalog({ approved: ['acme.beta'] })

    expect(result.ready.map(({ id }) => id)).toEqual(['github', 'gitlab', 'jira', 'acme-tracker'])
    expect([...result.installed]).toEqual([['acme-tracker', 'acme.beta']])
  })
})
