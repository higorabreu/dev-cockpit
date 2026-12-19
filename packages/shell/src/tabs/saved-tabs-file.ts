import {
  helmetColors,
  type Logger,
  MAX_RECENT_FILES,
  MAX_TAB_NAME,
  type SavedTabs,
  type StateFiles,
  UUID,
} from '@dck/core'
import { z } from 'zod'

// A path or a name the window could send, bounded: the file is read back on every start
const text = (max: number) => z.string().min(1).max(max)

export const savedTabsSchema = z.object({
  tabs: z
    .array(
      z.object({
        cwd: text(4096).optional(),
        label: text(256).optional(),
        project: text(4096).optional(),
        name: text(MAX_TAB_NAME).optional(),
        file: text(4096).optional(),
        // A list saved when the limit was larger keeps its newest files
        recent: z
          .array(text(4096))
          .max(50)
          .transform((paths) => paths.slice(0, MAX_RECENT_FILES))
          .optional(),
        // A color this version does not know is dropped, not the tab: the next one is given instead
        helmet: z.enum(helmetColors).optional().catch(undefined),
        // Typed into a shell when the tab reopens, so only a UUID of a known agent is kept, else dropped
        conversation: z
          .object({ agent: z.enum(['claude-code', 'codex']), id: z.string().regex(UUID) })
          .optional()
          .catch(undefined),
      }),
    )
    .max(200),
  active: z.number().int().min(0),
})

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

// The tabs of the last run. A missing or invalid file is no tabs: the window opens one as it always did
export function createSavedTabsFile(file: string, logger: Logger, files: StateFiles) {
  // Saves run one after the other, so an older list never lands over a newer one
  let pending = Promise.resolve()

  async function write(tabs: SavedTabs): Promise<void> {
    const written = await files.write(file, JSON.stringify(tabs))
    if (!written.ok) logger.error('could not save the tabs', { file, error: written.error.message })
  }

  return {
    async load(): Promise<SavedTabs | undefined> {
      const read = await files.read(file)
      if (!read.ok) logger.warn('saved tabs unreadable', { file, error: read.error.message })
      const raw = read.ok ? read.value : undefined
      if (raw === undefined) return undefined
      const parsed = savedTabsSchema.safeParse(safeJson(raw))
      if (!parsed.success) logger.warn('saved tabs invalid, opening one tab', { file })
      return parsed.success ? parsed.data : undefined
    },
    save(tabs: SavedTabs): Promise<void> {
      pending = pending.then(() => write(tabs))
      return pending
    },
    // Settles once every save asked so far is on disk, so a restart does not cut the last one
    written: () => pending,
  }
}

export type SavedTabsFile = ReturnType<typeof createSavedTabsFile>
