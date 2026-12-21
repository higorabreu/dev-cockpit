import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient, silentLogger } from '@dck/core'
import { afterEach, describe, expect, it } from 'vitest'
import { spawnChildChannel } from './child.ts'

const core = join(import.meta.dirname, '..', '..', '..', 'core', 'src', 'index.ts')
const adapter = join(import.meta.dirname, 'child.ts')

// A child that answers over its parent channel: `echo` returns its params, `env` its environment
const childScript = `
import { createHub, silentLogger } from ${JSON.stringify(core)}
import { parentChannel } from ${JSON.stringify(adapter)}
const transport = parentChannel(silentLogger)
const hub = createHub({ echo: (params) => params, env: () => process.env }, silentLogger)
const connection = hub.connect({ send: transport.send })
transport.onMessage((message) => void connection.receive(message))
transport.onClose(() => process.exit(0))
`

const kills: Array<() => void> = []
afterEach(() => {
  for (const kill of kills.splice(0)) kill()
})

function start(env: Record<string, string> = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'dck-child-'))
  const script = join(folder, 'child.mjs')
  writeFileSync(script, childScript)
  const child = spawnChildChannel(
    { script, args: ['--dck-test-child'], env: { PATH: process.env.PATH ?? '', ...env } },
    silentLogger,
  )
  kills.push(() => child.kill())
  const exited = new Promise<void>((resolve) => child.onExit(resolve))
  return { child, client: createClient(child.transport), exited }
}

describe('spawnChildChannel', () => {
  it('should carry requests and answers over the channel when the child runs', async () => {
    // Arrange
    const { client } = start()

    // Act
    const result = await client.request('echo', { text: 'olá' })

    // Assert
    expect(result).toEqual({ ok: true, value: { text: 'olá' } })
  })

  it('should give the child only the environment it was handed when it starts', async () => {
    // Arrange
    process.env.DCK_TEST_SECRET = 'secret'
    const { client } = start({ DCK_PROFILE: 'dev' })

    // Act
    const result = await client.request('env')
    delete process.env.DCK_TEST_SECRET

    // Assert
    const env = result.ok ? (result.value as Record<string, string>) : {}
    expect(env.DCK_PROFILE).toBe('dev')
    expect(env.DCK_TEST_SECRET).toBeUndefined()
  })

  it('should end the child and close the channel when it is killed', async () => {
    // Arrange
    const { child, client, exited } = start()
    await client.request('echo', 1)
    const closed = new Promise<void>((resolve) => child.transport.onClose(resolve))

    // Act
    child.kill()

    // Assert
    await expect(exited).resolves.toBeUndefined()
    await expect(closed).resolves.toBeUndefined()
  })

  it('should let the child exit when the parent closes the channel', async () => {
    // Arrange
    const { child, client, exited } = start()
    await client.request('echo', 1)

    // Act
    child.transport.close()

    // Assert
    await expect(exited).resolves.toBeUndefined()
  })

  it('should report an exit when the script does not exist', async () => {
    // Arrange
    const child = spawnChildChannel(
      { script: join(tmpdir(), 'dck-no-such-script.mjs'), args: [], env: {} },
      silentLogger,
    )

    // Act
    const exited = new Promise<void>((resolve) => child.onExit(resolve))

    // Assert
    await expect(exited).resolves.toBeUndefined()
  })
})
