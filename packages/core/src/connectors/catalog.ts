import {
  type BuiltInConnector,
  builtInExtensions,
  CONTRIBUTION_POINTS,
  EXTENSION_API_VERSION,
} from '../extensions/built-in.ts'
import { contributionsFor, loadExtensions } from '../extensions/load.ts'
import type { DisabledConnector } from '../ports/connections.ts'
import { type Connector, connectorsPoint } from './connector.ts'

export interface ConnectorCatalog {
  // Enabled: these are drawn and connected
  readonly ready: readonly Connector[]
  // Their extension is disabled
  readonly disabled: readonly DisabledConnector[]
}

export interface ConnectorCatalogOptions {
  readonly appVersion: string
  // The connectors of the registry, each declared by its built-in extension with its code beside it
  readonly connectors: readonly BuiltInConnector[]
  // The `extensions.disabled` setting
  readonly disabled: ReadonlySet<string>
}

// Only built-in extensions may declare a connector, so the other sources are not read here
export function connectorCatalog(options: ConnectorCatalogOptions): ConnectorCatalog {
  const report = loadExtensions({
    candidates: builtInExtensions(options.appVersion, options.connectors),
    points: CONTRIBUTION_POINTS,
    disabled: options.disabled,
    apiVersion: EXTENSION_API_VERSION,
    appVersion: options.appVersion,
  })
  const ready = contributionsFor(report, connectorsPoint).flatMap(
    (contribution) => contribution.declaration,
  )
  const disabled = report.disabled.flatMap((extension) => {
    const parsed = connectorsPoint.schema.safeParse(extension.declarations.get(connectorsPoint.id))
    if (!parsed.success) return []
    return parsed.data.map(({ id, name }) => ({ extension: extension.manifest.id, id, name }))
  })
  return { ready, disabled }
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
