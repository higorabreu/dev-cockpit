import { createServer, type Server } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { createFetchHttpClient } from '@dck/adapter-node-fetch'
import { spawnChildChannel } from '@dck/adapter-node-net'
import { GITLAB_ENTRY } from '@dck/connectors'
import {
  type ChildChannel,
  type ConnectionFields,
  GITLAB_CONNECTOR,
  HOST_LIMITS,
  hostEnvironment,
  silentLogger,
} from '@dck/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { builtInConnectors, type DaemonConnector } from '../connector-sources.ts'
import { hostConnector } from './host-connectors.ts'
import { createHostSupervisor, type HostSupervisor } from './supervisor.ts'

const HOST_SCRIPT = createRequire(import.meta.url).resolve('@dck/extension-host/main')
const TOKEN = 'acme-token-123'

const mergeRequest = (iid: number, extra: Record<string, unknown> = {}) => ({
  iid,
  project_id: 11,
  title: `Add the login page ${iid}`,
  web_url: `https://gitlab.example.com/acme/backend/-/merge_requests/${iid}`,
  references: { full: `acme/backend!${iid}` },
  author: { username: 'ana' },
  source_branch: `feat/login-${iid}`,
  target_branch: 'develop',
  draft: false,
  updated_at: '2026-12-18T10:00:00Z',
  has_conflicts: false,
  blocking_discussions_resolved: true,
  ...extra,
})

const PIPELINES: Readonly<Record<string, string | null>> = { 1: 'success', 2: 'running', 3: null }

// A GitLab with one user, two pages of merge requests and their pipelines, for both paths alike
function fakeGitLab(): Server {
  return createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      response.writeHead(status, { 'content-type': 'application/json', ...headers })
      response.end(JSON.stringify(body))
    }
    if (request.headers['private-token'] !== TOKEN)
      return send(401, { message: '401 Unauthorized' })
    if (url.pathname === '/api/v4/user')
      return send(200, { id: 7, username: 'ana', name: 'Ana Souza' })
    if (url.pathname === '/api/v4/merge_requests') {
      const reviewing = url.searchParams.has('reviewer_id')
      if (!reviewing) return send(200, [mergeRequest(9, { draft: true })])
      return url.searchParams.get('page') === '1'
        ? send(200, [mergeRequest(1), mergeRequest(2, { has_conflicts: true })], {
            'x-next-page': '2',
          })
        : send(200, [mergeRequest(3, { blocking_discussions_resolved: false })])
    }
    const detail = /^\/api\/v4\/projects\/11\/merge_requests\/(\d+)$/.exec(url.pathname)
    if (detail?.[1] !== undefined) {
      const status = PIPELINES[detail[1]]
      return send(200, { head_pipeline: status ? { status } : null })
    }
    send(404, { message: '404 Not Found' })
  })
}

let server: Server
let account: ConnectionFields
let supervisor: HostSupervisor
let inProcess: DaemonConnector
let inHost: DaemonConnector
const children: ChildChannel[] = []

beforeAll(async () => {
  server = fakeGitLab()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  account = { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
  const clock = { now: () => Date.now() }
  supervisor = createHostSupervisor({
    spawn: () => {
      const child = spawnChildChannel(
        { script: HOST_SCRIPT, args: ['--dck-extension-host'], env: hostEnvironment(process.env) },
        silentLogger,
      )
      children.push(child)
      return child
    },
    clock,
    scheduler: {
      after(milliseconds, task) {
        const timer = setTimeout(task, milliseconds)
        return () => clearTimeout(timer)
      },
    },
    logger: silentLogger,
    appVersion: '0.18.0',
    limits: HOST_LIMITS,
  })
  const connector = { ...GITLAB_CONNECTOR, id: 'acme-gitlab' }
  inHost = hostConnector({
    extension: {
      id: 'acme.gitlab',
      version: '1.0.0',
      location: join(dirname(HOST_SCRIPT), 'testing'),
      main: 'gitlab.ts',
      connectors: ['acme-gitlab'],
      permissions: { network: ['connection'] },
    },
    connector,
    supervisor,
    logger: silentLogger,
  })
  const [gitlab] = builtInConnectors([GITLAB_ENTRY], {
    http: createFetchHttpClient(),
    clock,
    keepLimits: false,
  })
  if (gitlab === undefined) throw new Error('invariant: the GitLab entry builds one connector')
  inProcess = gitlab
})

afterAll(async () => {
  await supervisor.shutdown()
  for (const child of children) child.kill()
  await new Promise((resolve) => server.close(resolve))
})

describe('GitLab through the extension host', () => {
  it.each([
    ['review', 3],
    ['mine', 1],
  ])(
    'should list the same %s items as in process when it runs in the host',
    async (view, count) => {
      // Arrange
      const withToken = { ...account, token: TOKEN }

      // Act
      const expected = await inProcess.source.items(view, withToken)
      const actual = await inHost.source.items(view, withToken)

      // Assert
      expect(expected.ok && expected.value.length).toBe(count)
      expect(actual).toEqual(expected)
    },
  )

  it('should find the same user as in process when it runs in the host', async () => {
    // Arrange
    const withToken = { ...account, token: TOKEN }

    // Act
    const expected = await inProcess.source.currentUser(withToken)
    const actual = await inHost.source.currentUser(withToken)

    // Assert
    expect(actual).toEqual(expected)
  })

  it('should report a rejected token with the meaning the built-in gives it', async () => {
    // Arrange
    const withToken = { ...account, token: 'another-token' }

    // Act
    const expected = await inProcess.source.items('review', withToken)
    const actual = await inHost.source.items('review', withToken)

    // Assert
    expect(expected.ok ? undefined : expected.error.data?.code).toBe('DCK-GLB-001')
    expect(actual.ok ? undefined : actual.error.data?.code).toBe('DCK-CON-001')
  })
})
