import { readdir, readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  EXTENSION_L10N_FILES,
  type ExtensionCandidate,
  type ExtensionFinder,
  type ExtensionL10n,
  type ImplicitSource,
  implicitManifest,
  type Logger,
  MANIFEST_FILE,
  parseExtensionL10n,
  SOURCE_FILE,
  silentLogger,
} from '@dck/core'

export { MANIFEST_FILE }

export interface FolderEntry {
  readonly name: string
  readonly isDirectory: boolean
}

export interface ExtensionFiles {
  // Undefined when the folder does not exist or cannot be listed
  readDir(path: string): Promise<readonly FolderEntry[] | undefined>
  // Undefined when the file cannot be read
  readFile(path: string): Promise<string | undefined>
}

export interface FileExtensionFinderOptions {
  // The user's extensions folder: each direct subfolder with a manifest is an installed extension
  readonly installedDir: string
  // The user's own files in the app's config directory
  readonly globalDir: string
  // The `.dck` folder of the current repository, already resolved by the caller
  readonly repositoryDir?: string
  readonly implicit: {
    readonly apiVersion: number
    readonly appVersion: string
    // Contribution point id to the name of the folder that holds it in a global or repository folder
    readonly points: Readonly<Record<string, string>>
  }
  readonly fs?: ExtensionFiles
  readonly logger?: Logger
}

const isDirectory = (path: string) =>
  stat(path).then(
    (stats) => stats.isDirectory(),
    () => false,
  )

const nodeFiles: ExtensionFiles = {
  async readDir(path) {
    const entries = await readdir(path, { withFileTypes: true }).catch(() => undefined)
    if (entries === undefined) return undefined
    return Promise.all(
      entries.map(async (entry) => ({
        name: entry.name,
        // A linked folder (an extension under development) counts as a folder
        isDirectory:
          entry.isDirectory() ||
          (entry.isSymbolicLink() && (await isDirectory(join(path, entry.name)))),
      })),
    )
  },
  readFile: (path) => readFile(path, 'utf8').catch(() => undefined),
}

// Code unit order, so the result does not depend on the locale or on the file system
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

const MAX_LEVELS = 32

// The folder that holds `.git` (a folder, or a file in a linked worktree), walking up from the directory
export async function findRepositoryRoot(
  cwd: string,
  files: ExtensionFiles = nodeFiles,
): Promise<string | undefined> {
  let directory = cwd
  for (let level = 0; level < MAX_LEVELS; level++) {
    const entries = (await files.readDir(directory)) ?? []
    if (entries.some((entry) => entry.name === '.git')) return directory
    const parent = dirname(directory)
    if (parent === directory) return undefined
    directory = parent
  }
  return undefined
}

export function createFileExtensionFinder(options: FileExtensionFinderOptions): ExtensionFinder {
  const files = options.fs ?? nodeFiles
  const logger = options.logger ?? silentLogger

  async function readManifest(file: string): Promise<unknown> {
    const text = await files.readFile(file)
    if (text === undefined) {
      logger.warn('extension manifest unreadable', { file })
      return undefined
    }
    try {
      // Editors on Windows save a byte order mark that JSON.parse refuses
      return JSON.parse(text.replace(/^\uFEFF/, ''))
    } catch {
      // V8's message quotes the text, which could be anything a link points at
      logger.warn('extension manifest is not valid json', { file })
      return undefined
    }
  }

  // The install's record; an unreadable one binds the approval to the folder, as a hand-made copy does
  async function readRecord(file: string): Promise<unknown> {
    const text = await files.readFile(file)
    if (text === undefined) return undefined
    try {
      return JSON.parse(text)
    } catch {
      logger.warn('extension install record is not valid json', { file })
      return undefined
    }
  }

  // Read in full before parsing, so the parser stays synchronous and shared with the install
  async function l10nIn(location: string): Promise<ExtensionL10n | undefined> {
    const texts = new Map<string, string>()
    for (const path of Object.values(EXTENSION_L10N_FILES)) {
      const text = await files.readFile(join(location, ...path.split('/')))
      if (text !== undefined) texts.set(path, text)
    }
    return texts.size === 0 ? undefined : parseExtensionL10n((path) => texts.get(path))
  }

  async function installed(): Promise<ExtensionCandidate[]> {
    const entries = (await files.readDir(options.installedDir)) ?? []
    const folders = entries
      // A hidden folder is an install or a removal in progress, never an extension
      .filter((entry) => entry.isDirectory && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort(byName)
    const candidates: ExtensionCandidate[] = []
    for (const name of folders) {
      const location = join(options.installedDir, name)
      const content = (await files.readDir(location)) ?? []
      if (!content.some((entry) => entry.name === MANIFEST_FILE)) continue
      const manifest = await readManifest(join(location, MANIFEST_FILE))
      const l10n = await l10nIn(location)
      const record = content.some((entry) => entry.name === SOURCE_FILE)
        ? await readRecord(join(location, SOURCE_FILE))
        : undefined
      candidates.push({
        source: 'installed',
        location,
        manifest,
        ...(l10n && { l10n }),
        ...(record !== undefined && { record }),
      })
    }
    return candidates
  }

  async function implicit(
    source: ImplicitSource,
    location: string | undefined,
  ): Promise<ExtensionCandidate[]> {
    const entries = location === undefined ? undefined : await files.readDir(location)
    if (location === undefined || entries === undefined) return []
    const folders = new Set(entries.filter((entry) => entry.isDirectory).map((entry) => entry.name))
    const contributes = Object.fromEntries(
      Object.entries(options.implicit.points)
        .filter(([, folder]) => folders.has(folder))
        .sort(([a], [b]) => byName(a, b)),
    )
    // A folder that holds nothing this version knows is not listed as an empty extension
    if (Object.keys(contributes).length === 0) return []
    const { apiVersion, appVersion } = options.implicit
    const manifest = implicitManifest({ source, apiVersion, appVersion, contributes })
    return [{ source, location, manifest }]
  }

  return {
    async find() {
      return [
        ...(await installed()),
        ...(await implicit('global', options.globalDir)),
        ...(await implicit('repository', options.repositoryDir)),
      ]
    },
  }
}
