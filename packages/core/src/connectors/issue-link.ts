import { parseSiteRoot } from '../connections/url.ts'
import type { ConnectorText } from '../extension-host/texts.ts'
import { ticketFromBranch } from '../git/status.ts'
import type { Connector } from './connector.ts'

export interface TicketLink {
  readonly key: string
  readonly url: string
  // The connector's text offering to open it, with `{key}`
  readonly tip: ConnectorText
}

export interface TicketLinkSource {
  // The address of the connector's account, when it has one
  site(connector: string): string | undefined
  // The projects of the issues the connector already gave the user
  projects(connector: string): ReadonlySet<string>
}

// The branch's issue on the user's own site, from the first connector that declares an issue page and
// gave the user an issue of that project
export function ticketLink(
  connectors: readonly Connector[],
  branch: string | undefined,
  source: TicketLinkSource,
): TicketLink | undefined {
  for (const connector of connectors) {
    if (connector.issueLink === undefined) continue
    const site = source.site(connector.id)
    const root = site && parseSiteRoot(site)
    const key = root ? ticketFromBranch(branch, source.projects(connector.id)) : undefined
    if (!root || !key) continue
    const { path, tip } = connector.issueLink
    return { key, url: `${root}${path.replace('{key}', () => key)}`, tip }
  }
  return undefined
}
