// Blocks the host's only thread during a call, as a loop that never ends would
export function activate(dck) {
  dck.connectors.register('acme-tracker', {
    currentUser: async () => ({ ok: true, value: { name: 'Ana' } }),
    items: async () => {
      for (;;) {
        // never yields
      }
    },
  })
}
