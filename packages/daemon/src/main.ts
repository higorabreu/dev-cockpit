import { createRequire } from 'node:module'
import { join } from 'node:path'
import { createFetchHttpClient } from '@dck/adapter-node-fetch'
import { createNodeStateFiles } from '@dck/adapter-node-fs'
import { defaultConfigDir, defaultEndpoint, defaultStateDir } from '@dck/adapter-node-net'
import { BUILT_IN_CONNECTORS } from '@dck/connectors'
import { checkProfile, createJsonLogger } from '@dck/core'
import packageJson from '../package.json' with { type: 'json' }
import { createAccountChecks } from './account-checks.ts'
import { builtInConnectors } from './connector-sources.ts'
import { createConnectorViews } from './connector-views.ts'
import { startDaemon } from './daemon.ts'
import { createCodeExtensions } from './extension-host/code-extensions.ts'
import { systemSecretStore } from './secret-store.ts'

// Bundled, the host is extension-host.cjs beside daemon.cjs; from source, the package's own entry
const hostScript = () =>
  typeof __dirname === 'string'
    ? join(__dirname, 'extension-host.cjs')
    : createRequire(process.argv[1] ?? process.cwd()).resolve('@dck/extension-host/main')

async function main() {
  const logger = createJsonLogger((line) => process.stderr.write(line))
  const profile = checkProfile(process.env.DCK_PROFILE, logger)
  if (profile.kind === 'invalid') {
    process.exitCode = 1
    return
  }
  const endpoint = process.env.DCK_ENDPOINT ?? defaultEndpoint()
  const stateDir = process.env.DCK_STATE_DIR ?? defaultStateDir()
  // The same folder the window uses, where the extensions and their approvals live
  const configDir = process.env.DCK_CONFIG_DIR ?? defaultConfigDir()

  const secrets = systemSecretStore()
  const http = createFetchHttpClient()
  const clock = { now: Date.now }
  const views = createConnectorViews({
    stateDir,
    files: createNodeStateFiles(),
    clock,
    logger,
    secrets,
    profile: profile.profile,
    connectors: builtInConnectors(BUILT_IN_CONNECTORS, { http, clock, keepLimits: true }),
  })
  const checks = createAccountChecks({
    secrets,
    profile: profile.profile,
    logger,
    connectors: builtInConnectors(BUILT_IN_CONNECTORS, { http, clock, keepLimits: false }),
  })

  const extensions = createCodeExtensions({
    configDir,
    stateDir,
    hostScript: hostScript(),
    appVersion: packageJson.version,
    files: createNodeStateFiles(),
    clock,
    logger,
    secrets,
    ...(profile.profile === undefined ? {} : { profile: profile.profile }),
  })
  await extensions.reload()

  let stopDaemon = async () => process.exit(0)
  const started = await startDaemon({
    endpoint,
    logger,
    views,
    checks,
    extensions,
    onShutdown: () => void stopDaemon(),
  })
  if (!started.ok) {
    logger.error('daemon did not start', { reason: started.error.message })
    process.exit(1)
  }

  logger.info('daemon started', { endpoint })
  stopDaemon = async () => {
    await started.value.stop()
    process.exit(0)
  }
  process.on('SIGINT', stopDaemon)
  process.on('SIGTERM', stopDaemon)
}

void main()
