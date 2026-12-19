import { type Logger, parseSemver, type StateFiles } from '@dck/core'
import { z } from 'zod'

const fileSchema = z.object({
  dismissed: z
    .string()
    .max(64)
    .refine((text) => parseSemver(text) !== undefined),
})

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

// The version whose update notice the user dismissed, kept across runs; read once, written on change
export async function loadDismissedFile(file: string, logger: Logger, files: StateFiles) {
  const read = await files.read(file)
  if (!read.ok) logger.warn('update state unreadable', { file, error: read.error.message })
  const raw = read.ok ? read.value : undefined
  const parsed = raw === undefined ? undefined : fileSchema.safeParse(safeJson(raw))
  if (parsed && !parsed.success) logger.warn('update state invalid, ignored', { file })
  let dismissed = parsed?.success ? parsed.data.dismissed : undefined

  return {
    get: () => dismissed,
    set(version: string) {
      dismissed = version
      void files.write(file, JSON.stringify({ dismissed: version })).then((written) => {
        if (!written.ok)
          logger.warn('could not save the dismissed update', { file, error: written.error.message })
      })
    },
  }
}
