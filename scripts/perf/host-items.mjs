// The extension the host phase of measure.cjs runs: one connector whose view is a list of 1000 merge
// requests, the most a view holds, so a round trip carries the largest list the daemon accepts
const items = Array.from({ length: 1000 }, (_, index) => ({
  kind: 'mergeRequest',
  id: `acme/backend!${index + 1}`,
  number: index + 1,
  title: `Add the login page, part ${index + 1}`,
  url: `https://gitlab.example.com/acme/backend/-/merge_requests/${index + 1}`,
  project: 'acme/backend',
  author: 'ana',
  sourceBranch: `feat/login-${index + 1}`,
  targetBranch: 'develop',
  draft: index % 7 === 0,
  updatedAt: '2026-12-18T10:00:00.000Z',
  hasConflicts: index % 11 === 0,
  openDiscussions: index % 5 === 0,
  pipeline: 'success',
}))

export function activate(dck) {
  dck.connectors.register('perf-items', {
    currentUser: async () => ({ ok: true, value: { username: 'ana', name: 'Ana Souza' } }),
    items: async () => ({ ok: true, value: items }),
  })
}
