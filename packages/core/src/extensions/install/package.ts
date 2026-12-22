import { type ExtensionL10n, parseExtensionL10n } from '../../extension-host/texts.ts'
import { type ErrorBody, errorBody } from '../../ipc/protocol.ts'
import { fail, ok, type Result } from '../../result.ts'

// What a source holds, read into memory before anything is checked or written
export type PackageEntry =
  | { readonly kind: 'file'; readonly path: string; readonly bytes: Uint8Array }
  | { readonly kind: 'directory'; readonly path: string }
  // A symbolic or hard link
  | { readonly kind: 'link'; readonly path: string }
  // A device, a pipe or anything else that is not a plain file: never installed
  | { readonly kind: 'other'; readonly path: string }

export interface PackageFile {
  // Relative, with `/` between folders
  readonly path: string
  readonly bytes: Uint8Array
}

export const PACKAGE_LIMITS = {
  files: 500,
  bytes: 10 * 1024 * 1024,
  path: 255,
  depth: 16,
  // A compressed tarball as downloaded, and the archive once inflated, headers and padding included
  download: 10 * 1024 * 1024,
  archive: 12 * 1024 * 1024,
} as const

export const MANIFEST_FILE = 'dck-extension.json'
// Where the install records the source; a package may not bring its own
export const SOURCE_FILE = '.dck-source.json'

// Characters Windows refuses in a name, and the names it reserves for devices, with or without an extension
const FORBIDDEN = /[<>:"|?*\\]/
const hasControl = (text: string) => [...text].some((char) => char < ' ' || char === '\u007f')
const DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i

const unsafe = (detail: string) => fail(errorBody('DCK-EXT-006', detail))

function segmentProblem(segment: string): string | undefined {
  if (segment === '' || segment === '.' || segment === '..') return 'an empty, . or .. folder'
  if (FORBIDDEN.test(segment) || hasControl(segment)) return 'a character that is not allowed'
  if (segment.endsWith('.') || segment.endsWith(' ')) return 'a name ending in a dot or a space'
  if (DEVICE.test(segment)) return 'a reserved device name'
  return undefined
}

function pathProblem(path: string): string | undefined {
  if (path.length > PACKAGE_LIMITS.path)
    return `a path longer than ${PACKAGE_LIMITS.path} characters`
  if (path.startsWith('/')) return 'an absolute path'
  const segments = path.split('/')
  if (segments.length > PACKAGE_LIMITS.depth)
    return `more than ${PACKAGE_LIMITS.depth} nested folders`
  for (const segment of segments) {
    const problem = segmentProblem(segment)
    if (problem !== undefined) return problem
  }
  return undefined
}

// Case and Unicode composition differ on macOS and Windows file systems, so two such names would clash there
const foldKey = (path: string) => path.normalize('NFC').toLowerCase()

const parentsOf = (path: string) =>
  path
    .split('/')
    .slice(0, -1)
    .map((_, index, segments) => segments.slice(0, index + 1).join('/'))

// Every path is portable and inside the package, nothing is a link, and the limits hold; returns the files
export function checkPackage(
  entries: readonly PackageEntry[],
): Result<readonly PackageFile[], ErrorBody> {
  const files: PackageFile[] = []
  const fileKeys = new Set<string>()
  const folderKeys = new Set<string>()
  let bytes = 0
  for (const entry of entries) {
    // A folder entry may end with a slash
    const path = entry.kind === 'directory' ? entry.path.replace(/\/$/, '') : entry.path
    const shown = JSON.stringify(path)
    if (entry.kind === 'link') return unsafe(`${shown} is a link`)
    if (entry.kind === 'other') return unsafe(`${shown} is a special file`)
    const problem = pathProblem(path)
    if (problem !== undefined) return unsafe(`${shown} has ${problem}`)
    for (const parent of parentsOf(path)) folderKeys.add(foldKey(parent))
    if (entry.kind === 'directory') {
      folderKeys.add(foldKey(path))
      continue
    }
    if (path === SOURCE_FILE) return unsafe(`${shown} is reserved for the install`)
    const key = foldKey(path)
    if (fileKeys.has(key)) return unsafe(`${shown} appears twice, ignoring case`)
    fileKeys.add(key)
    files.push({ path, bytes: entry.bytes })
    bytes += entry.bytes.length
    if (files.length > PACKAGE_LIMITS.files)
      return unsafe(`more than ${PACKAGE_LIMITS.files} files`)
    if (bytes > PACKAGE_LIMITS.bytes) return unsafe(`more than ${PACKAGE_LIMITS.bytes} bytes`)
  }
  const clash = files.find((file) => folderKeys.has(foldKey(file.path)))
  if (clash !== undefined) {
    return unsafe(`${JSON.stringify(clash.path)} is both a file and a folder, ignoring case`)
  }
  return ok(files)
}

const utf8 = new TextDecoder('utf-8', { fatal: true })

// The extension's texts in the package, parsed but not validated: the loader does that
export const l10nOf = (files: readonly PackageFile[]): ExtensionL10n =>
  parseExtensionL10n((path) => {
    const file = files.find((candidate) => candidate.path === path)
    if (file === undefined) return undefined
    try {
      return utf8.decode(file.bytes)
    } catch {
      return ''
    }
  })

// The manifest at the root of the package, parsed but not validated: the loader does that
export function manifestOf(files: readonly PackageFile[]): Result<unknown, ErrorBody> {
  const file = files.find((candidate) => candidate.path === MANIFEST_FILE)
  if (file === undefined) {
    return fail(errorBody('DCK-EXT-004', `no ${MANIFEST_FILE} at the root of the package`))
  }
  try {
    // Editors on Windows save a byte order mark that JSON.parse refuses
    return ok(JSON.parse(utf8.decode(file.bytes).replace(/^\uFEFF/, '')))
  } catch (error) {
    return fail(errorBody('DCK-EXT-001', `${MANIFEST_FILE} is not valid JSON: ${String(error)}`))
  }
}
