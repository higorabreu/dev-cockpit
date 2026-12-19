import { describe, expect, it } from 'vitest'
import type { Connector } from './connector.ts'
import { GITHUB_CONNECTOR } from './github.ts'
import { GITLAB_CONNECTOR } from './gitlab.ts'
import { ticketLink } from './issue-link.ts'
import { JIRA_CONNECTOR } from './jira.ts'

const tracker: Connector = {
  ...JIRA_CONNECTOR,
  id: 'tracker',
  name: 'Acme Tracker',
  views: [{ ...JIRA_CONNECTOR.views[0], id: 'tracker-tasks' }],
  issueLink: { path: '/issues/{key}/view', tip: 'connections.jira.ticketTip' },
}

const accounts = (sites: Record<string, string>, projects: Record<string, readonly string[]>) => ({
  site: (id: string) => sites[id],
  projects: (id: string) => new Set(projects[id] ?? []),
})

describe('ticketLink', () => {
  const jira = accounts({ jira: 'https://acme.atlassian.net' }, { jira: ['ACME'] })

  it('should link the key to its page on the site when its project is one of the user tasks', () => {
    const link = ticketLink([JIRA_CONNECTOR], 'feature/ACME-42-login', jira)

    expect(link).toEqual({
      key: 'ACME-42',
      url: 'https://acme.atlassian.net/browse/ACME-42',
      tip: 'connections.jira.ticketTip',
    })
  })

  it('should give no link when the connector has no site', () => {
    expect(ticketLink([JIRA_CONNECTOR], 'feature/ACME-42', accounts({}, { jira: ['ACME'] }))).toBe(
      undefined,
    )
  })

  it('should give no link when the key is from a project the user has no task in', () => {
    expect(ticketLink([JIRA_CONNECTOR], 'feature/NTF-42', jira)).toBeUndefined()
  })

  it('should give no link when the connector that declares the page is not listed', () => {
    expect(
      ticketLink([GITHUB_CONNECTOR, GITLAB_CONNECTOR], 'feature/ACME-42', jira),
    ).toBeUndefined()
  })

  it('should link from the root of the host when the stored address has a path', () => {
    const site = accounts({ jira: 'https://acme.atlassian.net/jira/boards/1' }, { jira: ['ACME'] })

    expect(ticketLink([JIRA_CONNECTOR], 'ACME-7', site)?.url).toBe(
      'https://acme.atlassian.net/browse/ACME-7',
    )
  })

  it('should give no link when the stored address is not safe to open', () => {
    const site = accounts({ jira: 'http://acme.atlassian.net' }, { jira: ['ACME'] })

    expect(ticketLink([JIRA_CONNECTOR], 'ACME-7', site)).toBeUndefined()
  })

  it('should take the declared path of the first connector that matches when several declare one', () => {
    const both = accounts(
      { jira: 'https://acme.atlassian.net', tracker: 'https://tracker.example.com' },
      { jira: ['ACME'], tracker: ['ACME', 'OPS'] },
    )

    expect(ticketLink([tracker, JIRA_CONNECTOR], 'ACME-7', both)?.url).toBe(
      'https://tracker.example.com/issues/ACME-7/view',
    )
    expect(ticketLink([JIRA_CONNECTOR, tracker], 'OPS-3', both)?.url).toBe(
      'https://tracker.example.com/issues/OPS-3/view',
    )
  })
})
