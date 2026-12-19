import { isVersion } from '../version.ts'

// Where `dck ext install` reads an extension from, told apart by the shape of the argument
export type InstallSource =
  | { readonly kind: 'folder'; readonly path: string }
  // No spec means the latest tag
  | { readonly kind: 'npm'; readonly name: string; readonly spec: string | undefined }
  // No ref means the repository's default branch
  | { readonly kind: 'git'; readonly url: string; readonly ref: string | undefined }

// As npm does, a folder is written as a path, so a bare word is never one
const FOLDER = /^(\.|\/|~|\\|[A-Za-z]:[\\/])/
// npm's rules for a new package name, lowercase and URL safe
const NPM_NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/
const NPM_NAME_MAX = 214
// A dist tag; one starting with a digit would read as a version range, which this version refuses
const DIST_TAG = /^[A-Za-z][A-Za-z0-9._-]*$/

// Only https and ssh reach a repository; plain http, file, git:// and ext:: are refused here and by git
const GIT_SCHEMES = new Set(['https:', 'ssh:'])
// The scp form of ssh, user@host:path, with no option hiding in the host
const SCP = /^[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9.-]*:[^\s:-]/
// A branch or a tag; never an option, never a step up
const REF = /^[A-Za-z0-9._][A-Za-z0-9._/-]{0,199}$/

function parseGit(text: string): InstallSource | undefined {
  const hash = text.indexOf('#')
  const url = hash < 0 ? text : text.slice(0, hash)
  const ref = hash < 0 ? undefined : text.slice(hash + 1)
  if (ref !== undefined && (!REF.test(ref) || ref.includes('..'))) return undefined
  if (/\s/.test(url)) return undefined
  if (SCP.test(url)) return { kind: 'git', url, ref }
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return undefined
  }
  if (!GIT_SCHEMES.has(parsed.protocol) || parsed.hostname === '' || parsed.search !== '') {
    return undefined
  }
  // ssh would read a user or a host starting with a dash as an option
  if (parsed.username.startsWith('-') || parsed.hostname.startsWith('-')) return undefined
  // A password would be stored in the source record and shown by git; an ssh user is fine
  if (parsed.password !== '' || (parsed.protocol === 'https:' && parsed.username !== '')) {
    return undefined
  }
  return { kind: 'git', url, ref }
}

const looksLikeAddress = (text: string) => /^[A-Za-z][A-Za-z0-9+.-]*:/.test(text) || SCP.test(text)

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
  if (looksLikeAddress(text)) return parseGit(text)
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
  | {
      readonly kind: 'git'
      readonly url: string
      readonly ref?: string
      readonly commit: string
    }
