// Takes the whole host down during a call
export function activate(dck) {
  dck.connectors.register('acme-tracker', {
    currentUser: async () => ({ ok: true, value: { name: 'Ana' } }),
    items: async () => {
      setTimeout(() => {
        throw new Error('crash on purpose')
      }, 0)
      return new Promise(() => {})
    },
  })
}
