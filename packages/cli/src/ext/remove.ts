import { basename } from 'node:path'
import type { LoadReport, Translate } from '@dck/core'
import { EXIT } from '../exit-codes.ts'
import type { InstallDeps } from './install.ts'
import { describeFailure } from './text.ts'

interface Io {
  out(text: string): void
  err(text: string): void
  readonly t: Translate
}

// What `remove <id>` would take out of the extensions folder
export type Removal =
  | { readonly kind: 'installed'; readonly locations: readonly string[] }
  | { readonly kind: 'built-in' }
  | { readonly kind: 'unknown' }

// A refused copy has no id the loader trusts, so it is named by its folder, as `dck ext list` shows it
export function findRemoval(report: LoadReport, id: string): Removal {
  const loaded = [
    ...report.active,
    ...report.disabled,
    ...report.shadowed.map((entry) => entry.extension),
  ]
  const installed = loaded
    .filter((extension) => extension.source === 'installed' && extension.manifest.id === id)
    .map((extension) => extension.location)
  const refused = report.rejected
    .filter((entry) => entry.source === 'installed' && basename(entry.location) === id)
    .map((entry) => entry.location)
  const locations = [...new Set([...installed, ...refused])]
  if (locations.length > 0) return { kind: 'installed', locations }
  const builtIn = loaded.some(
    (extension) => extension.source === 'built-in' && extension.manifest.id === id,
  )
  return builtIn ? { kind: 'built-in' } : { kind: 'unknown' }
}

// No question, like `npm uninstall`: it only touches the app's own folder, and the disabled list stays
export async function runRemove(
  id: string,
  report: LoadReport,
  io: Io,
  deps: Pick<InstallDeps, 'folders'>,
): Promise<number> {
  const { t } = io
  const removal = findRemoval(report, id)
  if (removal.kind === 'built-in') {
    io.err(`${t('cli.ext.remove.builtIn', { id })}\n`)
    return EXIT.usage
  }
  if (removal.kind === 'unknown') {
    io.err(`${t('cli.ext.remove.notInstalled', { id })}\n`)
    return EXIT.usage
  }
  for (const location of removal.locations) {
    const removed = await deps.folders.remove(location)
    if (!removed.ok) {
      io.err(`${describeFailure(removed.error, t)}\n`)
      return EXIT.failed
    }
  }
  io.out(`${t('cli.ext.remove.done', { id })}\n`)
  return EXIT.ok
}
