import { z } from 'zod'
import type { LoadedExtension, LoadReport } from '../extensions/load.ts'
import { type ExtensionPermissions, NETWORK_CONNECTION } from './protocol.ts'

// Kept apart from settings.json, so editing or syncing the settings never grants code
export const APPROVALS_FILE = 'extension-approvals.json'

const text = z.string().min(1).max(2000)

// Where an installed extension came from, as the install recorded it in `.dck-source.json`. What the user
// typed (the npm name, the git address, the folder) is what an approval binds to; the version, the
// integrity and the commit are kept to show, not compared, so an upgrade keeps its approval
export const provenanceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('npm'), name: text, integrity: text.optional() }),
  z.object({ kind: z.literal('git'), url: text, commit: text.optional() }),
  z.object({ kind: z.literal('folder'), path: text }),
  // A folder copied or linked by hand has no record and is approved where it is
  z.object({ kind: z.literal('linked'), location: text }),
])

export type Provenance = z.output<typeof provenanceSchema>

const recordSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('npm'), name: text, integrity: text }),
  z.object({ kind: z.literal('git'), url: text, commit: text }),
  z.object({ kind: z.literal('folder'), path: text }),
])

// The install record beside an installed extension, or its location when there is none or it is not one
export function provenanceOf(record: unknown, location: string): Provenance {
  const parsed = recordSchema.safeParse(record)
  if (!parsed.success) return { kind: 'linked', location }
  const value = parsed.data
  if (value.kind === 'npm') return { kind: 'npm', name: value.name, integrity: value.integrity }
  if (value.kind === 'git') return { kind: 'git', url: value.url, commit: value.commit }
  return { kind: 'folder', path: value.path }
}

const subjectOf = (provenance: Provenance) => {
  if (provenance.kind === 'npm') return provenance.name
  if (provenance.kind === 'git') return provenance.url
  if (provenance.kind === 'folder') return provenance.path
  return provenance.location
}

const sameSource = (a: Provenance, b: Provenance) =>
  a.kind === b.kind && subjectOf(a) === subjectOf(b)

const approvalSchema = z.object({
  version: z.string().max(100),
  main: z.boolean(),
  permissions: z.object({ network: z.array(z.string().max(260)).max(20).default([]) }),
  provenance: provenanceSchema,
  approvedAt: z.string().max(40),
})

export type Approval = z.output<typeof approvalSchema>

const approvalsSchema = z.object({
  version: z.literal(1),
  extensions: z.record(z.string().max(100), approvalSchema),
})

export type Approvals = Readonly<Record<string, Approval>>

export type ParsedApprovals =
  | { readonly kind: 'read'; readonly approvals: Approvals }
  // Not the file this version writes: nothing is approved until the user approves again
  | { readonly kind: 'invalid' }

export function parseApprovals(content: string | undefined): ParsedApprovals {
  if (content === undefined) return { kind: 'read', approvals: {} }
  let raw: unknown
  try {
    raw = JSON.parse(content)
  } catch {
    return { kind: 'invalid' }
  }
  const parsed = approvalsSchema.safeParse(raw)
  return parsed.success ? { kind: 'read', approvals: parsed.data.extensions } : { kind: 'invalid' }
}

export const serializeApprovals = (approvals: Approvals): string =>
  `${JSON.stringify({ version: 1, extensions: approvals }, null, 2)}\n`

// What running an installed extension asks the user for
export interface ApprovalRequest {
  readonly version: string
  readonly main: boolean
  readonly permissions: ExtensionPermissions
  readonly provenance: Provenance
}

export function requestOf(extension: LoadedExtension): ApprovalRequest | undefined {
  const { manifest, provenance } = extension
  if (manifest.main === undefined || provenance === undefined) return undefined
  return {
    version: manifest.version,
    main: true,
    permissions: manifest.permissions ?? { network: [] },
    provenance,
  }
}

// What the request asks beyond the last approval; empty when the approval still holds
export interface ApprovalGrowth {
  // Never approved, or approved when it ran no code
  readonly code: boolean
  // The same id from another source or another address
  readonly source: boolean
  readonly network: readonly string[]
}

export function approvalGrowth(
  approval: Approval | undefined,
  request: ApprovalRequest,
): ApprovalGrowth {
  const approved = new Set(approval?.permissions.network ?? [])
  return {
    code: request.main && approval?.main !== true,
    source: approval !== undefined && !sameSource(approval.provenance, request.provenance),
    network: request.permissions.network.filter((entry) => !approved.has(entry)),
  }
}

export const isCovered = (growth: ApprovalGrowth) =>
  !growth.code && !growth.source && growth.network.length === 0

export function approve(
  approvals: Approvals,
  id: string,
  request: ApprovalRequest,
  approvedAt: string,
): Approvals {
  const approval: Approval = {
    version: request.version,
    main: request.main,
    permissions: { network: [...request.permissions.network] },
    provenance: request.provenance,
    approvedAt,
  }
  return { ...approvals, [id]: approval }
}

export function withoutApproval(approvals: Approvals, id: string): Approvals {
  const { [id]: _removed, ...rest } = approvals
  return rest
}

// A permission in the words the install summary and `dck ext approve` use
export type PermissionLine =
  | { readonly kind: 'code' }
  | { readonly kind: 'connection' }
  | { readonly kind: 'host'; readonly host: string }

export function permissionLines(request: ApprovalRequest): readonly PermissionLine[] {
  return [
    ...(request.main ? [{ kind: 'code' } as const] : []),
    ...request.permissions.network.map((entry) =>
      entry === NETWORK_CONNECTION
        ? ({ kind: 'connection' } as const)
        : ({ kind: 'host', host: entry } as const),
    ),
  ]
}

export interface ApprovedReport extends LoadReport {
  // Enabled code extensions whose approval is missing or no longer covers what they ask
  readonly pending: readonly LoadedExtension[]
}

// Takes the code extensions that are not approved out of the active ones, so nothing they contribute is
// used; a disabled one stays disabled whatever its approval
export function applyApprovals(report: LoadReport, approvals: Approvals): ApprovedReport {
  const pending: LoadedExtension[] = []
  const active = report.active.filter((extension) => {
    const request = requestOf(extension)
    if (request === undefined) return true
    const covered = isCovered(approvalGrowth(approvals[extension.manifest.id], request))
    if (!covered) pending.push(extension)
    return covered
  })
  return { ...report, active, pending }
}
