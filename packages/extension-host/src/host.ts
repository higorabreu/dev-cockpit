import { AsyncLocalStorage } from 'node:async_hooks'
import { isAbsolute, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  activateParams,
  currentUserParams,
  currentUserResult,
  DckError,
  deactivateParams,
  EXTENSION_API_VERSION,
  type Handler,
  HOST_LIMITS,
  HOST_METHODS,
  type HttpClient,
  initializeParams,
  itemsParams,
  itemsResult,
  type Logger,
} from '@dck/core'
import type { ConnectorImplementation } from '@dck/extension-api'
import { type CallContext, createDck } from './api.ts'

export interface HostOptions {
  readonly http: HttpClient
  readonly logger: Logger
  // Loads an extension's entry file by its URL: `import()` in the host process
  load(url: string): Promise<unknown>
  readonly deactivateMs?: number
}

interface ActiveExtension {
  readonly connectors: readonly string[]
  readonly deactivate: (() => unknown) | undefined
}

interface Registration {
  readonly extension: string
  readonly implementation: ConnectorImplementation
}

type ExtensionModule = { activate?: unknown; deactivate?: unknown }

const isModule = (value: unknown): value is ExtensionModule =>
  typeof value === 'object' && value !== null

// The entry file stays inside the extension's folder whatever the manifest's main field says
function entryUrl(location: string, main: string): string | undefined {
  const entry = resolve(location, main)
  const inside = relative(location, entry)
  return inside === '' || inside.startsWith('..') || isAbsolute(inside)
    ? undefined
    : pathToFileURL(entry).href
}

const after = (milliseconds: number) =>
  new Promise<'late'>((done) => setTimeout(() => done('late'), milliseconds).unref())

// The host side of the protocol (D112): it activates extensions, keeps the connectors they register and
// runs each call in its own context, so a request knows the account it may reach
export function createHost(options: HostOptions): Readonly<Record<string, Handler>> {
  const { logger } = options
  const deactivateMs = options.deactivateMs ?? HOST_LIMITS.deactivateMs
  const calls = new AsyncLocalStorage<CallContext>()
  const active = new Map<string, ActiveExtension>()
  const registered = new Map<string, Registration>()

  const fault = (extension: string, connector: string, reason: string, error?: unknown) => {
    logger.warn('extension call failed', {
      extension,
      connector,
      reason,
      ...(error === undefined ? {} : { error: String(error) }),
    })
    return new DckError('DCK-EXT-012', reason)
  }

  async function activate(params: unknown) {
    const { extension, version, location, main, connectors, permissions } =
      activateParams.parse(params)
    const already = active.get(extension)
    if (already) return { connectors: already.connectors }

    const url = entryUrl(location, main)
    if (url === undefined) throw new DckError('DCK-EXT-009', 'main is outside the extension folder')
    const declared = new Set(connectors)
    const mine: string[] = []
    const register = (id: string, implementation: ConnectorImplementation) => {
      if (!declared.has(id) || registered.has(id)) {
        logger.warn('connector registration refused', { extension, connector: String(id) })
        return
      }
      registered.set(id, { extension, implementation })
      mine.push(id)
    }
    const dck = createDck({
      extension: { id: extension, version },
      permissions,
      http: options.http,
      logger,
      currentCall: () => calls.getStore(),
      register,
    })

    let loaded: unknown
    try {
      loaded = await options.load(url)
      if (!isModule(loaded) || typeof loaded.activate !== 'function') {
        throw new Error('the entry file exports no activate function')
      }
      await loaded.activate(dck)
    } catch (error) {
      for (const id of mine) registered.delete(id)
      logger.warn('extension could not start', { extension, error: String(error) })
      throw new DckError('DCK-EXT-009', extension)
    }
    const deactivate = isModule(loaded) && typeof loaded.deactivate === 'function'
    active.set(extension, {
      connectors: mine,
      deactivate: deactivate
        ? () => (loaded as { deactivate: () => unknown }).deactivate()
        : undefined,
    })
    logger.info('extension activated', { extension, connectors: mine })
    return { connectors: mine }
  }

  async function deactivate(extension: string) {
    const found = active.get(extension)
    if (!found) return
    active.delete(extension)
    for (const id of found.connectors) registered.delete(id)
    if (!found.deactivate) return
    try {
      const outcome = await Promise.race([Promise.resolve(found.deactivate()), after(deactivateMs)])
      if (outcome === 'late') logger.warn('extension deactivation timed out', { extension })
    } catch (error) {
      logger.warn('extension deactivation failed', { extension, error: String(error) })
    }
  }

  // Runs one connector call with its account in context. A throw, a malformed answer or a request
  // outside the declared permissions fails the call with the host's own code, whatever it returned
  async function call<T>(
    connector: string,
    accountUrl: string,
    run: (implementation: ConnectorImplementation) => Promise<unknown>,
    check: (result: unknown) => { success: true; data: T } | { success: false },
  ): Promise<T> {
    const found = registered.get(connector)
    if (!found) throw new DckError('DCK-EXT-009', `connector ${connector} is not registered`)
    const context: CallContext = { accountUrl, outsidePermissions: false }
    let result: unknown
    try {
      result = await calls.run(context, () => run(found.implementation))
    } catch (error) {
      throw fault(found.extension, connector, 'the implementation threw', error)
    }
    if (context.outsidePermissions) throw new DckError('DCK-EXT-013', connector)
    const checked = check(result)
    if (!checked.success) throw fault(found.extension, connector, 'malformed result')
    return checked.data
  }

  return {
    [HOST_METHODS.initialize]: (params) => {
      const { apiVersion } = initializeParams.parse(params)
      if (apiVersion !== EXTENSION_API_VERSION) {
        throw new DckError('DCK-EXT-003', `api ${apiVersion}`)
      }
      return { apiVersion: EXTENSION_API_VERSION }
    },
    [HOST_METHODS.activate]: activate,
    [HOST_METHODS.deactivate]: async (params) => {
      await deactivate(deactivateParams.parse(params).extension)
      return {}
    },
    [HOST_METHODS.currentUser]: (params, _peer, signal) => {
      const { connector, account } = currentUserParams.parse(params)
      return call(
        connector,
        account.url,
        (implementation) => implementation.currentUser(account, signal),
        (result) => currentUserResult.safeParse(result),
      )
    },
    [HOST_METHODS.items]: (params, _peer, signal) => {
      const { connector, view, account } = itemsParams.parse(params)
      return call(
        connector,
        account.url,
        (implementation) => implementation.items(view, account, signal),
        (result) => itemsResult.safeParse(result),
      )
    },
    [HOST_METHODS.ping]: () => 'pong',
    [HOST_METHODS.shutdown]: async () => {
      await Promise.all([...active.keys()].map(deactivate))
      return {}
    },
  }
}
