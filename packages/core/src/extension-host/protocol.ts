// zod/mini: the host process loads this on every start, and its start is part of a refresh the user waits on
import * as z from 'zod/mini'
import {
  ACCOUNT_EMAIL_MAX,
  ACCOUNT_TOKEN_MAX,
  ACCOUNT_URL_MAX,
} from '../connections/account-check.ts'
import { CONNECTOR_ID_PATTERN } from '../connectors/connector.ts'

// The additions to the API this build has, on top of the version a manifest names (`apiVersion`, D112)
export const EXTENSION_API_MINOR = 0

// What the daemon asks of the host; the host asks nothing in version 1
export const HOST_METHODS = {
  initialize: 'host.initialize',
  activate: 'extension.activate',
  deactivate: 'extension.deactivate',
  currentUser: 'connector.currentUser',
  items: 'connector.items',
  ping: 'host.ping',
  shutdown: 'host.shutdown',
} as const

export const FAILURE_KINDS = [
  'unauthorized',
  'forbidden',
  'notFound',
  'rateLimited',
  'unavailable',
  'invalidResponse',
  'invalidAddress',
] as const

export type FailureKind = (typeof FAILURE_KINDS)[number]

// The detail is the extension's own text and goes to the log, so it is kept short
export const FAILURE_DETAIL_MAX = 300

export const failureSchema = z.object({
  kind: z.enum(FAILURE_KINDS),
  detail: z.optional(z.string().check(z.maxLength(FAILURE_DETAIL_MAX))),
})

export type Failure = z.infer<typeof failureSchema>

const connectorId = z.string().check(z.regex(CONNECTOR_ID_PATTERN))
const extensionId = z.string().check(z.minLength(1), z.maxLength(100))

// An exact host (`api.github.com`, `tracker.example.com:8443`) or `connection`, the host of the account's
// own address
export const NETWORK_CONNECTION = 'connection'
const HOST_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+)*(:\d{1,5})?$/

// Strict: a permission this version does not know is refused rather than dropped unseen
export const permissionsSchema = z.strictObject({
  network: z
    .array(
      z.union([
        z.literal(NETWORK_CONNECTION),
        z.string().check(z.maxLength(260), z.regex(HOST_PATTERN)),
      ]),
    )
    .check(z.maxLength(20)),
})

export type ExtensionPermissions = z.infer<typeof permissionsSchema>

export const accountSchema = z.object({
  url: z.string().check(z.minLength(1), z.maxLength(ACCOUNT_URL_MAX)),
  email: z.optional(z.string().check(z.minLength(1), z.maxLength(ACCOUNT_EMAIL_MAX))),
  token: z.string().check(z.minLength(1), z.maxLength(ACCOUNT_TOKEN_MAX)),
})

export const initializeParams = z.object({
  apiVersion: z.int(),
  apiMinor: z.int(),
  appVersion: z.string().check(z.maxLength(50)),
})
export const initializeResult = z.object({ apiVersion: z.int() })

export const activateParams = z.object({
  extension: extensionId,
  version: z.string().check(z.minLength(1), z.maxLength(50)),
  // The extension's folder and its entry file inside it, both checked by the manifest
  location: z.string().check(z.minLength(1), z.maxLength(4096)),
  main: z.string().check(z.minLength(1), z.maxLength(200)),
  // The connector ids the manifest declares; the extension may register only these
  connectors: z.array(connectorId).check(z.maxLength(20)),
  permissions: permissionsSchema,
})
// The ids it registered
export const activateResult = z.object({ connectors: z.array(connectorId) })

export const deactivateParams = z.object({ extension: extensionId })

export const currentUserParams = z.object({ connector: connectorId, account: accountSchema })
export type CurrentUserParams = z.infer<typeof currentUserParams>

export const itemsParams = z.object({
  connector: connectorId,
  view: z.string().check(z.minLength(1), z.maxLength(64)),
  account: accountSchema,
})
export type ItemsParams = z.infer<typeof itemsParams>

const userSchema = z.object({
  username: z.optional(z.string().check(z.maxLength(200))),
  name: z.string().check(z.maxLength(200)),
})

// What a connector call answers: the implementation's own result. The items are only checked to be a
// list here; the daemon reads each one against the view (`viewItemSchema`, its kind, the ceiling)
export const currentUserResult = z.union([
  z.object({ ok: z.literal(true), value: userSchema }),
  z.object({ ok: z.literal(false), error: failureSchema }),
])

export const itemsResult = z.union([
  z.object({ ok: z.literal(true), value: z.array(z.unknown()) }),
  z.object({ ok: z.literal(false), error: failureSchema }),
])
