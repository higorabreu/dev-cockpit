import { type Connector, connectorsPoint } from '../connectors/connector.ts'
import { themesPoint } from '../themes/themes-point.ts'
import type { ContributionPoint } from './contribution-points.ts'
import type { ExtensionCandidate } from './load.ts'
import { releaseOf } from './version.ts'

// The manifest API version this build understands
export const EXTENSION_API_VERSION = 1

export const BUILT_IN_EXTENSION_ID = 'dck.built-in'

// Every contribution point this build knows
export const CONTRIBUTION_POINTS: readonly ContributionPoint<unknown>[] = [
  connectorsPoint,
  themesPoint,
]

export interface BuiltInExtensionInfo {
  readonly id: string
  readonly name: string
  readonly description: string
}

interface BuiltInManifest extends BuiltInExtensionInfo {
  readonly contributes: Readonly<Record<string, unknown>>
}

// A connector that ships with the app, in the built-in extension of its own that declares it
export interface BuiltInConnector {
  readonly extension: BuiltInExtensionInfo
  readonly connector: Connector
}

const candidate = (appVersion: string, manifest: BuiltInManifest): ExtensionCandidate => ({
  source: 'built-in',
  location: 'built-in',
  manifest: {
    ...manifest,
    version: appVersion,
    apiVersion: EXTENSION_API_VERSION,
    engines: { dck: `=${releaseOf(appVersion)}` },
  },
})

// Shipped as data and loaded like any other candidate, so built-in and installed share one contract
export function builtInExtension(appVersion: string): ExtensionCandidate {
  return candidate(appVersion, {
    id: BUILT_IN_EXTENSION_ID,
    name: 'Built-in',
    description: 'What ships with the app',
    contributes: {},
  })
}

// Everything that ships with the app, the connectors of the registry included; each one can be disabled
// on its own
export function builtInExtensions(
  appVersion: string,
  connectors: readonly BuiltInConnector[],
): readonly ExtensionCandidate[] {
  return [
    builtInExtension(appVersion),
    ...connectors.map(({ extension, connector }) =>
      candidate(appVersion, { ...extension, contributes: { connectors: [connector] } }),
    ),
  ]
}
