import { join } from 'node:path'
import { createFileExtensionFinder } from '@dck/adapter-extension-files'
import { spawnChildChannel } from '@dck/adapter-node-net'
import { BUILT_IN_DECLARATIONS } from '@dck/connectors/declarations'
import {
  APPROVALS_FILE,
  type Clock,
  createApprovalStore,
  EXTENSION_API_VERSION,
  hostEnvironment,
  type Logger,
  type SecretStore,
  type StateFiles,
} from '@dck/core'
import { createAccountChecks } from '../account-checks.ts'
import { createConnectorViews } from '../connector-views.ts'
import { discoverCodeExtensions } from './discovery.ts'
import { createExtensionConnectors, type ExtensionConnectors } from './extension-connectors.ts'
import { createHostSupervisor } from './supervisor.ts'

export interface CodeExtensionsOptions {
  // The window's data folder: the extensions folder and the approvals file live there
  readonly configDir: string
  readonly stateDir: string
  // The host script: `extension-host.cjs` beside the bundled daemon, or the package's source in development
  readonly hostScript: string
  readonly appVersion: string
  readonly files: StateFiles
  readonly clock: Clock
  readonly logger: Logger
  readonly secrets: SecretStore
  readonly profile?: string
}

const timers = {
  after(milliseconds: number, task: () => void) {
    const timer = setTimeout(task, milliseconds)
    return () => clearTimeout(timer)
  },
}

// The daemon's code extensions, wired to the real folders and process. Nothing starts here: the finder
// reads on reload, and the host starts on the first call for one of their connectors
export function createCodeExtensions(options: CodeExtensionsOptions): ExtensionConnectors {
  const { configDir, logger } = options
  const finder = createFileExtensionFinder({
    installedDir: join(configDir, 'extensions'),
    globalDir: configDir,
    // Code comes only from installed extensions, so no implicit folder is read
    implicit: { apiVersion: EXTENSION_API_VERSION, appVersion: options.appVersion, points: {} },
    logger,
  })
  const approvals = createApprovalStore({
    files: options.files,
    path: join(configDir, APPROVALS_FILE),
    logger,
  })
  const env = hostEnvironment(process.env)
  const supervisor = createHostSupervisor({
    spawn: () =>
      spawnChildChannel(
        { script: options.hostScript, args: ['--dck-extension-host'], env },
        logger,
      ),
    clock: options.clock,
    scheduler: timers,
    logger,
    appVersion: options.appVersion,
  })
  const services = {
    stateDir: options.stateDir,
    files: options.files,
    clock: options.clock,
    logger,
    secrets: options.secrets,
    ...(options.profile === undefined ? {} : { profile: options.profile }),
  }
  return createExtensionConnectors({
    discover: () =>
      discoverCodeExtensions({
        finder,
        approvals,
        appVersion: options.appVersion,
        builtIn: BUILT_IN_DECLARATIONS,
        logger,
      }),
    supervisor,
    views: (connectors) => createConnectorViews({ ...services, connectors }),
    checks: (connectors) =>
      createAccountChecks({
        secrets: options.secrets,
        ...(options.profile === undefined ? {} : { profile: options.profile }),
        logger,
        connectors,
      }),
    logger,
  })
}
