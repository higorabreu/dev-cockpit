import { listenOn } from '@dck/adapter-node-net'
import {
  ACCOUNT_EMAIL_MAX,
  ACCOUNT_TOKEN_MAX,
  ACCOUNT_URL_MAX,
  agentSignalSchema,
  CONNECTOR_ID_MAX,
  createHub,
  DAEMON_PROTOCOL,
  DckError,
  type ErrorBody,
  type Hub,
  type Logger,
  ok,
  type Result,
  subagentSignalSchema,
  VIEW_ID_MAX,
  type ViewsService,
} from '@dck/core'
import { z } from 'zod'
import type { AccountChecker } from './account-checks.ts'

const viewParams = z.object({
  view: z.string().min(1).max(VIEW_ID_MAX),
  // With a max age, only fetches from the server if what is stored is older
  maxAgeMs: z.number().int().nonnegative().optional(),
})

const connectorId = z.string().min(1).max(CONNECTOR_ID_MAX)

// An account as the window stored it, after a check
const storedAccount = z.object({
  url: z.string().min(1).max(ACCOUNT_URL_MAX),
  email: z.string().min(1).max(ACCOUNT_EMAIL_MAX).optional(),
})

// The account of one connector; null when it is not connected or its extension is disabled
const configureParams = z.object({ connector: connectorId, account: storedAccount.nullable() })

// The account as the user typed it: an empty address or e-mail reaches the connector's own rules, which
// say what is wrong with it. The token is never logged nor kept
const verifyParams = z.object({
  connector: connectorId,
  fields: z.object({
    url: z.string().max(ACCOUNT_URL_MAX),
    email: z.string().max(ACCOUNT_EMAIL_MAX).optional(),
  }),
  token: z.string().min(1).max(ACCOUNT_TOKEN_MAX),
})

const statusParams = z.object({ connector: connectorId, account: storedAccount })

export interface DaemonOptions {
  readonly endpoint: string
  readonly logger: Logger
  // One views service per connector this daemon has code for, by connector id
  readonly views: ReadonlyMap<string, ViewsService>
  // The account checks of the same connectors, by connector id
  readonly checks: ReadonlyMap<string, AccountChecker>
  // Called when a client asks the daemon to shut down, for example to replace it with a newer one
  onShutdown?(): void
}

export interface RunningDaemon {
  readonly hub: Hub
  stop(): Promise<void>
}

export async function startDaemon(
  options: DaemonOptions,
): Promise<Result<RunningDaemon, ErrorBody>> {
  const { endpoint, logger, views, checks } = options
  const known = <T>(services: ReadonlyMap<string, T>, id: string) => {
    const found = services.get(id)
    if (!found) throw new DckError('DCK-IPC-003', `unknown connector ${id}`)
    return found
  }
  const serviceOf = (view: string) => {
    const found = [...views.values()].find((service) => service.views.includes(view))
    if (!found) throw new DckError('DCK-IPC-003', `unknown view ${view}`)
    return found
  }
  const hub: Hub = createHub(
    {
      ping: () => 'pong',
      info: () => ({ protocol: DAEMON_PROTOCOL }),
      shutdown: () => {
        // Answers before shutting down, so the client receives the confirmation
        setTimeout(() => options.onShutdown?.(), 50)
        return { stopping: true }
      },
      'window.toggle': () => ({ delivered: hub.publish('window', { action: 'toggle' }) }),
      // A coding agent tells what it is doing in a tab; the daemon only relays it to the window
      'agent.signal': (params) => ({
        delivered: hub.publish('agent', agentSignalSchema.parse(params)),
      }),
      'agent.subagent': (params) => ({
        delivered: hub.publish('subagent', subagentSignalSchema.parse(params)),
      }),
      'views.configure': async (params) => {
        const { connector, account } = configureParams.parse(params)
        await known(views, connector).configure(account ?? undefined)
        return {}
      },
      // The window checks an account here, so the connectors' code runs only in the daemon (D112)
      'connectors.verify': (params) => {
        const { connector, fields, token } = verifyParams.parse(params)
        return known(checks, connector).verify(fields, token)
      },
      'connectors.status': (params) => {
        const { connector, account } = statusParams.parse(params)
        return known(checks, connector).status(account)
      },
      'views.snapshot': (params) => {
        const { view } = viewParams.parse(params)
        return serviceOf(view).snapshot(view)
      },
      'views.refresh': async (params) => {
        const { view, maxAgeMs } = viewParams.parse(params)
        const service = serviceOf(view)
        if (maxAgeMs === undefined) await service.refresh(view)
        else await service.refreshIfStale(view, maxAgeMs)
        return service.snapshot(view)
      },
    },
    logger,
  )

  const forwarding = [...views.values()].map((service) =>
    service.onChange((snapshot) => hub.publish('views', snapshot)),
  )
  const stopForwarding = () => {
    for (const stop of forwarding) stop()
  }

  const listening = await listenOn(
    endpoint,
    (transport) => {
      const connection = hub.connect({ send: transport.send })
      transport.onMessage((message) => void connection.receive(message))
      transport.onClose(() => connection.disconnect())
    },
    logger,
  )
  if (!listening.ok) {
    stopForwarding()
    return listening
  }

  return ok({
    hub,
    stop: () => {
      stopForwarding()
      return listening.value.close()
    },
  })
}
