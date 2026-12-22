import { type Approvals, applyApprovals } from '../extension-host/approval.ts'
import {
  type BuiltInConnector,
  builtInExtensions,
  CONTRIBUTION_POINTS,
  EXTENSION_API_VERSION,
} from '../extensions/built-in.ts'
import { contributionsFor, type ExtensionCandidate, loadExtensions } from '../extensions/load.ts'
import type { DisabledConnector } from '../ports/connections.ts'
import { type Connector, connectorsPoint } from './connector.ts'

export interface ConnectorCatalog {
  // Enabled: these are drawn and connected
  readonly ready: readonly Connector[]
  // Their extension is disabled
  readonly disabled: readonly DisabledConnector[]
  // The ready and disabled ones an approved installed extension declares, by connector id: its id names
  // their keyring key
  readonly installed: ReadonlyMap<string, string>
}

export interface ConnectorCatalogOptions {
  readonly appVersion: string
  // The connectors of the registry, each declared by its built-in extension with its code beside it
  readonly connectors: readonly BuiltInConnector[]
  // The `extensions.disabled` setting
  readonly disabled: ReadonlySet<string>
  // The installed extensions found and the user's approvals: only an approved one's connectors are listed
  readonly installed?: readonly ExtensionCandidate[]
  readonly approvals?: Approvals
}

// A connector needs code, so only built-in and installed extensions bring one; the other sources are not read
export function connectorCatalog(options: ConnectorCatalogOptions): ConnectorCatalog {
  const found = (options.installed ?? []).filter(({ source }) => source === 'installed')
  const report = applyApprovals(
    loadExtensions({
      candidates: [...builtInExtensions(options.appVersion, options.connectors), ...found],
      points: CONTRIBUTION_POINTS,
      disabled: options.disabled,
      apiVersion: EXTENSION_API_VERSION,
      appVersion: options.appVersion,
    }),
    options.approvals ?? {},
  )
  const contributions = contributionsFor(report, connectorsPoint)
  const ready = contributions.flatMap((contribution) => contribution.declaration)
  // A disabled extension that is not approved stays out: enabling it would bring nothing yet
  const unapproved = new Set(
    applyApprovals({ ...report, active: report.disabled }, options.approvals ?? {}).pending,
  )
  const declared = report.disabled.flatMap((extension) => {
    if (unapproved.has(extension)) return []
    const parsed = connectorsPoint.schema.safeParse(extension.declarations.get(connectorsPoint.id))
    return parsed.success ? [{ extension, declaration: parsed.data }] : []
  })
  const disabled = declared.flatMap(({ extension, declaration }) =>
    declaration.map(({ id, name }) => ({ extension: extension.manifest.id, id, name })),
  )
  const installed = [...contributions, ...declared].flatMap(({ extension, declaration }) =>
    extension.source === 'installed'
      ? declaration.map(({ id }) => [id, extension.manifest.id] as const)
      : [],
  )
  return { ready, disabled, installed: new Map(installed) }
}

// The connector a view belongs to, among the given ones
export const connectorOfView = (
  connectors: readonly Connector[],
  view: string,
): Connector | undefined =>
  connectors.find((connector) => connector.views.some((candidate) => candidate.id === view))

// The connectors the user has an account on come first, so a service they do not use never sits above one
// they do; each group keeps the order it was given
export function connectedFirst<T extends { readonly id: string }>(
  connectors: readonly T[],
  connected: (id: string) => boolean,
): readonly T[] {
  return [
    ...connectors.filter((connector) => connected(connector.id)),
    ...connectors.filter((connector) => !connected(connector.id)),
  ]
}
