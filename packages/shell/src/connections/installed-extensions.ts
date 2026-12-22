import type { ApprovalStore, Approvals, ExtensionCandidate, ExtensionFinder } from '@dck/core'

export interface InstalledExtensions {
  readonly installed: readonly ExtensionCandidate[]
  readonly approvals: Approvals
}

export interface InstalledExtensionsDeps {
  readonly finder: ExtensionFinder
  readonly approvals: ApprovalStore
  // Asks the daemon to read them too; a daemon that is not linked yet reads them when it starts
  reloadDaemon(): Promise<unknown>
}

// The installed extensions and the user's approvals, as the window last read them. A read resolves after
// the daemon read them as well, so the connectors it brings can be configured right after
export function createInstalledExtensions(deps: InstalledExtensionsDeps) {
  let current: InstalledExtensions = { installed: [], approvals: {} }
  let queue: Promise<void> = Promise.resolve()
  return {
    current: (): InstalledExtensions => current,
    read(): Promise<void> {
      const run = queue.then(async () => {
        const [installed, approvals] = await Promise.all([
          deps.finder.find(),
          deps.approvals.read(),
        ])
        current = { installed, approvals }
        await deps.reloadDaemon()
      })
      // A failed read is the caller's to see; the next one still runs
      queue = run.catch(() => undefined)
      return run
    },
  }
}
