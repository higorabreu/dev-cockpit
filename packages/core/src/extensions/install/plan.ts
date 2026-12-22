import { type ErrorBody, errorBody } from '../../ipc/protocol.ts'
import { fail, ok, type Result } from '../../result.ts'
import { EXTENSION_API_VERSION } from '../built-in.ts'
import {
  type ContributionCount,
  type ContributionPoint,
  contributionCounts,
} from '../contribution-points.ts'
import {
  type ExtensionCandidate,
  type LoadedExtension,
  type LoadReport,
  loadExtensions,
} from '../load.ts'
import { type Manifest, parseManifest } from '../manifest.ts'
import { compareVersions } from '../version.ts'
import { l10nOf, manifestOf, type PackageFile, SOURCE_FILE } from './package.ts'
import type { SourceRecord } from './source.ts'

export type InstallChange =
  | { readonly kind: 'new' }
  | { readonly kind: 'reinstall' | 'upgrade' | 'downgrade'; readonly from: string }

export interface InstallPlan {
  readonly manifest: Manifest
  readonly contributions: readonly ContributionCount[]
  readonly change: InstallChange
  // The folder of the copy this install replaces; it may be named otherwise when it was copied by hand
  readonly replacing: string | undefined
  // The id is in `extensions.disabled`, so the extension stays off after the install
  readonly disabled: boolean
  // The package's files and the source record, ready to write
  readonly files: readonly PackageFile[]
}

export interface InstallOptions {
  readonly files: readonly PackageFile[]
  readonly source: SourceRecord
  // The built-in extensions and what the finder found, as `dck ext list` reads them
  readonly candidates: readonly ExtensionCandidate[]
  readonly points: readonly ContributionPoint<unknown>[]
  readonly disabled: ReadonlySet<string>
  readonly appVersion: string
  // The folder an installed extension with this id goes to
  locationOf(id: string): string
}

const idOf = (manifest: unknown) =>
  typeof manifest === 'object' && manifest !== null && 'id' in manifest ? manifest.id : undefined

const load = (candidates: readonly ExtensionCandidate[], options: InstallOptions): LoadReport =>
  loadExtensions({
    candidates,
    points: options.points,
    disabled: options.disabled,
    apiVersion: EXTENSION_API_VERSION,
    appVersion: options.appVersion,
  })

function changeFrom(current: LoadedExtension | undefined, version: string): InstallChange {
  if (current === undefined) return { kind: 'new' }
  const order = compareVersions(version, current.manifest.version)
  const kind = order === 0 ? 'reinstall' : order > 0 ? 'upgrade' : 'downgrade'
  return { kind, from: current.manifest.version }
}

const encoder = new TextEncoder()

// Runs the loader as it will run after the install, so the package is refused exactly as `dck ext list`
// would refuse it, and nothing is written for a package that would not load
export function planInstall(options: InstallOptions): Result<InstallPlan, ErrorBody> {
  const raw = manifestOf(options.files)
  if (!raw.ok) return raw
  const parsed = parseManifest(raw.value)
  if (!parsed.ok) return parsed
  const id = parsed.value.id
  const location = options.locationOf(id)
  const main = parsed.value.main
  if (main !== undefined && !options.files.some((file) => file.path === main)) {
    return fail(errorBody('DCK-EXT-001', `main names ${main}, which is not in the package`))
  }

  const before = load(options.candidates, options)
  const installed = [
    ...before.active,
    ...before.disabled,
    ...before.shadowed.map((s) => s.extension),
  ]
  const current = installed.find(
    (extension) => extension.source === 'installed' && extension.manifest.id === id,
  )
  const brokenAtTarget = before.rejected.some(
    (entry) => entry.source === 'installed' && entry.location === location,
  )
  const replacing = current?.location ?? (brokenAtTarget ? location : undefined)

  // The copy being replaced leaves, so it neither shadows nor duplicates the new one
  const others = options.candidates.filter(
    (candidate) =>
      candidate.source !== 'installed' ||
      (candidate.location !== replacing &&
        candidate.location !== location &&
        idOf(candidate.manifest) !== id),
  )
  const candidate = {
    source: 'installed',
    location,
    manifest: raw.value,
    l10n: l10nOf(options.files),
  } as const
  const after = load([...others, candidate], options)
  const refused = after.rejected.find((entry) => entry.location === location)
  if (refused !== undefined) return fail(refused.error)
  const loaded = [...after.active, ...after.disabled].find(
    (extension) => extension.location === location,
  )
  if (loaded === undefined) throw new Error('invariant: a loaded extension is active or disabled')

  const record = encoder.encode(`${JSON.stringify(options.source, null, 2)}\n`)
  return ok({
    manifest: loaded.manifest,
    contributions: contributionCounts(loaded.declarations),
    change: changeFrom(current, loaded.manifest.version),
    replacing,
    disabled: options.disabled.has(id),
    files: [...options.files, { path: SOURCE_FILE, bytes: record }],
  })
}
