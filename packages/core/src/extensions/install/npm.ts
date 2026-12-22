import { z } from 'zod'
import { isSecureAddress } from '../../connections/url.ts'
import { type ErrorBody, errorBody } from '../../ipc/protocol.ts'
import type { HttpResponse } from '../../ports/http.ts'
import { fail, ok, type Result } from '../../result.ts'
import { isVersion } from '../version.ts'
import type { PackageEntry } from './package.ts'

export const DEFAULT_REGISTRY = 'https://registry.npmjs.org'
// The abbreviated metadata: versions, dependencies and dist, without readmes
export const PACKUMENT_ACCEPT = 'application/vnd.npm.install-v1+json'

export interface NpmRelease {
  readonly name: string
  readonly version: string
  readonly tarball: string
  // `sha512-<base64>`, the only hash the install accepts
  readonly integrity: string
}

const dependencyList = z.record(z.string(), z.string()).optional()
const bundled = z.union([z.array(z.string()), z.boolean()]).optional()

// Only what the install reads; the registry sends much more and it is ignored
const packumentSchema = z.object({
  'dist-tags': z.record(z.string(), z.string()).default({}),
  versions: z.record(
    z.string(),
    z.object({
      dependencies: dependencyList,
      optionalDependencies: dependencyList,
      bundleDependencies: bundled,
      bundledDependencies: bundled,
      dist: z.object({ tarball: z.string(), integrity: z.string().optional() }),
    }),
  ),
})

const SHA512 = /^sha512-[A-Za-z0-9+/]{86}==$/

// A scoped name keeps its @ and encodes its slash, as the registry expects
export const packumentUrl = (registry: string, name: string) =>
  `${registry}/${name.replace('/', '%2f')}`

const hasBundled = (value: readonly string[] | boolean | undefined) =>
  value === true || (Array.isArray(value) && value.length > 0)

function secureTarball(address: string): boolean {
  try {
    return isSecureAddress(new URL(address))
  } catch {
    return false
  }
}

// The version a spec names (an exact version, a dist tag or none for latest), refused before any download
// when it would bring dependencies or cannot be verified
export function pickRelease(
  response: HttpResponse,
  name: string,
  spec: string | undefined,
): Result<NpmRelease, ErrorBody> {
  if (response.status === 404) {
    return fail(errorBody('DCK-EXT-004', `${name} is not in the registry`))
  }
  if (response.status !== 200) {
    return fail(errorBody('DCK-EXT-005', `the registry answered ${response.status} for ${name}`))
  }
  let body: unknown
  try {
    body = JSON.parse(response.body)
  } catch {
    return fail(errorBody('DCK-EXT-005', `the registry answer for ${name} is not JSON`))
  }
  const parsed = packumentSchema.safeParse(body)
  if (!parsed.success) {
    return fail(errorBody('DCK-EXT-005', `the registry answer for ${name} has an unexpected shape`))
  }
  const requested = spec ?? 'latest'
  const version = isVersion(requested) ? requested : parsed.data['dist-tags'][requested]
  const release = version === undefined ? undefined : parsed.data.versions[version]
  if (version === undefined || release === undefined) {
    return fail(errorBody('DCK-EXT-004', `${name} has no version or tag ${requested}`))
  }
  const withDependencies =
    Object.keys(release.dependencies ?? {}).length > 0 ||
    Object.keys(release.optionalDependencies ?? {}).length > 0 ||
    hasBundled(release.bundleDependencies) ||
    hasBundled(release.bundledDependencies)
  if (withDependencies) {
    const detail = `${name}@${version} declares dependencies, which an extension cannot install: bundle them into its main file`
    return fail(errorBody('DCK-EXT-002', detail))
  }
  const integrity = (release.dist.integrity ?? '').split(/\s+/).find((hash) => SHA512.test(hash))
  if (integrity === undefined) {
    return fail(errorBody('DCK-EXT-007', `${name}@${version} has no SHA-512 integrity`))
  }
  if (!secureTarball(release.dist.tarball)) {
    return fail(
      errorBody('DCK-EXT-007', `${name}@${version} has a tarball address that is not secure`),
    )
  }
  return ok({ name, version, tarball: release.dist.tarball, integrity })
}

const PREFIX = 'package/'

// npm packs everything under package/; it is dropped only when every entry has it, so nothing moves up
// a level by accident
export function withoutPackagePrefix(entries: readonly PackageEntry[]): readonly PackageEntry[] {
  if (!entries.every((entry) => entry.path.startsWith(PREFIX))) return entries
  return entries
    .map((entry) => ({ ...entry, path: entry.path.slice(PREFIX.length) }))
    .filter((entry) => entry.path !== '')
}

// The manifest and npm must agree on the version, so `dck ext list` and the registry never disagree
export function checkReleaseVersion(
  manifestVersion: string,
  release: NpmRelease,
): Result<void, ErrorBody> {
  if (manifestVersion === release.version) return ok(undefined)
  const detail = `the manifest says ${manifestVersion} but npm published ${release.name}@${release.version}`
  return fail(errorBody('DCK-EXT-001', detail))
}
