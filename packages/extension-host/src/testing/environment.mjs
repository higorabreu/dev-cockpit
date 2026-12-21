// Reports what reached the host's environment: a kept variable and a token the daemon held
export function activate(dck) {
  dck.connectors.register('acme-tracker', {
    currentUser: async () => ({
      ok: true,
      value: {
        username: process.env.DCK_PROFILE ?? 'none',
        name: process.env.ACME_TOKEN === undefined ? 'absent' : 'present',
      },
    }),
    items: async () => ({ ok: true, value: [] }),
  })
}
