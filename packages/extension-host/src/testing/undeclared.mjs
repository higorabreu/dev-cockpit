// Registers a connector its manifest does not declare, and the declared one twice
export function activate(dck) {
  const connector = {
    currentUser: async () => ({ ok: true, value: { name: 'Ana' } }),
    items: async () => ({ ok: true, value: [] }),
  }
  dck.connectors.register('acme-tracker', connector)
  dck.connectors.register('acme-tracker', connector)
  dck.connectors.register('other-tracker', connector)
}
