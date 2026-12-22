import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { BUILT_IN_CONNECTOR_DECLARATIONS } from '../../testing/connectors.ts'
import { builtInExtensions, CONTRIBUTION_POINTS } from '../built-in.ts'
import { defineContributionPoint } from '../contribution-points.ts'
import type { ExtensionCandidate } from '../load.ts'
import { MANIFEST_FILE, type PackageFile, SOURCE_FILE } from './package.ts'
import { type InstallOptions, planInstall } from './plan.ts'

const EXTENSIONS = '/home/ana/.config/dev-cockpit/extensions'
const APP_VERSION = '0.3.0'

// A list point standing in for the themes an installed extension will bring
const snippets = defineContributionPoint('snippets', z.array(z.strictObject({ id: z.string() })), {
  conflict: (declaration, earlier) => {
    const taken = new Set(earlier.flat().map((snippet) => snippet.id))
    const clash = declaration.find((snippet) => taken.has(snippet.id))
    return clash === undefined ? undefined : `snippet ${clash.id} is already declared`
  },
})

const manifest = (overrides: Record<string, unknown> = {}) => ({
  id: 'acme.nord',
  name: 'Nord',
  version: '1.2.0',
  apiVersion: 1,
  engines: { dck: '>=0.3.0' },
  ...overrides,
})

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

const packageOf = (content: unknown): PackageFile[] => [
  { path: MANIFEST_FILE, bytes: encode(content) },
  { path: 'snippets/nord.json', bytes: encode({}) },
]

const installed = (folder: string, content: unknown): ExtensionCandidate => ({
  source: 'installed',
  location: `${EXTENSIONS}/${folder}`,
  manifest: content,
})

function plan(content: unknown, overrides: Partial<InstallOptions> = {}) {
  return planInstall({
    files: packageOf(content),
    source: { kind: 'folder', path: '/home/ana/src/nord' },
    candidates: builtInExtensions(APP_VERSION, BUILT_IN_CONNECTOR_DECLARATIONS),
    points: [...CONTRIBUTION_POINTS, snippets],
    disabled: new Set(),
    appVersion: APP_VERSION,
    locationOf: (id) => `${EXTENSIONS}/${id}`,
    ...overrides,
  })
}

const codeOf = (result: { ok: boolean; error?: { data?: { code: string } } }) =>
  result.ok ? undefined : result.error?.data?.code

describe('planInstall', () => {
  it('should plan a new install with what the extension adds when nothing has its id', () => {
    const result = plan(manifest({ contributes: { snippets: [{ id: 'a' }, { id: 'b' }] } }))

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.manifest.id).toBe('acme.nord')
    expect(result.value.change).toEqual({ kind: 'new' })
    expect(result.value.replacing).toBeUndefined()
    expect(result.value.contributions).toEqual([{ point: 'snippets', count: 2 }])
    expect(result.value.disabled).toBe(false)
  })

  it('should add the source record to the files when the plan is ready', () => {
    const result = plan(manifest())

    const record = result.ok
      ? result.value.files.find((file) => file.path === SOURCE_FILE)
      : undefined
    expect(JSON.parse(new TextDecoder().decode(record?.bytes))).toEqual({
      kind: 'folder',
      path: '/home/ana/src/nord',
    })
    expect(result.ok && result.value.files.map((file) => file.path)).toEqual([
      MANIFEST_FILE,
      'snippets/nord.json',
      SOURCE_FILE,
    ])
  })

  it.each([
    ['the same version', '1.2.0', 'reinstall'],
    ['an older version', '1.1.0', 'upgrade'],
    ['a newer version', '1.3.0', 'downgrade'],
  ])(
    'should name the change and the copy it replaces when %s is installed',
    (_label, current, kind) => {
      const candidates = [
        ...builtInExtensions(APP_VERSION, BUILT_IN_CONNECTOR_DECLARATIONS),
        installed('acme.nord', manifest({ version: current })),
      ]

      const result = plan(manifest(), { candidates })

      expect(result.ok && result.value.change).toEqual({ kind, from: current })
      expect(result.ok && result.value.replacing).toBe(`${EXTENSIONS}/acme.nord`)
    },
  )

  it('should replace the copy where it is when it was copied by hand under another folder name', () => {
    const candidates = [
      ...builtInExtensions(APP_VERSION, BUILT_IN_CONNECTOR_DECLARATIONS),
      installed('nord-copy', manifest()),
    ]

    const result = plan(manifest({ version: '1.3.0' }), { candidates })

    expect(result.ok && result.value.replacing).toBe(`${EXTENSIONS}/nord-copy`)
    expect(result.ok && result.value.change).toEqual({ kind: 'upgrade', from: '1.2.0' })
  })

  it('should replace a broken copy when it sits in the folder the install writes to', () => {
    const candidates = [
      ...builtInExtensions(APP_VERSION, BUILT_IN_CONNECTOR_DECLARATIONS),
      installed('acme.nord', { id: 'acme.nord' }),
    ]

    const result = plan(manifest(), { candidates })

    expect(result.ok && result.value.replacing).toBe(`${EXTENSIONS}/acme.nord`)
    expect(result.ok && result.value.change).toEqual({ kind: 'new' })
  })

  it('should refuse the package with DCK-EXT-001 when main names a file it does not hold', () => {
    const result = plan(manifest({ main: 'dist/extension.mjs' }))

    expect(codeOf(result)).toBe('DCK-EXT-001')
    expect(result.ok ? '' : result.error.message).toContain(
      'main names dist/extension.mjs, which is not in the package',
    )
  })

  it('should read the texts of the package when its connector names them by %key%', () => {
    const connector = {
      id: 'tracker',
      name: 'Acme Tracker',
      connection: {
        address: { placeholder: 'https://tracker.example.com' },
        token: { label: '%token%', hint: '%token.hint%' },
      },
      views: [
        {
          id: 'acmeTasks',
          kind: 'issue',
          title: '%tasks%',
          description: '%tasks%',
          empty: '%tasks%',
        },
      ],
    }
    const content = manifest({ main: 'extension.mjs', contributes: { connectors: [connector] } })
    const texts = { token: 'Token', 'token.hint': 'A personal token', tasks: 'Tasks' }
    const files = [
      { path: MANIFEST_FILE, bytes: encode(content) },
      { path: 'extension.mjs', bytes: encode('') },
      { path: 'l10n/en.json', bytes: encode(texts) },
    ]

    const result = plan(content, { files })

    expect(result.ok ? result.value.contributions : result.error.message).toEqual([
      { point: 'connectors', count: 1 },
    ])
  })

  it('should refuse the package with DCK-EXT-001 when a %key% has no English text', () => {
    const connector = {
      id: 'tracker',
      name: 'Acme Tracker',
      connection: { token: { label: '%token%', hint: '%token%' } },
      views: [
        {
          id: 'acmeTasks',
          kind: 'issue',
          title: '%tasks%',
          description: '%tasks%',
          empty: '%tasks%',
        },
      ],
    }
    const content = manifest({ main: 'extension.mjs', contributes: { connectors: [connector] } })
    const files = [
      { path: MANIFEST_FILE, bytes: encode(content) },
      { path: 'extension.mjs', bytes: encode('') },
    ]

    const result = plan(content, { files })

    expect(codeOf(result)).toBe('DCK-EXT-001')
    expect(result.ok ? '' : result.error.message).toContain('l10n/en.json is missing')
  })

  it('should say the extension stays off when its id is in the disabled list', () => {
    const result = plan(manifest(), { disabled: new Set(['acme.nord']) })

    expect(result.ok && result.value.disabled).toBe(true)
  })

  it.each([
    ['a manifest that is not an object', [], 'DCK-EXT-001'],
    ['a missing field', manifest({ name: undefined }), 'DCK-EXT-001'],
    ['an unknown field', manifest({ homepage: 'https://acme.example.com' }), 'DCK-EXT-001'],
    ['the reserved dck owner', manifest({ id: 'dck.nord' }), 'DCK-EXT-001'],
    ['a field that runs a command', manifest({ run: 'make' }), 'DCK-EXT-002'],
    ['an unknown contribution point', manifest({ contributes: { sections: [] } }), 'DCK-EXT-002'],
    [
      'a connector with no code to run it',
      manifest({ contributes: { connectors: [] } }),
      'DCK-EXT-002',
    ],
    ['another manifest API version', manifest({ apiVersion: 2 }), 'DCK-EXT-003'],
    [
      'an app version outside engines.dck',
      manifest({ engines: { dck: '>=9.0.0' } }),
      'DCK-EXT-003',
    ],
    [
      'a declaration that does not fit its point',
      manifest({ contributes: { snippets: 'all' } }),
      'DCK-EXT-001',
    ],
  ])('should refuse the package as the loader would when it has %s', (_label, content, code) => {
    expect(codeOf(plan(content))).toBe(code)
  })

  it('should refuse the package when an id it declares is taken by an extension loaded before', () => {
    const candidates = [
      ...builtInExtensions(APP_VERSION, BUILT_IN_CONNECTOR_DECLARATIONS),
      installed(
        'acme.base',
        manifest({ id: 'acme.base', contributes: { snippets: [{ id: 'a' }] } }),
      ),
    ]

    const result = plan(manifest({ contributes: { snippets: [{ id: 'a' }] } }), { candidates })

    expect(codeOf(result)).toBe('DCK-EXT-001')
  })

  it('should be not found when the package has no manifest at its root', () => {
    const result = planInstall({
      files: [{ path: 'README.md', bytes: encode('Nord') }],
      source: { kind: 'folder', path: '/home/ana/src/nord' },
      candidates: [],
      points: CONTRIBUTION_POINTS,
      disabled: new Set(),
      appVersion: APP_VERSION,
      locationOf: (id) => `${EXTENSIONS}/${id}`,
    })

    expect(codeOf(result)).toBe('DCK-EXT-004')
  })
})
