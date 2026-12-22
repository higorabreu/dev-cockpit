import { z } from 'zod'
import { permissionsSchema } from '../extension-host/protocol.ts'
import { type ErrorBody, errorBody } from '../ipc/protocol.ts'
import { fail, ok, type Result } from '../result.ts'
import { isVersion, isVersionRange } from './version.ts'

// Fields this version never accepts: no command runs from a manifest, and activation is inferred from what an
// extension contributes
const REFUSED_FIELDS = ['run', 'activationEvents'] as const

// A file inside the extension's folder that Node loads as JavaScript: no TypeScript, no way out of the folder
const ENTRY_PATTERN = /^(?!\/)(?![a-zA-Z]:)[^\\:*?"<>|]+\.(js|mjs|cjs)$/
const isEntryPath = (path: string) =>
  ENTRY_PATTERN.test(path) && !path.split('/').some((part) => part === '..' || part === '')

export const EXTENSION_ID_MAX = 100
export const EXTENSION_ID_PATTERN = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/

const manifestSchema = z.strictObject({
  id: z
    .string()
    .max(EXTENSION_ID_MAX)
    .regex(EXTENSION_ID_PATTERN, 'must look like owner.name, in lowercase'),
  name: z.string().min(1).max(100),
  version: z.string().refine(isVersion, 'must be a version like 1.2.3'),
  description: z.string().max(300).optional(),
  apiVersion: z.number().int().positive(),
  engines: z.strictObject({
    dck: z.string().refine(isVersionRange, 'must be a range like >=0.3.0'),
  }),
  contributes: z.record(z.string().regex(/^[a-z][a-z0-9-]*$/), z.unknown()).default({}),
  // The code an installed extension runs in the extension host (D112), relative to its folder
  main: z
    .string()
    .max(200)
    .refine(isEntryPath, 'must be a .js, .mjs or .cjs file inside the extension folder')
    .optional(),
  // What the host lets that code reach; approved by the user before it runs
  permissions: z.optional(permissionsSchema),
})

export type Manifest = z.infer<typeof manifestSchema>

const describeIssues = (error: z.ZodError) =>
  error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.join('.') || 'manifest'}: ${issue.message}`)
    .join('; ')

export function parseManifest(input: unknown): Result<Manifest, ErrorBody> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return fail(errorBody('DCK-EXT-001', 'the manifest must be a JSON object'))
  }
  const refused = REFUSED_FIELDS.filter((field) => field in input)
  if (refused.length > 0) {
    return fail(errorBody('DCK-EXT-002', `this version does not support: ${refused.join(', ')}`))
  }
  const parsed = manifestSchema.safeParse(input)
  if (!parsed.success) return fail(errorBody('DCK-EXT-001', describeIssues(parsed.error)))
  if (parsed.data.permissions !== undefined && parsed.data.main === undefined) {
    return fail(errorBody('DCK-EXT-001', 'permissions: only an extension with main asks for them'))
  }
  return ok(parsed.data)
}
