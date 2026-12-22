import type { Logger, Unsubscribe, ViewSnapshot, ViewsService } from '@dck/core'
import type { AccountChecker } from '../account-checks.ts'
import type { DaemonConnector } from '../connector-sources.ts'
import type { CodeExtension } from './discovery.ts'
import { hostConnector } from './host-connectors.ts'
import type { HostSupervisor } from './supervisor.ts'

export interface ExtensionConnectorsOptions {
  // The approved code extensions, read again on every reload
  discover(): Promise<readonly CodeExtension[]>
  readonly supervisor: Pick<HostSupervisor, 'call' | 'reset' | 'shutdown'>
  // Builds the services of these connectors the way the built-in ones are built
  views(connectors: readonly DaemonConnector[]): ReadonlyMap<string, ViewsService>
  checks(connectors: readonly DaemonConnector[]): ReadonlyMap<string, AccountChecker>
  readonly logger: Logger
}

// The connectors of installed code extensions, which change while the daemon runs
export interface ExtensionConnectors {
  views(): ReadonlyMap<string, ViewsService>
  checks(): ReadonlyMap<string, AccountChecker>
  // Reads the extensions again and returns the ids of their connectors. A connector whose extension did not
  // change keeps its service and its account; any reload lets a stopped host start again
  reload(): Promise<readonly string[]>
  // Every view of every connector, including those a later reload brings
  onChange(listener: (snapshot: ViewSnapshot) => void): Unsubscribe
  shutdown(): Promise<void>
}

interface Entry {
  // The extension and the declaration it was built from: any difference builds it again
  readonly signature: string
  readonly views: ViewsService
  readonly checks: AccountChecker
  readonly stopForwarding: Unsubscribe
}

export function createExtensionConnectors(
  options: ExtensionConnectorsOptions,
): ExtensionConnectors {
  const { supervisor, logger } = options
  const listeners = new Set<(snapshot: ViewSnapshot) => void>()
  let entries = new Map<string, Entry>()
  let reloading: Promise<readonly string[]> = Promise.resolve([])

  const forward = (snapshot: ViewSnapshot) => {
    for (const listener of listeners) listener(snapshot)
  }

  async function load(): Promise<readonly string[]> {
    const found = await options.discover()
    const next = new Map<string, Entry>()
    const fresh: { readonly signature: string; readonly connector: DaemonConnector }[] = []
    for (const { extension, connectors } of found) {
      for (const connector of connectors) {
        const signature = JSON.stringify([extension, connector])
        const kept = entries.get(connector.id)
        if (kept?.signature === signature) next.set(connector.id, kept)
        else
          fresh.push({
            signature,
            connector: hostConnector({ extension, connector, supervisor, logger }),
          })
      }
    }
    const built = fresh.map((entry) => entry.connector)
    const views = options.views(built)
    const checks = options.checks(built)
    for (const { signature, connector } of fresh) {
      const service = views.get(connector.connector.id)
      const checker = checks.get(connector.connector.id)
      if (!service || !checker) throw new Error('invariant: a service is built for every connector')
      next.set(connector.connector.id, {
        signature,
        views: service,
        checks: checker,
        stopForwarding: service.onChange(forward),
      })
    }
    for (const [id, entry] of entries) {
      if (next.get(id) !== entry) entry.stopForwarding()
    }
    entries = next
    // The host may hold code that changed or left; it starts again on the next call
    await supervisor.reset()
    logger.info('extension connectors loaded', { connectors: [...next.keys()] })
    return [...next.keys()]
  }

  const servicesOf = <T>(pick: (entry: Entry) => T) =>
    new Map([...entries].map(([id, entry]) => [id, pick(entry)]))

  return {
    views: () => servicesOf((entry) => entry.views),
    checks: () => servicesOf((entry) => entry.checks),
    // One at a time, so two quick reloads never interleave their reads
    reload() {
      reloading = reloading.then(load, load)
      return reloading
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async shutdown() {
      for (const entry of entries.values()) entry.stopForwarding()
      await supervisor.shutdown()
    },
  }
}
