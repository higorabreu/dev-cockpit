import type { z } from 'zod'
import type { ExtensionSource } from './load.ts'

// A named place an extension can contribute to, with the shape of what it declares there
export interface ContributionPoint<T> {
  readonly id: string
  readonly schema: z.ZodType<T>
  // The sources whose extensions may contribute here; undefined means every source
  readonly sources?: readonly ExtensionSource[]
  // An extension that does not ship with the app contributes here only with code of its own, its main file
  readonly needsCode?: boolean
  // `%key%` strings in a declaration are the extension's texts, resolved from its l10n files
  readonly texts?: boolean
  // Why a declaration cannot live beside the ones loaded before it, or undefined when it can
  conflict?(declaration: T, earlier: readonly T[]): string | undefined
}

export const defineContributionPoint = <T>(
  id: string,
  schema: z.ZodType<T>,
  options: Omit<ContributionPoint<T>, 'id' | 'schema'> = {},
): ContributionPoint<T> => ({ id, schema, ...options })

export interface ContributionCount {
  readonly point: string
  // The entries of a list, or 1 for a declaration that is not one
  readonly count: number
}

// What an extension adds, for `dck ext list` and the install summary
export const contributionCounts = (
  declarations: ReadonlyMap<string, unknown>,
): readonly ContributionCount[] =>
  [...declarations]
    .map(([point, declaration]) => ({
      point,
      count: Array.isArray(declaration) ? declaration.length : 1,
    }))
    .sort((a, b) => (a.point < b.point ? -1 : a.point > b.point ? 1 : 0))
