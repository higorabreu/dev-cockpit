import { z } from 'zod'
import { type ErrorCode, errorCodeOf } from '../errors.ts'
import type { ConnectedUser, ConnectionFields } from '../ports/connections.ts'

// The limits of a connector id and of an account's fields, the same at every edge that receives them
export const CONNECTOR_ID_MAX = 32
export const ACCOUNT_URL_MAX = 512
export const ACCOUNT_EMAIL_MAX = 254
export const ACCOUNT_TOKEN_MAX = 512

// What the daemon answers to `connectors.verify` and `connectors.status`. On success the account is the one
// the service keeps (the address's root, a trimmed e-mail), which is what the window stores
export type AccountCheck =
  | { readonly kind: 'none' }
  | { readonly kind: 'connected'; readonly account: ConnectionFields; readonly user: ConnectedUser }
  | { readonly kind: 'error'; readonly url: string | undefined; readonly code: ErrorCode }

export const accountCheckSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({
    kind: z.literal('connected'),
    account: z.object({
      url: z.string().min(1).max(ACCOUNT_URL_MAX),
      email: z.string().min(1).max(ACCOUNT_EMAIL_MAX).optional(),
    }),
    user: z.object({ username: z.string(), name: z.string() }),
  }),
  z.object({ kind: z.literal('error'), url: z.string().optional(), code: z.string() }),
])

// A code this build does not know becomes the generic one, as a view's error does
export function parseAccountCheck(data: unknown): AccountCheck | undefined {
  const parsed = accountCheckSchema.safeParse(data)
  if (!parsed.success) return undefined
  const check = parsed.data
  if (check.kind !== 'error') return check
  return { kind: 'error', url: check.url, code: errorCodeOf({ data: { code: check.code } }) }
}
