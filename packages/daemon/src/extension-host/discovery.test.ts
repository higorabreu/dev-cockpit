import {
  approve,
  createApprovalStore,
  type ExtensionCandidate,
  type Logger,
  ok,
  provenanceOf,
  silentLogger,
} from '@dck/core'
import { BUILT_IN_CONNECTOR_DECLARATIONS, MemoryStateFiles } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import { discoverCodeExtensions } from './discovery.ts'

const APPROVALS = '/home/ana/.config/dev-cockpit/extension-approvals.json'
const LOCATION = '/home/ana/.config/dev-cockpit/extensions/acme.tracker'
const RECORD = { kind: 'folder', path: '/home/ana/src/acme-tracker' }

const tracker = {
  id: 'acme-tracker',
  name: 'Acme Tracker',
  connection: {
    address: { placeholder: 'https://tracker.example.com' },
    token: { label: 'connections.jira.token', hint: 'connections.jira.token.hint' },
  },
  views: [
    {
      id: 'acme-tasks',
      kind: 'issue',
      title: 'views.tasks',
      description: 'views.tasks.description',
      empty: 'views.empty.tasks',
    },
  ],
}

const manifest = (overrides: Record<string, unknown> = {}) => ({
  id: 'acme.tracker',
  name: 'Acme Tracker',
  version: '1.0.0',
  apiVersion: 1,
  engines: { dck: '>=0.3.0' },
  main: 'extension.mjs',
  permissions: { network: ['connection'] },
  contributes: { connectors: [tracker] },
  ...overrides,
})

const installed = (content: unknown = manifest()): ExtensionCandidate => ({
  source: 'installed',
  location: LOCATION,
  manifest: content,
  record: RECORD,
})

function recordingLogger() {
  const messages: string[] = []
  const logger: Logger = {
    info: (message) => void messages.push(message),
    warn: (message) => void messages.push(message),
    error() {},
  }
  return { logger, messages }
}

async function discover(
  candidates: readonly ExtensionCandidate[],
  options: { approved?: boolean; logger?: Logger } = {},
) {
  const files = new MemoryStateFiles()
  const approvals = createApprovalStore({ files, path: APPROVALS, logger: silentLogger })
  if (options.approved ?? true) {
    const request = {
      version: '1.0.0',
      main: true,
      permissions: { network: ['connection'] },
      provenance: provenanceOf(RECORD, LOCATION),
    }
    await approvals.write(approve({}, 'acme.tracker', request, '2026-12-01T10:00:00.000Z'))
  }
  return discoverCodeExtensions({
    finder: { find: async () => candidates },
    approvals,
    appVersion: '0.18.0',
    builtIn: BUILT_IN_CONNECTOR_DECLARATIONS,
    logger: options.logger ?? silentLogger,
  })
}

describe('discoverCodeExtensions', () => {
  it('should hand the host an approved code extension with its connectors when it is installed', async () => {
    const found = await discover([installed()])

    expect(found).toEqual([
      {
        extension: {
          id: 'acme.tracker',
          version: '1.0.0',
          location: LOCATION,
          main: 'extension.mjs',
          connectors: ['acme-tracker'],
          permissions: { network: ['connection'] },
        },
        connectors: [tracker],
      },
    ])
  })

  it('should leave out a code extension and log it when it waits for approval', async () => {
    const { logger, messages } = recordingLogger()

    const found = await discover([installed()], { approved: false, logger })

    expect(found).toEqual([])
    expect(messages).toContain('extensions waiting for approval')
  })

  it('should leave out an approved extension when an update asks for a new host', async () => {
    const update = manifest({ permissions: { network: ['connection', 'api.example.com'] } })

    expect(await discover([installed(update)])).toEqual([])
  })

  it('should refuse a connector that takes a built-in id and log it', async () => {
    const { logger, messages } = recordingLogger()
    const clashing = manifest({ contributes: { connectors: [{ ...tracker, id: 'gitlab' }] } })

    const found = await discover([installed(clashing)], { logger })

    expect(found).toEqual([])
    expect(messages).toContain('extension refused')
  })

  it('should run nothing from a repository folder when one holds a code manifest', async () => {
    const repository: ExtensionCandidate = {
      source: 'repository',
      location: '/home/ana/acme/backend/.dck',
      manifest: manifest(),
    }

    expect(await discover([repository])).toEqual([])
  })

  it('should find nothing to run when no extension has code', async () => {
    const { main: _main, permissions: _permissions, ...plain } = manifest({ contributes: {} })

    expect(await discover([installed(plain)])).toEqual([])
  })

  it('should not read the approvals when nothing is installed', async () => {
    let reads = 0

    const found = await discoverCodeExtensions({
      finder: { find: async () => [] },
      approvals: {
        read: async () => {
          reads += 1
          return {}
        },
        write: async () => ok(undefined),
      },
      appVersion: '0.18.0',
      builtIn: BUILT_IN_CONNECTOR_DECLARATIONS,
      logger: silentLogger,
    })

    expect(found).toEqual([])
    expect(reads).toBe(0)
  })

  it('should keep an approved connector when an unapproved extension declares the same id', async () => {
    const other: ExtensionCandidate = {
      source: 'installed',
      location: '/home/ana/.config/dev-cockpit/extensions/acme.alpha',
      manifest: manifest({ id: 'acme.alpha' }),
      record: RECORD,
    }

    const found = await discover([other, installed()])

    expect(found.map(({ extension }) => extension.id)).toEqual(['acme.tracker'])
  })
})
