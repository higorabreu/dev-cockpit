import { z } from 'zod'
import { parseSiteRoot } from '../connections/url.ts'
import { LIMITS } from '../settings/settings.ts'
import type { Connector } from './connector.ts'

export const JIRA_CONNECTOR = {
  id: 'jira',
  name: 'Jira',
  connection: {
    address: { placeholder: 'https://acme.atlassian.net' },
    email: { placeholder: 'ana@example.com' },
    token: { label: 'connections.jira.token', hint: 'connections.jira.token.hint' },
  },
  views: [
    {
      id: 'tasks',
      kind: 'issue',
      title: 'views.tasks',
      description: 'views.tasks.description',
      empty: 'views.empty.tasks',
    },
  ],
  issueLink: { path: '/browse/{key}', tip: 'connections.jira.ticketTip' },
} as const satisfies Connector

export const JIRA_EXTENSION = {
  id: 'dck.jira',
  name: 'Jira',
  description: 'The open Jira Cloud issues assigned to you',
}

// A Jira Cloud site lives at the root of its address, so a pasted board or issue link still finds it
export const parseJiraSiteUrl = parseSiteRoot

const emailSchema = z.string().trim().max(LIMITS.email.max).pipe(z.email())

// The e-mail of the Atlassian account, the user half of Basic authentication
export function parseAccountEmail(input: string): string | undefined {
  const parsed = emailSchema.safeParse(input)
  return parsed.success ? parsed.data : undefined
}
