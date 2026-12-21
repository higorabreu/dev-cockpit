// Fails during its activation
export function activate() {
  throw new Error('cannot start on purpose')
}
