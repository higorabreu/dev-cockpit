import type { Logger, StateFiles } from '@dck/core'
import { z } from 'zod'

const listSchema = z.array(z.string())

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// List of paths in a JSON file. An unreadable file becomes an empty list: losing a list of
// preferences must not stop the app from opening
export function createPathListFile(file: string, logger: Logger, label: string, files: StateFiles) {
  return {
    async load(): Promise<readonly string[]> {
      const read = await files.read(file)
      if (!read.ok) logger.warn(`${label} file unreadable`, { file, error: read.error.message })
      const text = read.ok ? read.value : undefined
      if (text === undefined) return []
      const parsed = listSchema.safeParse(safeJson(text))
      if (!parsed.success) logger.warn(`${label} file invalid, starting empty`, { file })
      return parsed.success ? parsed.data : []
    },
    async save(paths: readonly string[]): Promise<void> {
      const written = await files.write(file, JSON.stringify(paths))
      if (!written.ok)
        logger.error(`could not save ${label}`, { file, error: written.error.message })
    },
  }
}
