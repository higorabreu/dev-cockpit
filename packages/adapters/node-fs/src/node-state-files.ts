import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { errorBody, fail, ok, type StateFiles } from '@dck/core'

const codeOf = (error: unknown) =>
  (error as { code?: unknown } | undefined)?.code?.toString() ?? String(error)

const MISSING = new Set(['ENOENT', 'ENOTDIR'])

// Every write has a name of its own beside the file: two writes at once would rename each other's away
let writes = 0

export function createNodeStateFiles(): StateFiles {
  return {
    async read(path) {
      try {
        return ok(await readFile(path, 'utf8'))
      } catch (error) {
        const code = codeOf(error)
        return MISSING.has(code)
          ? ok(undefined)
          : fail(errorBody('DCK-FIL-002', `${path}: ${code}`))
      }
    },

    async write(path, text, options = {}) {
      writes += 1
      const temporary = `${path}.${process.pid}.${writes}.tmp`
      try {
        await mkdir(dirname(path), { recursive: true, ...(options.private ? { mode: 0o700 } : {}) })
        await writeFile(temporary, text, options.private ? { mode: 0o600 } : {})
        await rename(temporary, path)
        return ok(undefined)
      } catch (error) {
        // Already gone when the write itself failed; a leftover here would sit beside the file for good
        await rm(temporary, { force: true }).catch(() => undefined)
        return fail(errorBody('DCK-FIL-003', `${path}: ${codeOf(error)}`))
      }
    },

    async list(folder) {
      try {
        const entries = await readdir(folder, { withFileTypes: true })
        return ok(entries.filter((entry) => !entry.isDirectory()).map((entry) => entry.name))
      } catch (error) {
        const code = codeOf(error)
        return MISSING.has(code) ? ok([]) : fail(errorBody('DCK-FIL-002', `${folder}: ${code}`))
      }
    },

    async size(path) {
      try {
        return ok((await stat(path)).size)
      } catch (error) {
        const code = codeOf(error)
        return MISSING.has(code)
          ? ok(undefined)
          : fail(errorBody('DCK-FIL-002', `${path}: ${code}`))
      }
    },
  }
}
