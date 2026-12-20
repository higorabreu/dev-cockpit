import { createFetchHttpClient } from '@dck/adapter-node-fetch'
import { createNodeStateFiles } from '@dck/adapter-node-fs'
import { defaultStateDir } from '@dck/adapter-node-net'
import { BUILT_IN_CONNECTORS } from '@dck/connectors'
import { checkProfile, createJsonLogger } from '@dck/core'
import {
  builtInConnectors,
  createAccountChecks,
  createConnectorViews,
  startDaemon,
} from '@dck/daemon'
import { systemSecretStore } from '@dck/daemon/secret-store'

// `dck daemon`: runs the daemon in this process until SIGINT or SIGTERM
export async function runDaemonProcess(endpoint: string): Promise<void> {
  const logger = createJsonLogger((line) => process.stderr.write(line))
  const profile = checkProfile(process.env.DCK_PROFILE, logger)
  if (profile.kind === 'invalid') {
    process.exitCode = 1
    return
  }
  let stopDaemon = async () => process.exit(0)
  const secrets = systemSecretStore()
  const http = createFetchHttpClient()
  const clock = { now: Date.now }
  const views = createConnectorViews({
    stateDir: process.env.DCK_STATE_DIR ?? defaultStateDir(),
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
  const started = await startDaemon({
    endpoint,
    logger,
    views,
    checks,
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
