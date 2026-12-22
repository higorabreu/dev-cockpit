import {
  type ApprovalStore,
  type BuiltInConnector,
  builtInExtensions,
  CONTRIBUTION_POINTS,
  type Connector,
  connectorsPoint,
  contributionsFor,
  EXTENSION_API_VERSION,
  type ExtensionFinder,
  type Logger,
  loadExtensions,
  needsApproval,
} from '@dck/core'
import type { HostExtension } from './supervisor.ts'

// An approved code extension and the connectors it declares
export interface CodeExtension {
  readonly extension: HostExtension
  readonly connectors: readonly Connector[]
}

export interface DiscoveryOptions {
  // Reads the installed extensions; the daemon has no repository, so no other source brings code
  readonly finder: ExtensionFinder
  readonly approvals: ApprovalStore
  readonly appVersion: string
  // The registry's connectors, loaded first so an installed one can never take their ids
  readonly builtIn: readonly BuiltInConnector[]
  readonly logger: Logger
}

// The code extensions the daemon may run, read as `dck ext list` reads them. The disabled list is the
// window's: it simply does not configure a disabled extension's connectors
export async function discoverCodeExtensions(
  options: DiscoveryOptions,
): Promise<readonly CodeExtension[]> {
  // Most cockpits have no installed extension: nothing is loaded or validated for them
  const found = (await options.finder.find()).filter(({ source }) => source === 'installed')
  if (found.length === 0) return []
  const approvals = await options.approvals.read()
  // No disabled list: ids are taken alike enabled or not, so the daemon and the window agree on each
  // connector's extension; the window just does not configure a disabled one
  const report = loadExtensions({
    candidates: [...builtInExtensions(options.appVersion, options.builtIn), ...found],
    points: CONTRIBUTION_POINTS,
    disabled: new Set(),
    pending: needsApproval(approvals),
    apiVersion: EXTENSION_API_VERSION,
    appVersion: options.appVersion,
  })
  for (const rejected of report.rejected) {
    options.logger.warn('extension refused', {
      location: rejected.location,
      code: rejected.error.data?.code,
    })
  }
  if (report.pending.length > 0) {
    options.logger.info('extensions waiting for approval', {
      extensions: report.pending.map((extension) => extension.manifest.id),
    })
  }
  return contributionsFor(report, connectorsPoint).flatMap(({ extension, declaration }) => {
    const { manifest } = extension
    if (extension.source !== 'installed' || manifest.main === undefined) return []
    return [
      {
        extension: {
          id: manifest.id,
          version: manifest.version,
          location: extension.location,
          main: manifest.main,
          connectors: declaration.map((connector) => connector.id),
          permissions: manifest.permissions ?? { network: [] },
        },
        connectors: declaration,
      },
    ]
  })
}
