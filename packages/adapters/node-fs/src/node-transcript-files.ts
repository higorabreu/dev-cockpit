import {
  type Dirent,
  type FSWatcher,
  realpathSync,
  type StatsListener,
  unwatchFile,
  watch,
  watchFile,
} from 'node:fs'
import { open, readdir, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { TranscriptFile, TranscriptFiles, Unsubscribe } from '@dck/core'

// Folders read at once while listing; the agents keep one per project or per day
const PARALLEL = 16

const entriesOf = (folder: string): Promise<Dirent[]> =>
  // A folder the agent never created, or one it removed meanwhile, holds no transcript
  readdir(folder, { withFileTypes: true }).catch(() => [])

async function inBatches<T, R>(items: readonly T[], use: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  for (let start = 0; start < items.length; start += PARALLEL)
    results.push(...(await Promise.all(items.slice(start, start + PARALLEL).map(use))))
  return results
}

async function foldersAt(root: string, levels: number): Promise<string[]> {
  let folders = [root]
  for (let level = 0; level < levels; level++) {
    const found = await inBatches(folders, async (folder) =>
      (await entriesOf(folder))
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(folder, entry.name)),
    )
    folders = found.flat()
  }
  return folders
}

async function transcriptsIn(folder: string): Promise<TranscriptFile[]> {
  const names = (await entriesOf(folder))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
    .map((entry) => join(folder, entry.name))
  const files = await Promise.all(
    names.map((path) =>
      stat(path).then(
        (info) => ({ path, size: info.size, mtimeMs: info.mtimeMs }),
        // removed between the listing and the stat
        () => undefined,
      ),
    ),
  )
  return files.filter((file) => file !== undefined)
}

async function slice(path: string, start: number, length: number) {
  try {
    const handle = await open(path, 'r')
    try {
      const buffer = new Uint8Array(length)
      const { bytesRead } = await handle.read(buffer, 0, length, start)
      return buffer.subarray(0, bytesRead)
    } finally {
      await handle.close()
    }
  } catch {
    // the agent removed or rotated the file after it was listed
    return undefined
  }
}

export interface NodeTranscriptFilesOptions {
  // How often a file whose folder does not exist yet is looked at, only while it is watched
  readonly pollMs?: number
}

const POLL_MS = 1000

// The folder's events, so a writer that replaces the file is seen too; before the agent creates the
// folder, a slow look at the file stands in until the watch ends
function watchPath(path: string, onChange: () => void, pollMs: number): Unsubscribe {
  let watcher: FSWatcher | undefined
  try {
    // The folder's real path: macOS reports events under it, so a folder reached through a link (its
    // temporary folder, a linked home) would see none
    watcher = watch(realpathSync(dirname(path)), (_event, name) => {
      if (name === null || String(name) === basename(path)) onChange()
    })
  } catch {
    // the folder is not there yet: the polling below covers it
  }
  if (watcher) {
    const opened = watcher
    // The folder went away: one last look, then nothing more to watch
    opened.on('error', () => {
      opened.close()
      onChange()
    })
    return () => opened.close()
  }
  const listener: StatsListener = () => onChange()
  watchFile(path, { interval: pollMs, persistent: false }, listener)
  return () => unwatchFile(path, listener)
}

// The agents' transcript folders through Node: names, sizes and times, and slices read on request; the
// bytes go to the caller and never to the log
export function createNodeTranscriptFiles(
  options: NodeTranscriptFilesOptions = {},
): TranscriptFiles {
  const pollMs = options.pollMs ?? POLL_MS
  return {
    async list(root, levels) {
      const folders = await foldersAt(root, levels)
      return (await inBatches(folders, transcriptsIn)).flat()
    },
    slice,
    // A file that is not there yet has no size
    size: (path) =>
      stat(path).then(
        (info) => (info.isFile() ? info.size : undefined),
        () => undefined,
      ),
    watch: (path, onChange) => watchPath(path, onChange, pollMs),
  }
}
