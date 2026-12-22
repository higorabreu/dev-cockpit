// Acme Tracker: an example Dev Cockpit extension with code. It lists the open issues assigned to the
// user from a tracker's JSON API. The cockpit hands `activate` everything it may use, so this file imports
// nothing; an extension with dependencies bundles them into its main file. The types of `dck` and of
// each answer are in @dck/extension-api (packages/extension-api in the repository).

const TIMEOUT_MS = 10_000
// The cockpit takes at most 1000 items per view
const ITEMS_MAX = 1000

const failure = (kind, detail) => ({ ok: false, error: detail ? { kind, detail } : { kind } })

// The service's answer to a status, as the cockpit names the failure kinds
function failureOf(status) {
  if (status === 401) return failure('unauthorized', 'HTTP 401')
  if (status === 403) return failure('forbidden', 'HTTP 403')
  if (status === 404) return failure('notFound', 'HTTP 404')
  if (status === 429) return failure('rateLimited', 'HTTP 429')
  if (status >= 500) return failure('unavailable', `HTTP ${status}`)
  return failure('invalidResponse', `HTTP ${status}`)
}

async function getJson(dck, account, path, signal) {
  const response = await dck.http.get({
    url: `${account.url}${path}`,
    headers: { authorization: `Bearer ${account.token}`, accept: 'application/json' },
    timeoutMs: TIMEOUT_MS,
    signal,
  })
  if (!response.ok) return response
  const { status, body } = response.value
  if (status !== 200) return failureOf(status)
  try {
    return { ok: true, value: JSON.parse(body) }
  } catch {
    return failure('invalidResponse', 'the body is not JSON')
  }
}

const isText = (value) => typeof value === 'string' && value.length > 0

// One issue of the service as the cockpit draws it; undefined when a field is missing
function issueOf(account, issue) {
  if (!isText(issue?.key) || !isText(issue.title) || !isText(issue.status)) return undefined
  return {
    kind: 'issue',
    id: String(issue.id ?? issue.key),
    key: issue.key,
    summary: issue.title,
    url: `${account.url}/issues/${encodeURIComponent(issue.key)}`,
    project: isText(issue.project) ? issue.project : issue.key.split('-')[0],
    type: isText(issue.type) ? issue.type : 'Issue',
    status: issue.status,
    statusCategory: issue.started === true ? 'progress' : 'todo',
    updatedAt: isText(issue.updatedAt) ? issue.updatedAt : new Date(0).toISOString(),
  }
}

export function activate(dck) {
  dck.connectors.register('acme-tracker', {
    async currentUser(account, signal) {
      const me = await getJson(dck, account, '/api/me', signal)
      if (!me.ok) return me
      if (!isText(me.value?.name)) return failure('invalidResponse', 'no name in /api/me')
      return {
        ok: true,
        value: isText(me.value.username)
          ? { username: me.value.username, name: me.value.name }
          : { name: me.value.name },
      }
    },
    async items(view, account, signal) {
      if (view !== 'acme-issues') return failure('notFound', `no view ${view}`)
      const found = await getJson(dck, account, '/api/issues?assignee=me&state=open', signal)
      if (!found.ok) return found
      if (!Array.isArray(found.value))
        return failure('invalidResponse', 'the issues are not a list')
      const issues = found.value.slice(0, ITEMS_MAX).map((issue) => issueOf(account, issue))
      const skipped = issues.filter((issue) => issue === undefined).length
      if (skipped > 0) dck.log.warn('issues left out, a field is missing', { count: skipped })
      return { ok: true, value: issues.filter((issue) => issue !== undefined) }
    },
  })
}
