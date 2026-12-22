import { describe, expect, it } from 'vitest'
import {
  builtInExtensions,
  CONTRIBUTION_POINTS,
  EXTENSION_API_VERSION,
} from '../extensions/built-in.ts'
import { contributionsFor, type ExtensionCandidate, loadExtensions } from '../extensions/load.ts'
import { BUILT_IN_CONNECTOR_DECLARATIONS } from '../testing/connectors.ts'
import { connectorSchema, connectorsPoint } from './connector.ts'
import { GITHUB_CONNECTOR } from './github.ts'
import { GITLAB_CONNECTOR } from './gitlab.ts'
import { JIRA_CONNECTOR } from './jira.ts'

const tracker = {
  id: 'tracker',
  name: 'Acme Tracker',
  connection: {
    address: { placeholder: 'https://tracker.example.com' },
    email: { placeholder: 'ana@example.com' },
    token: { label: 'connections.gitlab.token', hint: 'connections.gitlab.token.hint' },
  },
  views: [
    {
      id: 'tasks',
      kind: 'issue',
      title: 'views.review',
      description: 'views.review.description',
      empty: 'views.empty.review',
    },
  ],
}

const manifest = (contributes: unknown) => ({
  id: 'acme.tracker',
  name: 'Acme Tracker',
  version: '1.0.0',
  apiVersion: EXTENSION_API_VERSION,
  engines: { dck: '>=0.3.0' },
  contributes,
})

const codeManifest = (contributes: unknown) => ({ ...manifest(contributes), main: 'index.mjs' })

const installed = (
  manifestInput: unknown,
  l10n?: ExtensionCandidate['l10n'],
): ExtensionCandidate => ({
  source: 'installed',
  location: '/home/ana/.config/dev-cockpit/extensions/acme.tracker',
  manifest: manifestInput,
  ...(l10n === undefined ? {} : { l10n }),
})

const load = (candidates: readonly ExtensionCandidate[], disabled: string[] = []) =>
  loadExtensions({
    candidates,
    points: CONTRIBUTION_POINTS,
    disabled: new Set(disabled),
    apiVersion: EXTENSION_API_VERSION,
    appVersion: '0.3.0',
  })

describe('connectors contribution point', () => {
  it('should hand the built-in connectors to the consumer when the built-in extensions load', () => {
    const report = load(builtInExtensions('0.3.0', BUILT_IN_CONNECTOR_DECLARATIONS))

    const connectors = contributionsFor(report, connectorsPoint)

    expect(report.rejected).toEqual([])
    expect(connectors.map(({ extension }) => extension.manifest.id)).toEqual([
      'dck.github',
      'dck.gitlab',
      'dck.jira',
    ])
    expect(connectors[0]?.declaration).toEqual([GITHUB_CONNECTOR])
    expect(connectors[1]?.declaration).toEqual([GITLAB_CONNECTOR])
    expect(connectors[2]?.declaration).toEqual([JIRA_CONNECTOR])
  })

  it.each([
    ['global', '/home/ana/.config/dev-cockpit'],
    ['repository', '/home/ana/acme/backend/.dck'],
  ] as const)(
    'should refuse a connector with a clear reason when it comes from the %s source',
    (source, location) => {
      const candidate: ExtensionCandidate = {
        source,
        location,
        manifest: manifest({ connectors: [tracker] }),
      }

      const report = load([candidate])

      expect(report.active).toEqual([])
      expect(report.rejected).toHaveLength(1)
      expect(report.rejected[0]?.error.data?.code).toBe('DCK-EXT-002')
      expect(report.rejected[0]?.error.message).toContain(
        'acme.tracker contributes connectors, which only built-in, installed extensions can do',
      )
    },
  )

  it('should refuse an installed connector with a clear reason when the extension has no code', () => {
    const report = load([installed(manifest({ connectors: [tracker] }))])

    expect(report.rejected[0]?.error.data?.code).toBe('DCK-EXT-002')
    expect(report.rejected[0]?.error.message).toContain(
      'acme.tracker contributes connectors, which needs code of its own (main)',
    )
  })

  it('should load an installed connector when the extension runs code', () => {
    const report = load([installed(codeManifest({ connectors: [tracker] }))])

    expect(report.rejected).toEqual([])
    expect(contributionsFor(report, connectorsPoint)[0]?.declaration).toEqual([tracker])
  })

  it('should resolve the %key% texts from the l10n files when an installed connector declares them', () => {
    const own = { ...tracker, views: [{ ...tracker.views[0], title: '%view.tasks%' }] }

    const report = load([
      installed(codeManifest({ connectors: [own] }), {
        en: { 'view.tasks': 'Tasks' },
        'pt-BR': { 'view.tasks': 'Tarefas' },
      }),
    ])

    const [connector] = contributionsFor(report, connectorsPoint)[0]?.declaration ?? []
    expect(connector?.views[0]?.title).toEqual({ en: 'Tasks', 'pt-BR': 'Tarefas' })
  })

  it.each([
    [
      'the English file is missing',
      { 'pt-BR': { 'view.tasks': 'Tarefas' } },
      'l10n/en.json is missing',
    ],
    ['the key is not in the English file', { en: {} }, '%view.tasks% is not in l10n/en.json'],
    ['a file is not a map of texts', { en: ['Tasks'] }, 'l10n/en.json must map each key to a text'],
  ])('should refuse the connector with DCK-EXT-001 when %s', (_label, l10n, reason) => {
    const own = { ...tracker, views: [{ ...tracker.views[0], title: '%view.tasks%' }] }

    const report = load([installed(codeManifest({ connectors: [own] }), l10n)])

    expect(report.rejected[0]?.error.data?.code).toBe('DCK-EXT-001')
    expect(report.rejected[0]?.error.message).toContain(reason)
  })

  it('should refuse an installed connector when its text holds a control character', () => {
    const own = { ...tracker, views: [{ ...tracker.views[0], title: '%view.tasks%' }] }

    const report = load([
      installed(codeManifest({ connectors: [own] }), { en: { 'view.tasks': 'Tasks\u001b[2J' } }),
    ])

    expect(report.rejected[0]?.error.data?.code).toBe('DCK-EXT-001')
  })

  it('should refuse an installed connector when it takes the id of a built-in one that is disabled', () => {
    const report = load(
      [
        ...builtInExtensions('0.3.0', BUILT_IN_CONNECTOR_DECLARATIONS),
        installed(codeManifest({ connectors: [{ ...tracker, id: 'gitlab' }] })),
      ],
      ['dck.gitlab'],
    )

    expect(report.active.map((extension) => extension.manifest.id)).not.toContain('acme.tracker')
    expect(report.rejected[0]?.error.message).toContain('connector id gitlab is already used')
  })

  it('should refuse the declaration when a text is not a key of the catalogs', () => {
    const parsed = connectorSchema.safeParse({
      ...tracker,
      views: [{ ...tracker.views[0], title: 'Tasks' }],
    })

    expect(parsed.success).toBe(false)
  })

  it.each([
    ['an id with capitals', { ...tracker, id: 'Tracker' }],
    ['no view', { ...tracker, views: [] }],
    ['an unknown item kind', { ...tracker, views: [{ ...tracker.views[0], kind: 'epic' }] }],
    ['a field nobody reads', { ...tracker, icon: 'bug' }],
    [
      'a view with no description',
      { ...tracker, views: [{ ...tracker.views[0], description: undefined }] },
    ],
    [
      'a token permission that is not a catalog key',
      {
        ...tracker,
        connection: {
          ...tracker.connection,
          token: { ...tracker.connection.token, permissions: ['Pull requests: Read'] },
        },
      },
    ],
    ['a CI word no service uses', { ...tracker, ciTerm: 'builds' }],
  ])('should refuse the declaration when it has %s', (_label, declaration) => {
    expect(connectorSchema.safeParse(declaration).success).toBe(false)
  })

  it('should accept an address, an e-mail, a token and an issue view when declared together', () => {
    expect(connectorSchema.safeParse(tracker).success).toBe(true)
  })

  it('should accept an issue page when the connector has an issue view', () => {
    const parsed = connectorSchema.safeParse({
      ...tracker,
      issueLink: { path: '/issues/{key}', tip: 'connections.jira.ticketTip' },
    })

    expect(parsed.success).toBe(true)
  })

  it('should refuse the issue page when its text is not a key of the catalogs', () => {
    const parsed = connectorSchema.safeParse({
      ...tracker,
      issueLink: { path: '/issues/{key}', tip: 'Open {key}' },
    })

    expect(parsed.success).toBe(false)
  })

  it.each([
    ['starts with two slashes', '//tracker.example.com/{key}'],
    ['does not start with a slash', 'issues/{key}'],
    ['has no key', '/issues'],
    ['has the key twice', '/issues/{key}/{key}'],
    ['has a space', '/issues/{key} view'],
    ['is longer than 100 characters', `/${'a'.repeat(95)}/{key}`],
  ])('should refuse the issue page when its path %s', (_label, path) => {
    const parsed = connectorSchema.safeParse({
      ...tracker,
      issueLink: { path, tip: 'connections.jira.ticketTip' },
    })

    expect(parsed.success).toBe(false)
  })

  it('should refuse the issue page when the connector has no issue view', () => {
    const reviews = {
      ...tracker,
      views: [{ ...tracker.views[0], kind: 'mergeRequest' }],
      issueLink: { path: '/issues/{key}', tip: 'connections.jira.ticketTip' },
    }

    const parsed = connectorSchema.safeParse(reviews)

    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.message).toBe('an issue link needs an issue view')
  })

  it('should keep connector ids and view ids unique when listing the built-in connectors', () => {
    const connectors = contributionsFor(
      load(builtInExtensions('0.3.0', BUILT_IN_CONNECTOR_DECLARATIONS)),
      connectorsPoint,
    ).flatMap(({ declaration }) => declaration)
    const views = connectors.flatMap((connector) => connector.views.map((view) => view.id))

    expect(new Set(connectors.map((connector) => connector.id)).size).toBe(connectors.length)
    expect(new Set(views).size).toBe(views.length)
  })
})

describe('connectors with clashing ids', () => {
  const builtIn = (id: string, connectors: unknown): ExtensionCandidate => ({
    source: 'built-in',
    location: 'built-in',
    manifest: { ...manifest({ connectors }), id },
  })

  it('should refuse the later connector with the reason when its view id is already loaded', () => {
    const clashing = { ...tracker, views: [{ ...tracker.views[0], id: 'review' }] }

    const report = load([
      ...builtInExtensions('0.3.0', BUILT_IN_CONNECTOR_DECLARATIONS),
      builtIn('dck.tracker', [clashing]),
    ])

    expect(
      contributionsFor(report, connectorsPoint).map(({ extension }) => extension.manifest.id),
    ).toEqual(['dck.github', 'dck.gitlab', 'dck.jira'])
    expect(report.rejected.map(({ error }) => [error.data?.code, error.message])).toEqual([
      [
        'DCK-EXT-001',
        'Invalid extension manifest: dck.tracker contributes.connectors: view id review is already used by connector gitlab',
      ],
    ])
  })

  it('should refuse the later connector when its id is already loaded', () => {
    const report = load([
      ...builtInExtensions('0.3.0', BUILT_IN_CONNECTOR_DECLARATIONS),
      builtIn('dck.other', [{ ...tracker, id: 'gitlab' }]),
    ])

    expect(report.rejected[0]?.error.message).toContain('connector id gitlab is already used')
  })

  it('should refuse the later connector when the one it clashed with is disabled', () => {
    const clashing = { ...tracker, views: [{ ...tracker.views[0], id: 'review' }] }

    const report = load(
      [
        ...builtInExtensions('0.3.0', BUILT_IN_CONNECTOR_DECLARATIONS),
        builtIn('dck.tracker', [clashing]),
      ],
      ['dck.gitlab'],
    )

    expect(report.rejected[0]?.error.message).toContain('view id review is already used')
    expect(report.disabled.map((extension) => extension.manifest.id)).toEqual(['dck.gitlab'])
  })

  it('should refuse one declaration that repeats a view id across its own connectors', () => {
    const twin = { ...tracker, id: 'twin' }

    const report = load([builtIn('dck.tracker', [tracker, twin])])

    expect(report.rejected[0]?.error.message).toContain(
      'view id tasks is already used by connector tracker',
    )
  })
})
