import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectTo } from '@dck/adapter-node-net'
import {
  type Connector,
  connectorTokenKey,
  createClient,
  ok,
  silentLogger,
  type ViewSnapshot,
} from '@dck/core'
import { createFakeViews, MemorySecretStore, MemoryStateFiles } from '@dck/core/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { createAccountChecks } from '../account-checks.ts'
import { createConnectorViews } from '../connector-views.ts'
import { startDaemon } from '../daemon.ts'
import type { CodeExtension } from './discovery.ts'
import { createExtensionConnectors } from './extension-connectors.ts'
import type { HostExtension } from './supervisor.ts'

const EXTENSION: HostExtension = {
  id: 'acme.tracker',
  version: '1.0.0',
  location: '/home/ana/.config/dev-cockpit/extensions/acme.tracker',
  main: 'extension.mjs',
  connectors: ['acme-tracker'],
  permissions: { network: ['connection'] },
}

const CONNECTOR: Connector = {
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

const ISSUE = {
  kind: 'issue',
  id: '91',
  key: 'ACME-12',
  summary: 'Add the login page',
  url: 'https://tracker.example.com/i/ACME-12',
  project: 'ACME',
  type: 'Task',
  status: 'Doing',
  statusCategory: 'progress',
  updatedAt: '2026-12-18T10:00:00.000Z',
}

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

function setup(initial: readonly CodeExtension[]) {
  let found = initial
  const resets: number[] = []
  const calls: { extension: string; method: string; params: unknown }[] = []
  const secrets = new MemorySecretStore()
  const services = {
    stateDir: '/home/ana/.local/state/dev-cockpit',
    files: new MemoryStateFiles(),
    clock: { now: () => Date.parse('2026-12-18T12:00:00.000Z') },
    logger: silentLogger,
    secrets,
    profile: 'dev',
  }
  const extensions = createExtensionConnectors({
    discover: async () => found,
    supervisor: {
      async call(extension, method, params) {
        calls.push({ extension: extension.id, method, params })
        return method === 'connector.currentUser'
          ? ok({ ok: true, value: { name: 'Ana' } })
          : ok({ ok: true, value: [ISSUE] })
      },
      async reset() {
        resets.push(resets.length)
      },
      async shutdown() {},
    },
    views: (connectors) => createConnectorViews({ ...services, connectors }),
    checks: (connectors) =>
      createAccountChecks({ secrets, profile: 'dev', logger: silentLogger, connectors }),
    logger: silentLogger,
  })
  return {
    extensions,
    secrets,
    calls,
    resets,
    change: (next: readonly CodeExtension[]) => {
      found = next
    },
  }
}

describe('createExtensionConnectors', () => {
  it('should build a views service and an account check for each connector when it reloads', async () => {
    const { extensions } = setup([{ extension: EXTENSION, connectors: [CONNECTOR] }])

    const ids = await extensions.reload()

    expect(ids).toEqual(['acme-tracker'])
    expect([...extensions.views().keys()]).toEqual(['acme-tracker'])
    expect([...extensions.checks().keys()]).toEqual(['acme-tracker'])
  })

  it('should keep the service and its account when the extension did not change', async () => {
    const { extensions } = setup([{ extension: EXTENSION, connectors: [CONNECTOR] }])
    await extensions.reload()
    const before = extensions.views().get('acme-tracker')

    await extensions.reload()

    expect(extensions.views().get('acme-tracker')).toBe(before)
  })

  it('should build the service again when the extension changed', async () => {
    const { extensions, change } = setup([{ extension: EXTENSION, connectors: [CONNECTOR] }])
    await extensions.reload()
    const before = extensions.views().get('acme-tracker')

    change([{ extension: { ...EXTENSION, version: '1.1.0' }, connectors: [CONNECTOR] }])
    await extensions.reload()

    expect(extensions.views().get('acme-tracker')).not.toBe(before)
  })

  it('should drop the connector and reset the host when its extension is removed', async () => {
    const { extensions, change, resets } = setup([
      { extension: EXTENSION, connectors: [CONNECTOR] },
    ])
    await extensions.reload()

    change([])
    const ids = await extensions.reload()

    expect(ids).toEqual([])
    expect(extensions.views().size).toBe(0)
    expect(resets).toHaveLength(2)
  })

  it('should read the token under the extension id when it refreshes a view', async () => {
    const { extensions, secrets, calls } = setup([
      { extension: EXTENSION, connectors: [CONNECTOR] },
    ])
    await extensions.reload()
    await secrets.set(connectorTokenKey('acme-tracker', 'dev', 'acme.tracker'), 'acme-token-123')
    const service = extensions.views().get('acme-tracker')

    await service?.configure({ url: 'https://tracker.example.com' })
    await service?.refresh('acme-tasks')

    expect((await service?.snapshot('acme-tasks'))?.items).toHaveLength(1)
    expect(calls.map((call) => [call.extension, call.method])).toEqual([
      ['acme.tracker', 'connector.items'],
    ])
  })

  it('should forward a view of a connector a later reload brings when someone listens', async () => {
    const { extensions, secrets, change } = setup([])
    const snapshots: ViewSnapshot[] = []
    extensions.onChange((snapshot) => snapshots.push(snapshot))
    await extensions.reload()

    change([{ extension: EXTENSION, connectors: [CONNECTOR] }])
    await extensions.reload()
    await secrets.set(connectorTokenKey('acme-tracker', 'dev', 'acme.tracker'), 'acme-token-123')
    const service = extensions.views().get('acme-tracker')
    await service?.configure({ url: 'https://tracker.example.com' })
    await service?.refresh('acme-tasks')

    expect(snapshots.some((snapshot) => snapshot.view === 'acme-tasks')).toBe(true)
  })
})

describe('the daemon with code extensions', () => {
  async function boot() {
    const fixture = setup([])
    const endpoint = join(mkdtempSync(join(tmpdir(), 'dck-daemon-ext-')), 'daemon.sock')
    const started = await startDaemon({
      endpoint,
      logger: silentLogger,
      views: new Map([['gitlab', createFakeViews()]]),
      checks: new Map(),
      extensions: fixture.extensions,
    })
    if (!started.ok) throw new Error(started.error.message)
    cleanups.push(() => started.value.stop())
    const connected = await connectTo(endpoint, silentLogger)
    if (!connected.ok) throw new Error(connected.error.message)
    const client = createClient(connected.value)
    cleanups.push(async () => client.close())
    return { ...fixture, client }
  }

  it('should answer for an installed connector only after extensions.reload brings it', async () => {
    const { client, change } = await boot()
    const account = { connector: 'acme-tracker', account: { url: 'https://tracker.example.com' } }

    const before = await client.request('views.configure', account)
    change([{ extension: EXTENSION, connectors: [CONNECTOR] }])
    const reloaded = await client.request('extensions.reload')
    const after = await client.request('views.configure', account)

    expect(before.ok ? undefined : before.error.data?.code).toBe('DCK-IPC-003')
    expect(reloaded).toEqual({ ok: true, value: { connectors: ['acme-tracker'] } })
    expect(after).toEqual({ ok: true, value: {} })
  })

  it('should check an installed account through the host when the window asks', async () => {
    const { client, change, extensions } = await boot()
    change([{ extension: EXTENSION, connectors: [CONNECTOR] }])
    await extensions.reload()

    const result = await client.request('connectors.verify', {
      connector: 'acme-tracker',
      fields: { url: 'https://tracker.example.com' },
      token: 'acme-token-123',
    })

    expect(result).toMatchObject({ ok: true, value: { kind: 'connected' } })
  })
})
