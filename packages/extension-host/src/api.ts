import {
  allowsRequest,
  EXTENSION_API_MINOR,
  EXTENSION_API_VERSION,
  type ExtensionPermissions,
  FAILURE_DETAIL_MAX,
  type HttpClient,
  type Logger,
} from '@dck/core'
import type { ConnectorImplementation, Dck, LogFields } from '@dck/extension-api'

// What the host knows of the call an extension's code runs in, if any
export interface CallContext {
  // The account's address, which the `connection` permission stands for
  readonly accountUrl: string
  // Set when the code asked for a host it did not declare; the call then fails whatever it returns
  outsidePermissions: boolean
}

export interface DckOptions {
  readonly extension: { readonly id: string; readonly version: string }
  readonly permissions: ExtensionPermissions
  readonly http: HttpClient
  readonly logger: Logger
  // The call running now, through the host's async context; undefined during activation
  currentCall(): CallContext | undefined
  register(id: string, connector: ConnectorImplementation): void
}

// The extension's text goes to the log under its own keys, so it can never pose as the host's fields
const LOG_MESSAGE_MAX = 500

// The object an extension's `activate` receives (D112)
export function createDck(options: DckOptions): Dck {
  const { extension, logger } = options
  const log =
    (level: keyof Logger) =>
    (message: string, fields?: LogFields): void =>
      logger[level](String(message).slice(0, LOG_MESSAGE_MAX), {
        extension: extension.id,
        ...(fields === undefined ? {} : { fields }),
      })

  const http: Dck['http'] = {
    async get(request) {
      const call = options.currentCall()
      if (!allowsRequest(options.permissions.network, request.url, call?.accountUrl)) {
        if (call) call.outsidePermissions = true
        // The host alone: a path or a query may carry what the log must not
        logger.warn('request outside declared permissions', {
          extension: extension.id,
          host: URL.parse(request.url)?.host,
        })
        return {
          ok: false,
          error: { kind: 'forbidden', detail: 'request outside declared permissions' },
        }
      }
      const response = await options.http.get(request)
      return response.ok
        ? response
        : {
            ok: false,
            error: {
              kind: 'unavailable',
              detail: response.error.message.slice(0, FAILURE_DETAIL_MAX),
            },
          }
    },
  }
  const connectors: Dck['connectors'] = {
    register: (id, connector) => options.register(id, connector),
  }

  // Frozen, so one extension's code cannot change what the host hands the next call
  return Object.freeze({
    api: Object.freeze({ version: EXTENSION_API_VERSION, minor: EXTENSION_API_MINOR }),
    extension: Object.freeze({ ...extension }),
    log: Object.freeze({ info: log('info'), warn: log('warn'), error: log('error') }),
    http: Object.freeze(http),
    connectors: Object.freeze(connectors),
  })
}
