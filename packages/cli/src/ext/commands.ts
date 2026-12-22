import {
  type ApprovalStore,
  type Approvals,
  type BuiltInConnector,
  builtInExtensions,
  CONTRIBUTION_POINTS,
  contributionCounts,
  EXTENSION_API_VERSION,
  EXTENSION_SOURCES,
  type ExtensionFinder,
  type LoadedExtension,
  type LoadReport,
  loadExtensions,
  needsApproval,
  type SecretStore,
  type Translate,
} from '@dck/core'
import { runApprove } from './approve.ts'
import { type InstallDeps, runInstall } from './install.ts'
import { runRemove } from './remove.ts'
import { align, describeFailure, formatContributions } from './text.ts'

// What happened to the settings file when the disabled list was written
export type SaveDisabled =
  | { readonly kind: 'saved' }
  // Not JSON: it is left as it is rather than replaced by the defaults
  | { readonly kind: 'invalid'; readonly file: string }
  | { readonly kind: 'unwritable'; readonly file: string }

export interface ExtDeps extends InstallDeps {
  readonly finder: ExtensionFinder
  // The ids in the `extensions.disabled` setting
  disabled(): Promise<ReadonlySet<string>>
  // Replaces the `extensions.disabled` setting; a running window picks the change up
  saveDisabled(ids: ReadonlySet<string>): Promise<SaveDisabled>
  readonly appVersion: string
  // The connectors of the registry, each in its own built-in extension
  readonly connectors: readonly BuiltInConnector[]
  // Which code extensions the user allowed to run (`extension-approvals.json`)
  readonly approvals: ApprovalStore
  // Where the window keeps the tokens, so removing an extension takes its connectors' tokens too
  readonly secrets: Pick<SecretStore, 'delete'>
  // DCK_PROFILE, which prefixes the keyring keys
  readonly profile: string | undefined
  // The time an approval is recorded with, as an ISO string
  now(): string
  // Tells a running daemon to read the extensions again; nothing happens when none runs
  reloadDaemon(): Promise<void>
}

interface Io {
  out(text: string): void
  err(text: string): void
  readonly t: Translate
}

const EXIT_OK = 0
const EXIT_FAILED = 1
const EXIT_USAGE = 64

const byPrecedence = (a: LoadedExtension, b: LoadedExtension) =>
  EXTENSION_SOURCES.indexOf(a.source) - EXTENSION_SOURCES.indexOf(b.source) ||
  a.manifest.id.localeCompare(b.manifest.id)

// A code extension the user has not approved is loaded but held back; the list says so in its state
export function formatExtensionList(report: LoadReport, t: Translate): string[] {
  const source = (extension: { source: LoadedExtension['source'] }) =>
    t(`cli.ext.source.${extension.source}`)
  const row = (extension: LoadedExtension, state: string, last: string[] = []) => [
    extension.manifest.id,
    extension.manifest.version,
    source(extension),
    state,
    ...last,
  ]
  const disabled = new Set(report.disabled)
  const pending = new Set(report.pending)
  const stateOf = (extension: LoadedExtension) =>
    disabled.has(extension)
      ? t('cli.ext.state.disabled')
      : pending.has(extension)
        ? t('cli.ext.state.needsApproval')
        : t('cli.ext.state.active')
  const winners = [...report.active, ...pending, ...report.disabled]
    .sort(byPrecedence)
    .map((extension) =>
      row(extension, stateOf(extension), [
        formatContributions(contributionCounts(extension.declarations)),
      ]),
    )
  // A shadowed row also says where it is, because that is the copy the user may want to remove
  const shadowed = [...report.shadowed]
    .sort((a, b) => byPrecedence(a.extension, b.extension))
    .map(({ extension, by }) =>
      row(extension, t('cli.ext.state.shadowed', { source: source(by) }), [extension.location]),
    )
  const lines = align([...winners, ...shadowed])
  if (report.rejected.length === 0) return lines
  const rejected = align(
    report.rejected.map((entry) => [
      entry.location,
      source(entry),
      describeFailure(entry.error, t),
    ]),
  )
  const separator = lines.length === 0 ? [] : ['']
  return [...lines, ...separator, t('cli.ext.rejected'), ...rejected.map((line) => `  ${line}`)]
}

// With the approvals, the list holds back what waits for one, as the window and the daemon do
async function loadReport(deps: ExtDeps, approvals?: Approvals) {
  const [found, disabled] = await Promise.all([deps.finder.find(), deps.disabled()])
  const report = loadExtensions({
    candidates: [...builtInExtensions(deps.appVersion, deps.connectors), ...found],
    points: CONTRIBUTION_POINTS,
    disabled,
    ...(approvals === undefined ? {} : { pending: needsApproval(approvals) }),
    apiVersion: EXTENSION_API_VERSION,
    appVersion: deps.appVersion,
  })
  return { report, disabled }
}

async function list(io: Io, deps: ExtDeps): Promise<number> {
  const { report } = await loadReport(deps, await deps.approvals.read())
  // A refused extension is part of the report, not a failure of the command
  io.out(`${formatExtensionList(report, io.t).join('\n')}\n`)
  return EXIT_OK
}

// An id already in the list can always be enabled again, even when its extension is gone
async function setEnabled(id: string, enabled: boolean, io: Io, deps: ExtDeps): Promise<number> {
  const { report, disabled } = await loadReport(deps)
  const known = [...report.active, ...report.disabled].some(
    (extension) => extension.manifest.id === id,
  )
  if (!known && !disabled.has(id)) {
    io.err(`${io.t('cli.ext.unknown', { id })}\n`)
    return EXIT_USAGE
  }
  const next = new Set(disabled)
  if (enabled) next.delete(id)
  else next.add(id)
  if (next.size !== disabled.size) {
    const saved = await deps.saveDisabled(next)
    if (saved.kind !== 'saved') {
      const key =
        saved.kind === 'invalid' ? 'cli.ext.settingsInvalid' : 'cli.ext.settingsUnwritable'
      io.err(`${io.t(key, { file: saved.file })}\n`)
      return EXIT_FAILED
    }
  }
  io.out(`${io.t(enabled ? 'cli.ext.enabled' : 'cli.ext.disabled', { id })}\n`)
  return EXIT_OK
}

// What changes the code a daemon may run: it reads the extensions again right after
const CHANGES_CODE = new Set(['install', 'remove', 'approve'])

export async function runExtCommand(
  args: readonly string[],
  io: Io,
  deps: ExtDeps,
): Promise<number> {
  const code = await dispatch(args, io, deps)
  if (code === EXIT_OK && CHANGES_CODE.has(args[0] ?? '')) await deps.reloadDaemon()
  return code
}

async function dispatch(args: readonly string[], io: Io, deps: ExtDeps): Promise<number> {
  const [subcommand, ...rest] = args
  if (subcommand === 'list' && rest.length === 0) return list(io, deps)
  if (subcommand === 'install') return runInstall(rest, io, deps)
  if (subcommand === 'approve') return runApprove(rest, (await loadReport(deps)).report, io, deps)
  const [id, ...extra] = rest
  if (subcommand === 'remove' && id && extra.length === 0) {
    const { report } = await loadReport(deps)
    return runRemove(id, report, io, deps)
  }
  if ((subcommand === 'enable' || subcommand === 'disable') && id && extra.length === 0) {
    return setEnabled(id, subcommand === 'enable', io, deps)
  }
  io.err(`${io.t('cli.ext.usage')}\n`)
  return subcommand === '--help' ? EXIT_OK : EXIT_USAGE
}
