import { type ChildProcess, spawn } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNodeStateFiles } from '@dck/adapter-node-fs'
import {
  APPROVALS_FILE,
  approve,
  connectorTokenKey,
  provenanceOf,
  serializeApprovals,
  silentLogger,
} from '@dck/core'
import { MemorySecretStore } from '@dck/core/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { createCodeExtensions } from './code-extensions.ts'
import type { ExtensionConnectors } from './extension-connectors.ts'

// The repository's example and its fake service, run as a user would run them
const EXAMPLES = join(import.meta.dirname, '..', '..', '..', '..', 'examples', 'extensions')
const HOST_SCRIPT = createRequire(import.meta.url).resolve('@dck/extension-host/main')

const cleanups: Array<() => void | Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

function startService(): Promise<string> {
  const service: ChildProcess = spawn(process.execPath, [
    join(EXAMPLES, 'fake-tracker-service.mjs'),
    '0',
  ])
  cleanups.push(() => void service.kill())
  return new Promise((resolve, reject) => {
    service.stdout?.once('data', (data: Buffer) => resolve(data.toString().trim()))
    service.once('error', reject)
  })
}

// Installed and approved as `dck ext install ./acme-tracker --approve` leaves it
function install(approved: boolean) {
  const configDir = mkdtempSync(join(tmpdir(), 'dck-example-'))
  cleanups.push(() => rmSync(configDir, { recursive: true, force: true }))
  const location = join(configDir, 'extensions', 'acme.tracker')
  const source = join(EXAMPLES, 'acme-tracker')
  cpSync(source, location, { recursive: true })
  const record = { kind: 'folder', path: source }
  writeFileSync(join(location, '.dck-source.json'), JSON.stringify(record))
  if (approved) {
    const request = {
      version: '1.0.0',
      main: true,
      permissions: { network: ['connection'] },
      provenance: provenanceOf(record, location),
    }
    const approvals = approve({}, 'acme.tracker', request, '2026-12-22T10:00:00.000Z')
    writeFileSync(join(configDir, APPROVALS_FILE), serializeApprovals(approvals))
  }
  return configDir
}

function boot(configDir: string) {
  const secrets = new MemorySecretStore()
  const extensions: ExtensionConnectors = createCodeExtensions({
    configDir,
    stateDir: join(configDir, 'state'),
    hostScript: HOST_SCRIPT,
    appVersion: '0.18.0',
    files: createNodeStateFiles(),
    clock: { now: () => Date.now() },
    logger: silentLogger,
    secrets,
    profile: 'dev',
  })
  cleanups.push(() => extensions.shutdown())
  return { extensions, secrets }
}

describe('the acme-tracker example', () => {
  it('should list the fake service issues through the real host when it is installed and approved', async () => {
    const url = await startService()
    const { extensions, secrets } = boot(install(true))
    await secrets.set(connectorTokenKey('acme-tracker', 'dev', 'acme.tracker'), 'example-token')

    const ids = await extensions.reload()
    const check = await extensions.checks().get('acme-tracker')?.verify({ url }, 'example-token')
    const views = extensions.views().get('acme-tracker')
    await views?.configure({ url })
    await views?.refresh('acme-issues')
    const snapshot = await views?.snapshot('acme-issues')

    expect(ids).toEqual(['acme-tracker'])
    expect(check).toMatchObject({ kind: 'connected', user: { username: 'ana', name: 'Ana Souza' } })
    expect(snapshot?.items.map((item) => (item.kind === 'issue' ? item.key : ''))).toEqual([
      'ACME-12',
      'ACME-15',
      'ACME-18',
    ])
  }, 20_000)

  it('should name the rejected token when the account holds another one', async () => {
    const url = await startService()
    const { extensions } = boot(install(true))
    await extensions.reload()

    const check = await extensions.checks().get('acme-tracker')?.verify({ url }, 'wrong-token')

    expect(check).toMatchObject({ kind: 'error', code: 'DCK-CON-001' })
  }, 20_000)

  it('should run nothing when the example is installed but not approved', async () => {
    const { extensions } = boot(install(false))

    expect(await extensions.reload()).toEqual([])
  })
})
