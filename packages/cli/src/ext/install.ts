import {
  builtInExtensions,
  CONTRIBUTION_POINTS,
  checkPackage,
  checkReleaseVersion,
  type ErrorBody,
  type ExtensionFolders,
  errorBody,
  errorCodeOf,
  fail,
  type GitSnapshot,
  type HttpClient,
  type InstallChange,
  type InstallPlan,
  type InstallSource,
  type NpmRelease,
  ok,
  PACKUMENT_ACCEPT,
  type PackageEntry,
  packumentUrl,
  parseInstallSource,
  pickRelease,
  planInstall,
  type Result,
  readTar,
  type SourceRecord,
  type TarballDownload,
  type Translate,
  withoutPackagePrefix,
} from '@dck/core'
import { EXIT } from '../exit-codes.ts'
import type { ExtDeps } from './commands.ts'
import { describeFailure, formatContributions, printable } from './text.ts'

interface Io {
  out(text: string): void
  err(text: string): void
  readonly t: Translate
}

export interface InstallDeps {
  readonly folders: ExtensionFolders
  readonly http: HttpClient
  readonly tarballs: TarballDownload
  readonly git: GitSnapshot
  // The `extensions.registry` setting
  registry(): Promise<string>
  // True when stdin is a terminal the user can answer on
  readonly interactive: boolean
  ask(question: string): Promise<string>
}

// What a source brought, before any check
interface Fetched {
  readonly entries: readonly PackageEntry[]
  readonly record: SourceRecord
  // How the summary names the source
  readonly from: string
  // What npm published, which the manifest must agree with
  readonly release?: NpmRelease
}

const YES_FLAGS = new Set(['--yes', '-y'])
// Both languages' words are accepted in both, so a habit from one never reads as a refusal
const AFFIRMATIVE = new Set(['y', 'yes', 's', 'sim'])

async function fromFolder(
  path: string,
  deps: InstallDeps,
  t: Translate,
): Promise<Result<Fetched, ErrorBody>> {
  const read = await deps.folders.read(path)
  if (!read.ok) return read
  const { location, entries } = read.value
  return ok({
    entries,
    record: { kind: 'folder', path: location },
    from: t('cli.ext.install.from.folder', { path: location }),
  })
}

// The registry is read over HTTPS and the tarball checked before it is opened; npm itself never runs
async function fromNpm(
  name: string,
  spec: string | undefined,
  deps: InstallDeps,
  t: Translate,
): Promise<Result<Fetched, ErrorBody>> {
  const registry = await deps.registry()
  const answer = await deps.http.get({
    url: packumentUrl(registry, name),
    headers: { accept: PACKUMENT_ACCEPT },
  })
  if (!answer.ok) return fail(errorBody('DCK-EXT-005', `${registry}: ${answer.error.message}`))
  const release = pickRelease(answer.value, name, spec)
  if (!release.ok) return release
  const { version, integrity, tarball } = release.value
  const archive = await deps.tarballs.download(tarball, integrity)
  if (!archive.ok) return archive
  const entries = readTar(archive.value)
  if (!entries.ok) return entries
  return ok({
    entries: withoutPackagePrefix(entries.value),
    record: { kind: 'npm', name, version, integrity, registry },
    from: t('cli.ext.install.from.npm', { name, version, registry: new URL(registry).host }),
    release: release.value,
  })
}

// The commit's tree comes as an archive from a clone in a temporary folder, so nothing is checked out
async function fromGit(
  url: string,
  ref: string | undefined,
  deps: InstallDeps,
  t: Translate,
): Promise<Result<Fetched, ErrorBody>> {
  const snapshot = await deps.git.snapshot(url, ref)
  if (!snapshot.ok) return snapshot
  const { archive, commit } = snapshot.value
  const entries = readTar(archive)
  if (!entries.ok) return entries
  const short = commit.slice(0, 12)
  return ok({
    entries: entries.value,
    record: ref === undefined ? { kind: 'git', url, commit } : { kind: 'git', url, ref, commit },
    from:
      ref === undefined
        ? t('cli.ext.install.from.git', { url, commit: short })
        : t('cli.ext.install.from.gitRef', { url, ref, commit: short }),
  })
}

function fetchSource(source: InstallSource, deps: InstallDeps, t: Translate) {
  if (source.kind === 'folder') return fromFolder(source.path, deps, t)
  if (source.kind === 'git') return fromGit(source.url, source.ref, deps, t)
  return fromNpm(source.name, source.spec, deps, t)
}

function changeLine(change: InstallChange, t: Translate): string | undefined {
  if (change.kind === 'new') return undefined
  return t(`cli.ext.install.change.${change.kind}`, { version: change.from })
}

function question(plan: InstallPlan, t: Translate): string {
  const { id, version } = plan.manifest
  const { change } = plan
  if (change.kind === 'new') return t('cli.ext.install.ask.new', { id, version })
  if (change.kind === 'reinstall') return t('cli.ext.install.ask.reinstall', { id, version })
  return t('cli.ext.install.ask.replace', { id, version, from: change.from })
}

export function formatInstallSummary(
  plan: InstallPlan,
  fetched: { readonly from: string; readonly location: string },
  t: Translate,
): string[] {
  const { manifest } = plan
  const labels = {
    from: t('cli.ext.install.label.from'),
    adds: t('cli.ext.install.label.adds'),
    into: t('cli.ext.install.label.into'),
  }
  const width = Math.max(...Object.values(labels).map((label) => label.length))
  const field = (label: string, value: string) => `  ${label.padEnd(width)}  ${value}`
  const adds =
    plan.contributions.length === 0
      ? t('cli.ext.install.addsNothing')
      : formatContributions(plan.contributions)
  const change = changeLine(plan.change, t)
  return [
    `${manifest.id} ${manifest.version}  ${manifest.name}`,
    ...(manifest.description === undefined ? [] : [`  ${manifest.description}`]),
    field(labels.from, fetched.from),
    field(labels.adds, adds),
    field(labels.into, fetched.location),
    ...(change === undefined ? [] : [`  ${change}`]),
  ].map(printable)
}

// The source could not be reached: the network, the registry or a missing git; anything else is a refusal
const UNREACHABLE = new Set(['DCK-EXT-005', 'DCK-GIT-005'])
const exitFor = (error: ErrorBody) =>
  UNREACHABLE.has(errorCodeOf(error)) ? EXIT.unavailable : EXIT.failed

export async function runInstall(args: readonly string[], io: Io, deps: ExtDeps): Promise<number> {
  const { t } = io
  const yes = args.some((arg) => YES_FLAGS.has(arg))
  const positional = args.filter((arg) => !YES_FLAGS.has(arg))
  const [text, ...extra] = positional
  if (text === undefined || extra.length > 0) {
    io.err(`${t('cli.ext.usage')}\n`)
    return EXIT.usage
  }
  const source = parseInstallSource(text)
  if (source === undefined) {
    io.err(`${t('cli.ext.install.badSource', { source: printable(text) })}\n`)
    return EXIT.usage
  }
  // Checked before anything is fetched, so a script without --yes learns it at once
  if (!yes && !deps.interactive) {
    io.err(`${t('cli.ext.install.needsYes')}\n`)
    return EXIT.usage
  }

  const failed = (error: ErrorBody) => {
    io.err(`${describeFailure(error, t)}\n`)
    return exitFor(error)
  }
  const fetched = await fetchSource(source, deps, t)
  if (!fetched.ok) return failed(fetched.error)
  const files = checkPackage(fetched.value.entries)
  if (!files.ok) return failed(files.error)
  const [found, disabled] = await Promise.all([deps.finder.find(), deps.disabled()])
  const plan = planInstall({
    files: files.value,
    source: fetched.value.record,
    candidates: [...builtInExtensions(deps.appVersion, deps.connectors), ...found],
    points: CONTRIBUTION_POINTS,
    disabled,
    appVersion: deps.appVersion,
    locationOf: deps.folders.locationOf,
  })
  if (!plan.ok) return failed(plan.error)
  const { release } = fetched.value
  const agreed =
    release === undefined
      ? ok(undefined)
      : checkReleaseVersion(plan.value.manifest.version, release)
  if (!agreed.ok) return failed(agreed.error)

  const { id, version } = plan.value.manifest
  const location = deps.folders.locationOf(id)
  io.out(
    `${formatInstallSummary(plan.value, { from: fetched.value.from, location }, t).join('\n')}\n`,
  )
  if (!yes) {
    const answer = await deps.ask(printable(question(plan.value, t)))
    if (!AFFIRMATIVE.has(answer.trim().toLowerCase())) {
      io.out(`${t('cli.ext.install.declined')}\n`)
      return EXIT.failed
    }
  }

  const written = await deps.folders.install(id, plan.value.files, plan.value.replacing)
  if (!written.ok) return failed(written.error)
  io.out(`${printable(t('cli.ext.install.done', { id, version }))}\n`)
  if (plan.value.disabled) io.out(`${printable(t('cli.ext.install.stillDisabled', { id }))}\n`)
  return EXIT.ok
}
