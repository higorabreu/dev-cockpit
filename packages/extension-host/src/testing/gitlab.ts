import { GITLAB_ENTRY } from '@dck/connectors'
import { type ErrorBody, errorBody, type HttpClient } from '@dck/core'
import type { Dck, FailureKind, Result } from '@dck/extension-api'

// The app's own GitLab client registered through `dck.http` as an installed connector would be, for the
// parity test: the API must carry a real connector across the process boundary unchanged

const KINDS: Readonly<Record<string, FailureKind>> = {
  'DCK-GLB-001': 'unauthorized',
  'DCK-GLB-002': 'forbidden',
  'DCK-GLB-003': 'notFound',
  'DCK-GLB-004': 'rateLimited',
  'DCK-GLB-006': 'invalidResponse',
}

const VIEWS: Readonly<Record<string, 'review' | 'mine'>> = { review: 'review', mine: 'mine' }

function failure<T>(error: ErrorBody): Result<T, { kind: FailureKind; detail: string }> {
  const code = error.data?.code
  return {
    ok: false,
    error: {
      kind: (code === undefined ? undefined : KINDS[code]) ?? 'unavailable',
      detail: error.message,
    },
  }
}

export function activate(dck: Dck) {
  const http: HttpClient = {
    async get(request) {
      const response = await dck.http.get(request)
      return response.ok
        ? response
        : { ok: false, error: errorBody('DCK-GLB-005', response.error.detail) }
    },
  }
  const clientOf = GITLAB_ENTRY.clients({ http, clock: { now: Date.now }, keepLimits: false })
  dck.connectors.register('acme-gitlab', {
    async currentUser(account) {
      const user = await clientOf(account.url, account.token).currentUser()
      if (!user.ok) return failure(user.error)
      return { ok: true, value: { username: user.value.username, name: user.value.name } }
    },
    async items(view, account) {
      const list = VIEWS[view]
      if (list === undefined) return { ok: false, error: { kind: 'notFound', detail: view } }
      const result = await clientOf(account.url, account.token).mergeRequests(list)
      if (!result.ok) return failure(result.error)
      return {
        ok: true,
        value: result.value.map((item) => ({ kind: 'mergeRequest' as const, ...item })),
      }
    },
  })
}
