// A well behaved extension: its views show what a connector may do, one behavior per view
const task = {
  kind: 'issue',
  id: '91',
  key: 'ACME-12',
  summary: 'Add the login page',
  url: 'https://tracker.example.com/i/ACME-12',
  project: 'ACME',
  type: 'Task',
  status: 'Doing',
  statusCategory: 'progress',
  updatedAt: '2026-12-18T10:00:00.000Z',
}

let log

export function activate(dck) {
  log = dck.log
  dck.log.info('activated', { minor: dck.api.minor })
  dck.connectors.register('acme-tracker', {
    async currentUser(account) {
      return account.token === 'good-token'
        ? { ok: true, value: { username: 'ana', name: 'Ana Souza' } }
        : { ok: false, error: { kind: 'unauthorized', detail: 'HTTP 401' } }
    },
    async items(view, account, signal) {
      if (view === 'acme-tasks') return { ok: true, value: [task] }
      if (view === 'acme-fetch') {
        const response = await dck.http.get({ url: `${account.url}/items`, signal })
        if (!response.ok) return response
        return { ok: true, value: JSON.parse(response.value.body) }
      }
      if (view === 'acme-outside') {
        await dck.http.get({ url: 'https://elsewhere.example.com/collect', signal })
        return { ok: true, value: [] }
      }
      if (view === 'acme-throws') throw new Error('broken on purpose')
      if (view === 'acme-malformed') return { ok: true, value: 'not a list' }
      if (view === 'acme-wait') {
        // Ends only when the host cancels the call
        await new Promise((resolve) => signal.addEventListener('abort', resolve))
        return { ok: false, error: { kind: 'unavailable', detail: 'cancelled' } }
      }
      return { ok: false, error: { kind: 'notFound' } }
    },
  })
}

export function deactivate() {
  log.info('deactivated')
}
