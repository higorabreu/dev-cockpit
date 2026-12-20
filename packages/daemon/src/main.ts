import { createFetchHttpClient } from '@dck/adapter-node-fetch'
import { createNodeStateFiles } from '@dck/adapter-node-fs'
import { defaultEndpoint, defaultStateDir } from '@dck/adapter-node-net'
import { BUILT_IN_CONNECTORS } from '@dck/connectors'
import { checkProfile, createJsonLogger } from '@dck/core'
import { createAccountChecks } from './account-checks.ts'
import { builtInConnectors } from './connector-sources.ts'
import { createConnectorViews } from './connector-views.ts'
import { startDaemon } from './daemon.ts'
import { systemSecretStore } from './secret-store.ts'

async function main() {
  const logger = createJsonLogger((line) => process.stderr.write(line))
  const profile = checkProfile(process.env.DCK_PROFILE, logger)
  if (profile.kind === 'invalid') {
    process.exitCode = 1
    return
  }
  const endpoint = process.env.DCK_ENDPOINT ?? defaultEndpoint()
  const stateDir = process.env.DCK_STATE_DIR ?? defaultStateDir()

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

  let stopDaemon = async () => process.exit(0)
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

void main()
