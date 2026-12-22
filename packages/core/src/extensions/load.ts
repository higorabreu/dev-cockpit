import { type Provenance, provenanceOf } from '../extension-host/approval.ts'
import {
  type ExtensionL10n,
  type ResolvedTexts,
  resolveExtensionTexts,
} from '../extension-host/texts.ts'
import { type ErrorBody, errorBody } from '../ipc/protocol.ts'
import { fail, ok, type Result } from '../result.ts'
import type { ContributionPoint } from './contribution-points.ts'
import { type Manifest, parseManifest } from './manifest.ts'
import { satisfies } from './version.ts'

// From the lowest to the highest precedence
export const EXTENSION_SOURCES = ['built-in', 'installed', 'global', 'repository'] as const
export type ExtensionSource = (typeof EXTENSION_SOURCES)[number]

export interface ExtensionCandidate {
  readonly source: ExtensionSource
  readonly location: string
  // Whatever the source read, validated here and never trusted
  readonly manifest: unknown
  // The extension's l10n files, for the `%key%` texts of what it contributes
  readonly l10n?: ExtensionL10n
  // The install record beside an installed extension (`.dck-source.json`), unchecked
  readonly record?: unknown
}

export interface LoadedExtension {
  readonly manifest: Manifest
  readonly source: ExtensionSource
  readonly location: string
  // What the extension declared for each contribution point it uses, already validated
  readonly declarations: ReadonlyMap<string, unknown>
  // Where an installed extension came from, which its approval to run code is bound to
  readonly provenance?: Provenance
}

export interface ShadowedExtension {
  readonly extension: LoadedExtension
  readonly by: LoadedExtension
}

export interface RejectedExtension {
  readonly source: ExtensionSource
  readonly location: string
  readonly error: ErrorBody
}

export interface LoadReport {
  // From the lowest to the highest precedence, so a consumer can fold them in order
  readonly active: readonly LoadedExtension[]
  readonly disabled: readonly LoadedExtension[]
  // Code the user has not approved as it is: held out of everything, conflicts included
  readonly pending: readonly LoadedExtension[]
  readonly shadowed: readonly ShadowedExtension[]
  readonly rejected: readonly RejectedExtension[]
}

export interface LoadOptions {
  readonly candidates: readonly ExtensionCandidate[]
  readonly points: readonly ContributionPoint<unknown>[]
  readonly disabled: ReadonlySet<string>
  // Whether an extension waits for the user's approval (`needsApproval`); none does when absent
  readonly pending?: (extension: LoadedExtension) => boolean
  // The manifest API version this build understands and the running app version
  readonly apiVersion: number
  readonly appVersion: string
}

// What ships with the app and the implicit folders use this owner, so an installed extension cannot replace them
const RESERVED_OWNER = 'dck.'

const rank = (source: ExtensionSource) => EXTENSION_SOURCES.indexOf(source)

function validate(
  candidate: ExtensionCandidate,
  options: LoadOptions,
): Result<LoadedExtension, ErrorBody> {
  const parsed = parseManifest(candidate.manifest)
  if (!parsed.ok) return parsed
  const manifest = parsed.value
  if (candidate.source === 'installed' && manifest.id.startsWith(RESERVED_OWNER)) {
    return fail(errorBody('DCK-EXT-001', `${manifest.id}: the dck owner is reserved`))
  }
  // Code runs only from what the user installed: cloning a repository or filling a shared folder never runs it
  if (manifest.main !== undefined && candidate.source !== 'installed') {
    const detail = `${manifest.id}: only an installed extension can run code`
    return fail(errorBody('DCK-EXT-002', detail))
  }
  if (manifest.apiVersion !== options.apiVersion) {
    const detail = `${manifest.id} needs API ${manifest.apiVersion}, this version supports ${options.apiVersion}`
    return fail(errorBody('DCK-EXT-003', detail))
  }
  if (!satisfies(options.appVersion, manifest.engines.dck)) {
    const detail = `${manifest.id} needs dck ${manifest.engines.dck}, this is ${options.appVersion}`
    return fail(errorBody('DCK-EXT-003', detail))
  }
  const declarations = new Map<string, unknown>()
  for (const [pointId, declaration] of Object.entries(manifest.contributes)) {
    const point = options.points.find((candidatePoint) => candidatePoint.id === pointId)
    if (point === undefined) {
      return fail(
        errorBody('DCK-EXT-002', `${manifest.id} uses an unknown contribution point: ${pointId}`),
      )
    }
    if (point.sources !== undefined && !point.sources.includes(candidate.source)) {
      const allowed = point.sources.join(', ')
      const detail = `${manifest.id} contributes ${pointId}, which only ${allowed} extensions can do in this version`
      return fail(errorBody('DCK-EXT-002', detail))
    }
    if (point.needsCode && candidate.source !== 'built-in' && manifest.main === undefined) {
      const detail = `${manifest.id} contributes ${pointId}, which needs code of its own (main)`
      return fail(errorBody('DCK-EXT-002', detail))
    }
    const resolved: ResolvedTexts = point.texts
      ? resolveExtensionTexts(declaration, candidate.l10n)
      : { kind: 'resolved', value: declaration }
    if (resolved.kind === 'refused') {
      const detail = `${manifest.id} contributes.${pointId}: ${resolved.reason}`
      return fail(errorBody('DCK-EXT-001', detail))
    }
    const checked = point.schema.safeParse(resolved.value)
    if (!checked.success) {
      const reason = checked.error.issues[0]?.message ?? 'invalid'
      return fail(errorBody('DCK-EXT-001', `${manifest.id} contributes.${pointId}: ${reason}`))
    }
    declarations.set(pointId, checked.data)
  }
  const { source, location } = candidate
  const provenance =
    source === 'installed' ? { provenance: provenanceOf(candidate.record, location) } : {}
  return ok({ manifest, source, location, declarations, ...provenance })
}

const byPrecedence = (a: LoadedExtension, b: LoadedExtension) =>
  rank(a.source) - rank(b.source) || a.manifest.id.localeCompare(b.manifest.id)

// The same id from several sources: the highest source wins and the others are listed as shadowed
export function loadExtensions(options: LoadOptions): LoadReport {
  const rejected: RejectedExtension[] = []
  const byId = new Map<string, LoadedExtension[]>()
  for (const candidate of options.candidates) {
    const result = validate(candidate, options)
    if (!result.ok) {
      rejected.push({ source: candidate.source, location: candidate.location, error: result.error })
      continue
    }
    const id = result.value.manifest.id
    byId.set(id, [...(byId.get(id) ?? []), result.value])
  }

  const winners: LoadedExtension[] = []
  const shadowed: ShadowedExtension[] = []
  for (const [id, group] of byId) {
    const [winner, ...others] = [...group].sort(
      (a, b) => rank(b.source) - rank(a.source) || a.location.localeCompare(b.location),
    )
    if (winner === undefined) continue
    winners.push(winner)
    for (const other of others) {
      if (other.source === winner.source) {
        const error = errorBody('DCK-EXT-001', `duplicate id ${id} in the same source`)
        rejected.push({ source: other.source, location: other.location, error })
      } else shadowed.push({ extension: other, by: winner })
    }
  }

  const ordered = winners.sort(byPrecedence)
  const isPending = (extension: LoadedExtension) => options.pending?.(extension) ?? false
  const isDisabled = (extension: LoadedExtension) => options.disabled.has(extension.manifest.id)
  // What ships with the app and code keep their ids while disabled, so every reader names the same owner
  // for a connector whatever the user disabled (the daemon reads no settings) and a token typed for one
  // extension never reaches another's code. What waits for approval takes no id, so installing one never
  // knocks out an approved one
  const keepsIds = (extension: LoadedExtension) =>
    extension.source === 'built-in' || extension.manifest.main !== undefined
  const kept = new Set(
    withoutConflicts(
      ordered.filter(
        (extension) => !isPending(extension) && (!isDisabled(extension) || keepsIds(extension)),
      ),
      options.points,
      rejected,
    ),
  )
  const loaded = ordered.filter(
    (extension) =>
      !isPending(extension) &&
      (kept.has(extension) || (isDisabled(extension) && !keepsIds(extension))),
  )
  return {
    active: loaded.filter((extension) => !isDisabled(extension)),
    disabled: loaded.filter(isDisabled),
    pending: ordered.filter(isPending),
    shadowed,
    rejected,
  }
}

// Ids two extensions both claim (a view id, for example): the one loaded first keeps it, the later one is refused
function withoutConflicts(
  extensions: readonly LoadedExtension[],
  points: readonly ContributionPoint<unknown>[],
  rejected: RejectedExtension[],
): LoadedExtension[] {
  const earlier = new Map<string, unknown[]>()
  return extensions.filter((extension) => {
    for (const point of points) {
      if (!extension.declarations.has(point.id)) continue
      const reason = point.conflict?.(
        extension.declarations.get(point.id),
        earlier.get(point.id) ?? [],
      )
      if (reason === undefined) continue
      const detail = `${extension.manifest.id} contributes.${point.id}: ${reason}`
      rejected.push({
        source: extension.source,
        location: extension.location,
        error: errorBody('DCK-EXT-001', detail),
      })
      return false
    }
    for (const [pointId, declaration] of extension.declarations)
      earlier.set(pointId, [...(earlier.get(pointId) ?? []), declaration])
    return true
  })
}

export interface Contribution<T> {
  readonly extension: LoadedExtension
  readonly declaration: T
}

// What the active extensions declared for one point, from the lowest to the highest precedence
export function contributionsFor<T>(
  report: LoadReport,
  point: ContributionPoint<T>,
): readonly Contribution<T>[] {
  return report.active.flatMap((extension) => {
    const checked = point.schema.safeParse(extension.declarations.get(point.id))
    return checked.success && extension.declarations.has(point.id)
      ? [{ extension, declaration: checked.data }]
      : []
  })
}
