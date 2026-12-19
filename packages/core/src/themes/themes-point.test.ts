import { describe, expect, it } from 'vitest'
import { CONTRIBUTION_POINTS, EXTENSION_API_VERSION } from '../extensions/built-in.ts'
import {
  contributionsFor,
  type ExtensionCandidate,
  type ExtensionSource,
  loadExtensions,
} from '../extensions/load.ts'
import { isThemePath, themesPoint } from './themes-point.ts'

const candidate = (themes: unknown, source: ExtensionSource = 'installed'): ExtensionCandidate => ({
  source,
  location: `/home/ana/.config/dev-cockpit/extensions/acme.themes`,
  manifest: {
    id: source === 'installed' ? 'acme.themes' : `dck.${source === 'built-in' ? 'themes' : source}`,
    name: 'Acme Themes',
    version: '1.0.0',
    apiVersion: EXTENSION_API_VERSION,
    engines: { dck: '>=0.3.0' },
    contributes: { themes },
  },
})

const load = (candidates: readonly ExtensionCandidate[]) =>
  loadExtensions({
    candidates,
    points: CONTRIBUTION_POINTS,
    disabled: new Set(),
    apiVersion: EXTENSION_API_VERSION,
    appVersion: '0.18.0',
  })

const codeOf = (report: ReturnType<typeof load>) => report.rejected[0]?.error.data?.code

describe('isThemePath', () => {
  it('should accept a json file in the folder or below it when the path is relative', () => {
    // Arrange
    const paths = ['dusk.json', 'themes/dusk-dark.json', 'a/b/c/Dusk_2.light.json']

    // Act
    const accepted = paths.map(isThemePath)

    // Assert
    expect(accepted).toEqual([true, true, true])
  })

  it('should refuse the path when it could leave the folder or is not a json file', () => {
    // Arrange
    const paths = [
      '/etc/dusk.json',
      '../dusk.json',
      'themes/../../dusk.json',
      './dusk.json',
      'themes/.hidden.json',
      'themes//dusk.json',
      'themes\\dusk.json',
      'C:/dusk.json',
      'themes/dusk.jsonc',
      'themes/',
      '',
    ]

    // Act
    const accepted = paths.map(isThemePath)

    // Assert
    expect(accepted.every((value) => !value)).toBe(true)
  })
})

describe('themesPoint', () => {
  it('should hand the declared paths to the consumer when an installed extension declares themes', () => {
    // Arrange
    const declared = [{ path: 'themes/dusk-dark.json' }, { path: 'themes/dusk-light.json' }]

    // Act
    const report = load([candidate(declared)])

    // Assert
    expect(report.rejected).toEqual([])
    expect(contributionsFor(report, themesPoint).map((entry) => entry.declaration)).toEqual([
      declared,
    ])
  })

  it('should refuse the whole extension with DCK-EXT-001 when a path leaves the folder', () => {
    // Arrange
    const declared = [{ path: 'themes/dusk.json' }, { path: '../outside.json' }]

    // Act
    const report = load([candidate(declared)])

    // Assert
    expect(report.active.map((extension) => extension.manifest.id)).toEqual([])
    expect(codeOf(report)).toBe('DCK-EXT-001')
  })

  it('should refuse the extension with DCK-EXT-001 when the declaration has the wrong shape', () => {
    // Arrange
    const shapes = [
      [],
      ['themes/dusk.json'],
      [{ path: 'themes/dusk.json', label: 'Dusk' }],
      [{ path: 'themes/dusk.json' }, { path: 'themes/dusk.json' }],
      Array.from({ length: 21 }, (_, index) => ({ path: `themes/t${index}.json` })),
      [{ path: `${'a'.repeat(200)}.json` }],
    ]

    // Act
    const codes = shapes.map((shape) => codeOf(load([candidate(shape)])))

    // Assert
    expect(codes).toEqual(shapes.map(() => 'DCK-EXT-001'))
  })

  it('should refuse the extension with DCK-EXT-002 when it does not come from the installed source', () => {
    // Arrange
    const sources: ExtensionSource[] = ['built-in', 'global', 'repository']

    // Act
    const codes = sources.map((source) =>
      codeOf(load([candidate([{ path: 'themes/dusk.json' }], source)])),
    )

    // Assert
    expect(codes).toEqual(['DCK-EXT-002', 'DCK-EXT-002', 'DCK-EXT-002'])
  })
})
