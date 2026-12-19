import { isVersion } from '../version.ts'

// Where `dck ext install` reads an extension from, told apart by the shape of the argument
export type InstallSource =
  | { readonly kind: 'folder'; readonly path: string }
  // No spec means the latest tag
  | { readonly kind: 'npm'; readonly name: string; readonly spec: string | undefined }

// As npm does, a folder is written as a path, so a bare word is never one
const FOLDER = /^(\.|\/|~|\\|[A-Za-z]:[\\/])/
// npm's rules for a new package name, lowercase and URL safe
const NPM_NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/
const NPM_NAME_MAX = 214
// A dist tag; one starting with a digit would read as a version range, which this version refuses
const DIST_TAG = /^[A-Za-z][A-Za-z0-9._-]*$/

function parseNpm(text: string): InstallSource | undefined {
  const at = text.indexOf('@', 1)
  const name = at < 0 ? text : text.slice(0, at)
  const spec = at < 0 ? undefined : text.slice(at + 1)
  if (name.length > NPM_NAME_MAX || !NPM_NAME.test(name)) return undefined
  if (spec !== undefined && !isVersion(spec) && !DIST_TAG.test(spec)) return undefined
  return { kind: 'npm', name, spec }
}

export function parseInstallSource(text: string): InstallSource | undefined {
  if (FOLDER.test(text)) return { kind: 'folder', path: text }
  return parseNpm(text)
}

// What the install writes beside the extension, so a later update knows where it came from
export type SourceRecord =
  | { readonly kind: 'folder'; readonly path: string }
  | {
      readonly kind: 'npm'
      readonly name: string
      readonly version: string
      readonly integrity: string
      readonly registry: string
    }
