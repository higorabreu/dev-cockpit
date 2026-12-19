import {
  type Logger,
  type StateFiles,
  type ViewCache,
  type ViewCacheData,
  viewItemSchema,
} from '@dck/core'
import { z } from 'zod'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// A cache written before connectors held only merge requests and had no `kind`
const cachedItem = z.preprocess(
  (value) => (isRecord(value) && !('kind' in value) ? { ...value, kind: 'mergeRequest' } : value),
  viewItemSchema,
)

const cachedView = z.object({ items: z.array(cachedItem), updatedAt: z.number() })

const dataSchema = z.object({
  scope: z.string(),
  views: z.record(z.string(), cachedView),
})

// An unreadable or otherwise broken file becomes "no cache": the server is the source, the file only speeds things up
export function createFileViewCache(file: string, logger: Logger, files: StateFiles): ViewCache {
  return {
    async load() {
      const read = await files.read(file)
      if (!read.ok) logger.warn('views cache unreadable', { file, error: read.error.message })
      const text = read.ok ? read.value : undefined
      if (text === undefined) return undefined
      let raw: unknown
      try {
        raw = JSON.parse(text)
      } catch {
        logger.warn('views cache is not valid json, ignoring it', { file })
        return undefined
      }
      const parsed = dataSchema.safeParse(raw)
      if (!parsed.success)
        logger.warn('views cache has an unexpected format, ignoring it', { file })
      return parsed.success ? parsed.data : undefined
    },

    async save(data: ViewCacheData) {
      // Connector data: only the user may read it
      const written = await files.write(file, JSON.stringify(data), { private: true })
      if (!written.ok)
        logger.error('could not save the views cache', { file, error: written.error.message })
    },
  }
}
