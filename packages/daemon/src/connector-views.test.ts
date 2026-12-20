import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNodeStateFiles } from '@dck/adapter-node-fs'
import { BUILT_IN_CONNECTORS } from '@dck/connectors'
import { trackerEntry } from '@dck/connectors/testing'
import {
  connectorTokenKey,
  errorBody,
  fail,
  GITHUB_CONNECTOR,
  GITLAB_CONNECTOR,
  JIRA_CONNECTOR,
  ok,
  silentLogger,
} from '@dck/core'
import { FakeClock, MemorySecretStore, TRACKER_CONNECTOR } from '@dck/core/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { builtInConnectors } from './connector-sources.ts'
import { createConnectorViews } from './connector-views.ts'

// Records which keys are read; the store stays empty, so no view reaches the network
class RecordingSecretStore extends MemorySecretStore {
  readonly read: string[] = []
  override async get(key: string) {
    this.read.push(key)
    return super.get(key)
  }
}

// No view reaches the network: the stores are empty or the clients are faked
const context = {
  http: { get: async () => fail(errorBody('DCK-NET-001', 'offline')) },
  clock: new FakeClock(1_000),
  keepLimits: true,
}

let stateDir = ''
beforeEach(async () => {
  stateDir = await mkdtemp(join(tmpdir(), 'dck-connector-views-'))
})
afterEach(() => rm(stateDir, { recursive: true, force: true }))

describe('createConnectorViews', () => {
  it("should read each connector's token from the given store when its views refresh", async () => {
    // Arrange
    const secrets = new RecordingSecretStore()
    const views = createConnectorViews({
      stateDir,
      files: createNodeStateFiles(),
      clock: context.clock,
      logger: silentLogger,
      secrets,
      profile: 'dev',
      connectors: builtInConnectors(BUILT_IN_CONNECTORS, context),
    })
    const gitlab = views.get(GITLAB_CONNECTOR.id)
    const jira = views.get(JIRA_CONNECTOR.id)
    const github = views.get(GITHUB_CONNECTOR.id)
    await gitlab?.configure({ url: 'https://gitlab.example.com' })
    await jira?.configure({ url: 'https://acme.example.com', email: 'ana@example.com' })
    await github?.configure({ url: 'https://github.example.com' })

    // Act
    await gitlab?.refresh(GITLAB_CONNECTOR.views[0].id)
    await jira?.refresh(JIRA_CONNECTOR.views[0].id)
    await github?.refresh(GITHUB_CONNECTOR.views[1].id)

    // Assert
    expect(secrets.read).toEqual([
      connectorTokenKey(GITLAB_CONNECTOR.id, 'dev'),
      connectorTokenKey(JIRA_CONNECTOR.id, 'dev'),
      connectorTokenKey(GITHUB_CONNECTOR.id, 'dev'),
    ])
    expect((await gitlab?.snapshot(GITLAB_CONNECTOR.views[0].id))?.state).toBe('unconfigured')
  })

  it('should build one views service per connector of the registry when given the built-in list', () => {
    const views = createConnectorViews({
      stateDir,
      files: createNodeStateFiles(),
      clock: context.clock,
      logger: silentLogger,
      secrets: new MemorySecretStore(),
      connectors: builtInConnectors(BUILT_IN_CONNECTORS, context),
    })

    expect([...views.keys()]).toEqual(['github', 'gitlab', 'jira'])
    expect([...views.values()].map((service) => service.views)).toEqual([
      ['github-review', 'github-mine'],
      ['review', 'mine'],
      ['tasks'],
    ])
  })

  it('should serve a connector added only to the registry with its own token and cache file when it refreshes', async () => {
    // Arrange
    const secrets = new MemorySecretStore()
    await secrets.set(connectorTokenKey(TRACKER_CONNECTOR.id, undefined), 'tracker-token')
    const created: { url: string; token: string }[] = []
    const tracker = trackerEntry(
      {
        currentUser: async () => ok({ id: '1', username: 'ana', name: 'Ana' }),
        mergeRequests: async () => ok([]),
      },
      created,
    )
    const views = createConnectorViews({
      stateDir,
      files: createNodeStateFiles(),
      clock: context.clock,
      logger: silentLogger,
      secrets,
      connectors: builtInConnectors([...BUILT_IN_CONNECTORS, tracker], context),
    })
    const service = views.get(TRACKER_CONNECTOR.id)
    await service?.configure({ url: 'https://tracker.example.com' })

    // Act
    await service?.refresh('tracker-review')

    // Assert
    expect(service?.views).toEqual(['tracker-review'])
    expect(created).toEqual([{ url: 'https://tracker.example.com', token: 'tracker-token' }])
    expect((await service?.snapshot('tracker-review'))?.state).toBe('idle')
    expect(await readdir(stateDir)).toContain('tracker-views-cache.json')
  })
})
