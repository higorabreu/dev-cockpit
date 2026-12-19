import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import {
  type ErrorBody,
  type ExtensionFolders,
  errorBody,
  fail,
  type Logger,
  ok,
  PACKAGE_LIMITS,
  type PackageEntry,
  type Result,
  silentLogger,
} from '@dck/core'

export interface EntryInfo {
  readonly kind: 'file' | 'directory' | 'link' | 'other'
  readonly size: number
}

// The file operations the folders need, so a test can record them or make one fail
export interface FolderSystem {
  // Does not follow a link; `follow` does, for the folder the user named
  info(path: string, follow?: boolean): Promise<EntryInfo>
  list(path: string): Promise<readonly string[]>
  read(path: string): Promise<Uint8Array>
  makeFolder(path: string): Promise<void>
  write(path: string, bytes: Uint8Array): Promise<void>
  rename(from: string, to: string): Promise<void>
  remove(path: string): Promise<void>
}

const kindOf = (stats: { isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean }) =>
  stats.isSymbolicLink()
    ? 'link'
    : stats.isDirectory()
      ? 'directory'
      : stats.isFile()
        ? 'file'
        : 'other'

// Nothing installed keeps a mode from its source, so nothing installed is executable
export const nodeFolderSystem: FolderSystem = {
  async info(path, follow = false) {
    const stats = follow ? await stat(path) : await lstat(path)
    return { kind: kindOf(stats), size: stats.size }
  },
  list: (path) => readdir(path),
  read: (path) => readFile(path),
  makeFolder: async (path) => {
    await mkdir(path, { recursive: true, mode: 0o755 })
  },
  write: (path, bytes) => writeFile(path, bytes, { mode: 0o644, flag: 'wx' }),
  rename: (from, to) => rename(from, to),
  remove: (path) => rm(path, { recursive: true, force: true }),
}

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: the process exists but belongs to someone else
    return (error as { code?: string }).code === 'EPERM'
  }
}

export interface ExtensionFoldersOptions {
  // The user's extensions folder
  readonly installedDir: string
  // What a relative folder is read against
  readonly cwd: string
  readonly logger?: Logger
  readonly system?: FolderSystem
  readonly home?: string
  readonly pid?: number
  isAlive?(pid: number): boolean
  random?(): string
}

// Stages and replaced copies live here, hidden from the finder, and on the same disk so a rename is atomic
const STAGING = '.staging'
const STAGED = /^(install|remove)-(\d+)-/

const codeOf = (error: unknown) => (error as { code?: string }).code ?? String(error)

export function createExtensionFolders(options: ExtensionFoldersOptions): ExtensionFolders {
  const system = options.system ?? nodeFolderSystem
  const logger = options.logger ?? silentLogger
  const pid = options.pid ?? process.pid
  const alive = options.isAlive ?? isAlive
  const random = options.random ?? (() => randomUUID().slice(0, 8))
  const stagingDir = join(options.installedDir, STAGING)
  const locationOf = (name: string) => join(options.installedDir, name)

  function absolute(folder: string): string {
    const home = options.home ?? homedir()
    const expanded = /^~([\\/]|$)/.test(folder) ? join(home, folder.slice(1)) : folder
    return resolve(options.cwd, expanded)
  }

  async function walk(root: string): Promise<Result<readonly PackageEntry[], ErrorBody>> {
    const entries: PackageEntry[] = []
    let files = 0
    let bytes = 0
    const unsafe = (detail: string) => errorBody('DCK-EXT-006', detail)
    async function visit(
      folder: string,
      prefix: string,
      depth: number,
    ): Promise<ErrorBody | undefined> {
      if (depth > PACKAGE_LIMITS.depth) {
        return unsafe(`more than ${PACKAGE_LIMITS.depth} nested folders`)
      }
      const names = [...(await system.list(folder))].sort()
      for (const name of names) {
        // The repository's own data, never part of what a git source brings either
        if (prefix === '' && name === '.git') continue
        const path = prefix === '' ? name : `${prefix}/${name}`
        const full = join(folder, name)
        const info = await system.info(full)
        if (info.kind === 'link' || info.kind === 'other') {
          entries.push(info.kind === 'link' ? { kind: 'link', path } : { kind: 'other', path })
          continue
        }
        if (info.kind === 'directory') {
          entries.push({ kind: 'directory', path })
          // Empty folders count too, so a tree of them cannot keep the walk going
          if (entries.length > PACKAGE_LIMITS.files * 2) {
            return unsafe(`more than ${PACKAGE_LIMITS.files * 2} entries`)
          }
          const problem = await visit(full, path, depth + 1)
          if (problem !== undefined) return problem
          continue
        }
        files += 1
        bytes += info.size
        // Checked before reading, so a huge folder is never loaded
        if (files > PACKAGE_LIMITS.files) return unsafe(`more than ${PACKAGE_LIMITS.files} files`)
        if (bytes > PACKAGE_LIMITS.bytes) return unsafe(`more than ${PACKAGE_LIMITS.bytes} bytes`)
        entries.push({ kind: 'file', path, bytes: await system.read(full) })
      }
      return undefined
    }
    const problem = await visit(root, '', 1)
    return problem === undefined ? ok(entries) : fail(problem)
  }

  async function removeStale(): Promise<void> {
    const names = await system.list(stagingDir).catch(() => [])
    for (const name of names) {
      const owner = Number(STAGED.exec(name)?.[2])
      if (!Number.isInteger(owner) || owner === pid || alive(owner)) continue
      const folder = join(stagingDir, name)
      await system.remove(folder).then(
        () => logger.info('stale extension staging removed', { folder }),
        (error: unknown) =>
          logger.warn('stale extension staging not removed', { folder, error: String(error) }),
      )
    }
  }

  async function write(stage: string, path: string, bytes: Uint8Array): Promise<void> {
    const target = join(stage, path)
    const inside = relative(stage, target)
    // The package was checked already; a path that still escapes is a bug, never written
    if (inside.startsWith('..') || isAbsolute(inside)) {
      throw new Error(`invariant: package path escapes the staging folder: ${path}`)
    }
    await system.makeFolder(dirname(target))
    await system.write(target, bytes)
  }

  return {
    locationOf,

    async read(folder) {
      const location = absolute(folder)
      const info = await system.info(location, true).catch(() => undefined)
      if (info === undefined) return fail(errorBody('DCK-EXT-004', `${location} does not exist`))
      if (info.kind !== 'directory') {
        return fail(errorBody('DCK-EXT-004', `${location} is not a folder`))
      }
      try {
        const entries = await walk(location)
        return entries.ok ? ok({ location, entries: entries.value }) : entries
      } catch (error) {
        return fail(errorBody('DCK-EXT-004', `could not read ${location}: ${codeOf(error)}`))
      }
    },

    async install(name, files, replacing) {
      const target = locationOf(name)
      if (replacing !== undefined && dirname(replacing) !== options.installedDir) {
        return fail(errorBody('DCK-EXT-008', `${replacing} is not in the extensions folder`))
      }
      const stage = join(stagingDir, `install-${pid}-${random()}`)
      const failed = async (step: string, error: unknown) => {
        await system
          .remove(stage)
          .catch((cause: unknown) =>
            logger.warn('extension staging not removed', { stage, error: String(cause) }),
          )
        return fail(errorBody('DCK-EXT-008', `${step} ${target}: ${codeOf(error)}`))
      }
      try {
        await system.makeFolder(stagingDir)
        await removeStale()
        await system.makeFolder(stage)
        for (const file of files) await write(stage, file.path, file.bytes)
      } catch (error) {
        return failed('could not stage', error)
      }

      let moved: string | undefined
      if (replacing !== undefined) {
        moved = join(stagingDir, `remove-${pid}-${random()}`)
        try {
          await system.rename(replacing, moved)
        } catch (error) {
          // Another install or a removal took it away meanwhile: there is nothing left to replace
          if (codeOf(error) !== 'ENOENT') return failed('could not move aside', error)
          moved = undefined
        }
      }
      try {
        await system.rename(stage, target)
      } catch (error) {
        if (moved !== undefined && replacing !== undefined) {
          await system.rename(moved, replacing).catch((cause: unknown) =>
            logger.error('replaced extension not restored', {
              from: moved,
              to: replacing,
              error: String(cause),
            }),
          )
        }
        return failed('could not move into', error)
      }
      if (moved !== undefined) {
        const old = moved
        await system
          .remove(old)
          .catch((error: unknown) =>
            logger.warn('replaced extension not removed', { folder: old, error: String(error) }),
          )
      }
      return ok(target)
    },

    async remove(location) {
      if (dirname(location) !== options.installedDir || basename(location).startsWith('.')) {
        return fail(errorBody('DCK-EXT-008', `${location} is not in the extensions folder`))
      }
      const moved = join(stagingDir, `remove-${pid}-${random()}`)
      try {
        await system.makeFolder(stagingDir)
        await removeStale()
        await system.rename(location, moved)
      } catch (error) {
        // Another removal got there first: the outcome the user asked for
        if (codeOf(error) === 'ENOENT') return ok(undefined)
        return fail(errorBody('DCK-EXT-008', `could not remove ${location}: ${codeOf(error)}`))
      }
      // Out of the listed folder already; a leftover is deleted by the next run as a stale staging folder
      await system
        .remove(moved)
        .catch((error: unknown) =>
          logger.warn('removed extension not deleted', { folder: moved, error: String(error) }),
        )
      return ok(undefined)
    },
  }
}
