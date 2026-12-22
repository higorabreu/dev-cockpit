import { describe, expect, it } from 'vitest'
import type { LoadedExtension, LoadReport } from '../extensions/load.ts'
import type { Logger } from '../ports/logger.ts'
import { MemoryStateFiles } from '../testing/fakes.ts'
import {
  type ApprovalRequest,
  applyApprovals,
  approvalGrowth,
  approve,
  isCovered,
  parseApprovals,
  permissionLines,
  provenanceOf,
  requestOf,
  serializeApprovals,
  withoutApproval,
} from './approval.ts'
import { createApprovalStore } from './approval-store.ts'

function recordingLogger() {
  const entries: { message: string }[] = []
  const logger: Logger = {
    info() {},
    warn: (message) => void entries.push({ message }),
    error() {},
  }
  return { logger, entries }
}

const LOCATION = '/home/ana/.config/dev-cockpit/extensions/acme.tracker'
const APPROVED_AT = '2026-12-01T10:00:00.000Z'

const request = (overrides: Partial<ApprovalRequest> = {}): ApprovalRequest => ({
  version: '1.0.0',
  main: true,
  permissions: { network: ['connection'] },
  provenance: { kind: 'npm', name: '@acme/dck-tracker', integrity: 'sha512-a' },
  ...overrides,
})

const extension = (overrides: Partial<LoadedExtension['manifest']> = {}): LoadedExtension => ({
  manifest: {
    id: 'acme.tracker',
    name: 'Acme Tracker',
    version: '1.0.0',
    apiVersion: 1,
    engines: { dck: '>=0.3.0' },
    contributes: {},
    main: 'extension.mjs',
    permissions: { network: ['connection'] },
    ...overrides,
  },
  source: 'installed',
  location: LOCATION,
  declarations: new Map(),
  provenance: { kind: 'npm', name: '@acme/dck-tracker', integrity: 'sha512-a' },
})

describe('provenanceOf', () => {
  it('should keep what the user typed and the integrity when the package came from npm', () => {
    const record = {
      kind: 'npm',
      name: '@acme/dck-tracker',
      version: '1.0.0',
      integrity: 'sha512-a',
      registry: 'https://registry.npmjs.org/',
    }

    expect(provenanceOf(record, LOCATION)).toEqual({
      kind: 'npm',
      name: '@acme/dck-tracker',
      integrity: 'sha512-a',
    })
  })

  it('should keep the address and the commit when the package came from git', () => {
    const record = {
      kind: 'git',
      url: 'https://git.example.com/acme/tracker.git',
      commit: 'abc123',
    }

    expect(provenanceOf(record, LOCATION)).toEqual({
      kind: 'git',
      url: 'https://git.example.com/acme/tracker.git',
      commit: 'abc123',
    })
  })

  it.each([
    ['there is no install record', undefined],
    ['the record is not one the install writes', { kind: 'zip', path: '/tmp/x' }],
  ])('should bind to the location when %s', (_label, record) => {
    expect(provenanceOf(record, LOCATION)).toEqual({ kind: 'linked', location: LOCATION })
  })
})

describe('approvalGrowth', () => {
  const approved = approve({}, 'acme.tracker', request(), APPROVED_AT)['acme.tracker']

  it('should ask for code and every permission when the extension was never approved', () => {
    const growth = approvalGrowth(
      undefined,
      request({ permissions: { network: ['api.example.com'] } }),
    )

    expect(growth).toEqual({ code: true, source: false, network: ['api.example.com'] })
    expect(isCovered(growth)).toBe(false)
  })

  it('should hold when the version changes and nothing new is asked', () => {
    const growth = approvalGrowth(
      approved,
      request({
        version: '1.1.0',
        provenance: { kind: 'npm', name: '@acme/dck-tracker', integrity: 'sha512-b' },
      }),
    )

    expect(isCovered(growth)).toBe(true)
  })

  it('should list only the new host when the update asks for one more', () => {
    const growth = approvalGrowth(
      approved,
      request({ permissions: { network: ['connection', 'api.example.com'] } }),
    )

    expect(growth).toEqual({ code: false, source: false, network: ['api.example.com'] })
  })

  it('should hold when the update asks for fewer permissions', () => {
    expect(isCovered(approvalGrowth(approved, request({ permissions: { network: [] } })))).toBe(
      true,
    )
  })

  it.each([
    ['another npm name', { kind: 'npm', name: '@other/dck-tracker' }],
    ['the same name from git', { kind: 'git', url: 'https://git.example.com/acme/tracker.git' }],
    ['a folder linked by hand', { kind: 'linked', location: LOCATION }],
  ] as const)('should ask again when the same id comes from %s', (_label, provenance) => {
    const growth = approvalGrowth(approved, request({ provenance }))

    expect(growth.source).toBe(true)
    expect(isCovered(growth)).toBe(false)
  })

  it('should ask for code when the approval was given before the extension ran any', () => {
    const growth = approvalGrowth(approved && { ...approved, main: false }, request())

    expect(growth.code).toBe(true)
  })
})

describe('applyApprovals', () => {
  const report = (active: LoadedExtension[], disabled: LoadedExtension[] = []): LoadReport => ({
    active,
    disabled,
    shadowed: [],
    rejected: [],
  })

  it('should keep an approved code extension active when its approval covers it', () => {
    const tracker = extension()
    const request = requestOf(tracker)
    const approvals = request ? approve({}, 'acme.tracker', request, APPROVED_AT) : {}

    const applied = applyApprovals(report([tracker]), approvals)

    expect(applied.active).toEqual([tracker])
    expect(applied.pending).toEqual([])
  })

  it('should move a code extension to pending when it has no approval', () => {
    const tracker = extension()

    const applied = applyApprovals(report([tracker]), {})

    expect(applied.active).toEqual([])
    expect(applied.pending).toEqual([tracker])
  })

  it('should leave an extension without code active when nothing is approved', () => {
    const theme = { ...extension(), manifest: { ...extension().manifest, main: undefined } }

    const applied = applyApprovals(report([theme]), {})

    expect(applied.active).toEqual([theme])
  })

  it('should keep a disabled code extension disabled rather than pending', () => {
    const tracker = extension()

    const applied = applyApprovals(report([], [tracker]), {})

    expect(applied.disabled).toEqual([tracker])
    expect(applied.pending).toEqual([])
  })
})

describe('approvals file', () => {
  it('should read back what it wrote when the approvals are serialized', () => {
    const approvals = approve({}, 'acme.tracker', request(), APPROVED_AT)

    expect(parseApprovals(serializeApprovals(approvals))).toEqual({ kind: 'read', approvals })
  })

  it.each([
    ['not JSON', '{'],
    ['another file version', '{"version":2,"extensions":{}}'],
    [
      'a record with no provenance',
      '{"version":1,"extensions":{"acme.tracker":{"version":"1.0.0"}}}',
    ],
  ])('should be invalid when the file is %s', (_label, content) => {
    expect(parseApprovals(content)).toEqual({ kind: 'invalid' })
  })

  it('should remove only the given extension when an approval is withdrawn', () => {
    const both = approve(
      approve({}, 'acme.tracker', request(), APPROVED_AT),
      'acme.other',
      request(),
      APPROVED_AT,
    )

    expect(Object.keys(withoutApproval(both, 'acme.tracker'))).toEqual(['acme.other'])
  })
})

describe('createApprovalStore', () => {
  const FILE = '/home/ana/.config/dev-cockpit/extension-approvals.json'

  it('should approve nothing and warn when the file is invalid', async () => {
    const files = new MemoryStateFiles()
    files.files.set(FILE, '{')
    const { logger, entries } = recordingLogger()

    const approvals = await createApprovalStore({ files, path: FILE, logger }).read()

    expect(approvals).toEqual({})
    expect(entries.map((entry) => entry.message)).toEqual([
      'extension approvals invalid, nothing approved',
    ])
  })

  it('should read what it wrote when the file is written through the store', async () => {
    const store = createApprovalStore({
      files: new MemoryStateFiles(),
      path: FILE,
      logger: recordingLogger().logger,
    })
    const approvals = approve({}, 'acme.tracker', request(), APPROVED_AT)

    await store.write(approvals)

    expect(await store.read()).toEqual(approvals)
  })
})

describe('permissionLines', () => {
  it('should put running code first and then one line per network entry', () => {
    const lines = permissionLines(
      request({ permissions: { network: ['connection', 'api.example.com'] } }),
    )

    expect(lines).toEqual([
      { kind: 'code' },
      { kind: 'connection' },
      { kind: 'host', host: 'api.example.com' },
    ])
  })
})
