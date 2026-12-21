import { createFetchHttpClient } from '@dck/adapter-node-fetch'
import { parentChannel } from '@dck/adapter-node-net'
import { createHub, createJsonLogger } from '@dck/core'
import { createHost } from './host.ts'

// The extension host (D112): the daemon starts it with `--dck-extension-host` and a private IPC channel.
// Its stdout and stderr both go to the daemon's log, so the log lines go to stderr
const logger = createJsonLogger((line) => process.stderr.write(line))
const transport = parentChannel(logger)

if (transport === undefined) {
  logger.error('the extension host runs only as a child of the daemon')
  process.exitCode = 1
} else {
  const hub = createHub(
    createHost({ http: createFetchHttpClient(), logger, load: (url) => import(url) }),
    logger,
  )
  const connection = hub.connect({ send: transport.send })
  transport.onMessage((message) => void connection.receive(message))
  // The daemon left or replaced this host: nothing may be left behind
  transport.onClose(() => {
    connection.disconnect()
    process.exit(0)
  })
}
