import {
  activateResult,
  type Cancel,
  type ChildChannel,
  type Client,
  type Clock,
  type CurrentUserParams,
  createClient,
  type ErrorBody,
  EXTENSION_API_MINOR,
  EXTENSION_API_VERSION,
  type ExtensionPermissions,
  errorBody,
  fail,
  HOST_LIMITS,
  HOST_METHODS,
  type HostLimits,
  type ItemsParams,
  type Logger,
  ok,
  type Result,
  recordCrash,
  type Scheduler,
} from '@dck/core'

// An approved extension with code, as the daemon hands it to the host
export interface HostExtension {
  readonly id: string
  readonly version: string
  // The extension's folder on disk, and its entry file relative to it
  readonly location: string
  readonly main: string
  // The connector ids its manifest declares
  readonly connectors: readonly string[]
  readonly permissions: ExtensionPermissions
}

export interface SupervisorOptions {
  // Starts a host process; the script, its arguments and its environment are the caller's
  spawn(): ChildChannel
  readonly clock: Clock
  readonly scheduler: Scheduler
  readonly logger: Logger
  readonly appVersion: string
  readonly limits?: HostLimits
}

export type ConnectorMethod = typeof HOST_METHODS.currentUser | typeof HOST_METHODS.items

export interface HostSupervisor {
  // Calls a connector of `extension`, starting the host and activating the extension first when needed
  call(
    extension: HostExtension,
    method: ConnectorMethod,
    params: CurrentUserParams | ItemsParams,
  ): Promise<Result<unknown, ErrorBody>>
  // The extensions changed: a stopped host may start again, and the next call activates them anew
  reset(): Promise<void>
  shutdown(): Promise<void>
}

interface Host {
  readonly child: ChildChannel
  readonly client: Client
  readonly activations: Map<string, Promise<Result<readonly string[], ErrorBody>>>
  // The extension of each call in flight, to name the culprit of a crash
  readonly calls: string[]
  ended: boolean
  pinging: boolean
}

// Lazy, supervised and short lived (D112): no host runs before the first call for a code extension's
// connector, a crash restarts it with a growing delay, the 4th crash in 5 minutes stops it, and it exits
// after a while with no call
export function createHostSupervisor(options: SupervisorOptions): HostSupervisor {
  const { clock, scheduler, logger } = options
  const limits = options.limits ?? HOST_LIMITS
  let current: Host | undefined
  let starting: Promise<Result<Host, ErrorBody>> | undefined
  let crashes: readonly number[] = []
  let notBefore = 0
  let stopped = false
  let inFlight = 0
  let cancelIdle: Cancel | undefined

  const delay = (milliseconds: number) =>
    new Promise<void>((resolve) => scheduler.after(milliseconds, resolve))

  // A request with a deadline; `timedOut` tells a missed deadline from the host's own answer
  async function ask(
    host: Host,
    method: string,
    params: unknown,
    milliseconds: number,
    failure: ErrorBody,
  ) {
    const controller = new AbortController()
    const cancel = scheduler.after(milliseconds, () => controller.abort())
    const result = await host.client.request(method, params, { signal: controller.signal, failure })
    cancel()
    return { result, timedOut: controller.signal.aborted }
  }

  function end(host: Host) {
    host.ended = true
    if (current === host) current = undefined
    cancelIdle?.()
    host.child.kill()
  }

  function crash(host: Host, reason: string) {
    if (host.ended) return
    const active = [...host.activations.keys()]
    const calls = [...new Set(host.calls)]
    end(host)
    const recorded = recordCrash(crashes, clock.now())
    crashes = recorded.crashes
    logger.warn('extension host crashed', { reason, active, calls })
    if (recorded.next.kind === 'stop') {
      stopped = true
      logger.error('extension host stopped after repeated failures', { crashes: crashes.length })
    } else {
      notBefore = clock.now() + recorded.next.delayMs
    }
  }

  async function start(): Promise<Result<Host, ErrorBody>> {
    const wait = notBefore - clock.now()
    if (wait > 0) await delay(wait)
    if (stopped) return fail(errorBody('DCK-EXT-010'))
    const startedAt = clock.now()
    const child = options.spawn()
    const host: Host = {
      child,
      client: createClient(child.transport),
      activations: new Map(),
      calls: [],
      ended: false,
      pinging: false,
    }
    // The channel can close before the process reports its exit; either one ends this host
    child.transport.onClose(() => crash(host, 'exited'))
    child.onExit(() => crash(host, 'exited'))
    const { result, timedOut } = await ask(
      host,
      HOST_METHODS.initialize,
      {
        apiVersion: EXTENSION_API_VERSION,
        apiMinor: EXTENSION_API_MINOR,
        appVersion: options.appVersion,
      },
      limits.startMs,
      errorBody('DCK-EXT-009', 'the host did not answer'),
    )
    if (!result.ok) {
      crash(host, timedOut ? 'start timed out' : 'start failed')
      return fail(errorBody('DCK-EXT-009', 'the extension host did not start'))
    }
    logger.info('extension host started', { ms: clock.now() - startedAt })
    current = host
    return ok(host)
  }

  function running(): Promise<Result<Host, ErrorBody>> {
    if (stopped) return Promise.resolve(fail(errorBody('DCK-EXT-010')))
    if (current && !current.ended) return Promise.resolve(ok(current))
    starting ??= start().finally(() => {
      starting = undefined
    })
    return starting
  }

  async function activate(
    host: Host,
    extension: HostExtension,
  ): Promise<Result<readonly string[], ErrorBody>> {
    const startedAt = clock.now()
    const { result, timedOut } = await ask(
      host,
      HOST_METHODS.activate,
      {
        extension: extension.id,
        version: extension.version,
        location: extension.location,
        main: extension.main,
        connectors: extension.connectors,
        permissions: extension.permissions,
      },
      limits.startMs,
      errorBody('DCK-EXT-009', extension.id),
    )
    if (timedOut) crash(host, 'activation timed out')
    if (!result.ok) {
      logger.warn('extension could not start', {
        extension: extension.id,
        code: result.error.data?.code,
      })
      return fail(errorBody('DCK-EXT-009', extension.id))
    }
    const answer = activateResult.safeParse(result.value)
    if (!answer.success) return fail(errorBody('DCK-EXT-012', 'activation answer'))
    const registered = answer.data.connectors.filter((id) => extension.connectors.includes(id))
    const missing = extension.connectors.filter((id) => !registered.includes(id))
    if (missing.length > 0) {
      logger.warn('declared connectors never registered', {
        extension: extension.id,
        connectors: missing,
      })
    }
    logger.info('extension activated', { extension: extension.id, ms: clock.now() - startedAt })
    return ok(registered)
  }

  // After a call's deadline: a host that cannot even answer a ping is stuck, and in a shared host that
  // blocks every extension, so it is killed
  async function checkAlive(host: Host) {
    if (host.ended || host.pinging) return
    host.pinging = true
    const { result } = await ask(
      host,
      HOST_METHODS.ping,
      undefined,
      limits.pingMs,
      errorBody('DCK-EXT-011', 'ping'),
    )
    host.pinging = false
    if (!result.ok) crash(host, 'unresponsive')
  }

  async function stop(host: Host, reason: string) {
    if (host.ended) return
    host.ended = true
    if (current === host) current = undefined
    // Each deactivate() has its deadline in the host; the margin covers the answer itself
    await ask(
      host,
      HOST_METHODS.shutdown,
      undefined,
      limits.deactivateMs + 1_000,
      errorBody('DCK-EXT-011', 'shutdown'),
    )
    host.child.kill()
    logger.info('extension host stopped', { reason })
  }

  function armIdle() {
    cancelIdle?.()
    cancelIdle = undefined
    if (inFlight > 0 || current === undefined) return
    const host = current
    cancelIdle = scheduler.after(limits.idleMs, () => {
      if (inFlight === 0) void stop(host, 'idle')
    })
  }

  return {
    async call(extension, method, params) {
      inFlight++
      cancelIdle?.()
      try {
        const started = await running()
        if (!started.ok) return started
        const host = started.value
        let activation = host.activations.get(extension.id)
        if (!activation) {
          activation = activate(host, extension)
          host.activations.set(extension.id, activation)
        }
        const registered = await activation
        if (!registered.ok) return registered
        // A closed channel never answers, so a host lost during activation fails now, not at the deadline
        if (host.ended) return fail(errorBody('DCK-EXT-009', 'the extension host stopped'))
        if (!registered.value.includes(params.connector)) {
          return fail(errorBody('DCK-EXT-009', `connector ${params.connector} is not registered`))
        }
        host.calls.push(extension.id)
        const { result, timedOut } = await ask(
          host,
          method,
          params,
          limits.callMs,
          errorBody('DCK-EXT-011', params.connector),
        )
        host.calls.splice(host.calls.indexOf(extension.id), 1)
        if (timedOut) void checkAlive(host)
        return result
      } finally {
        inFlight--
        armIdle()
      }
    },

    async reset() {
      stopped = false
      crashes = []
      notBefore = 0
      // A host still starting would activate what the reload just withdrew: let it come up, then stop it
      await starting
      if (current) await stop(current, 'extensions changed')
    },

    async shutdown() {
      cancelIdle?.()
      await starting
      if (current) await stop(current, 'daemon stopping')
    },
  }
}
