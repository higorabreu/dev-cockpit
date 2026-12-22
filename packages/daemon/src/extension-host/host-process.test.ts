import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { spawnChildChannel } from '@dck/adapter-node-net'
import {
  type ChildChannel,
  type ErrorBody,
  HOST_LIMITS,
  HOST_METHODS,
  type HostLimits,
  hostEnvironment,
  type Result,
  type Scheduler,
  silentLogger,
} from '@dck/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createHostSupervisor, type HostExtension, type HostSupervisor } from './supervisor.ts'

// The real host process, as the daemon starts it in development
const HOST_SCRIPT = createRequire(import.meta.url).resolve('@dck/extension-host/main')
const FIXTURES = join(dirname(HOST_SCRIPT), 'testing')

const TOKEN = 'acme-token-123'
const ACCOUNT = { url: 'https://tracker.example.com', token: 'good-token' }
const ITEMS = { connector: 'acme-tracker', view: 'acme-tasks', account: ACCOUNT }

const timers: Scheduler = {
  after(milliseconds, task) {
    const timer = setTimeout(task, milliseconds)
    return () => clearTimeout(timer)
  },
}

const codeOf = (result: Result<unknown, ErrorBody>) =>
  result.ok ? undefined : result.error.data?.code

const extension = (main: string): HostExtension => ({
  id: 'acme.tracker',
  version: '1.0.0',
  location: FIXTURES,
  main,
  connectors: ['acme-tracker'],
  permissions: { network: ['connection'] },
})

let supervisor: HostSupervisor | undefined
const children: ChildChannel[] = []

function start(limits: HostLimits = HOST_LIMITS) {
  // A token the daemon holds in its own environment must not reach the host
  const env = hostEnvironment({ ...process.env, ACME_TOKEN: TOKEN, DCK_PROFILE: 'dev' })
  supervisor = createHostSupervisor({
    spawn: () => {
      const child = spawnChildChannel(
        { script: HOST_SCRIPT, args: ['--dck-extension-host'], env },
        silentLogger,
      )
      children.push(child)
      return child
    },
    clock: { now: () => Date.now() },
    scheduler: timers,
    logger: silentLogger,
    appVersion: '0.18.0',
    limits,
  })
  return supervisor
}

const exited = (child: ChildChannel | undefined) =>
  new Promise<void>((resolve) => child?.onExit(resolve) ?? resolve())

afterEach(async () => {
  await supervisor?.shutdown()
  for (const child of children.splice(0)) child.kill()
  supervisor = undefined
})

describe('extension host process', () => {
  it('should answer a connector call from a real host process', async () => {
    // Arrange
    const host = start()

    const startedAt = performance.now()

    // Act
    const result = await host.call(extension('acme-tracker.mjs'), HOST_METHODS.items, ITEMS)

    // Assert
    expect(result).toMatchObject({ ok: true, value: { ok: true, value: [{ key: 'ACME-12' }] } })
    expect(children).toHaveLength(1)
    // The budget is 150 ms to start; a shared CI runner only gets a loose bound
    expect(performance.now() - startedAt).toBeLessThan(3_000)
  })

  it('should start a new host after a crash and answer from it', async () => {
    // Arrange
    const host = start()
    const crashing = extension('crashing.mjs')
    const lost = await host.call(crashing, HOST_METHODS.items, ITEMS)

    // Act
    const result = await host.call(crashing, HOST_METHODS.currentUser, {
      connector: 'acme-tracker',
      account: ACCOUNT,
    })

    // Assert
    expect(lost.ok).toBe(false)
    expect(result).toEqual({ ok: true, value: { ok: true, value: { name: 'Ana' } } })
    expect(children).toHaveLength(2)
  })

  it('should kill a busy host and keep the daemon responsive when a call never yields', async () => {
    // Arrange
    const host = start({ ...HOST_LIMITS, callMs: 300, pingMs: 300 })
    const busy = extension('busy.mjs')
    // Starts the host first, so only the busy call is measured
    await host.call(busy, HOST_METHODS.currentUser, { connector: 'acme-tracker', account: ACCOUNT })
    let last = process.threadCpuUsage()
    let longestWorkMs = 0
    // CPU time and not the timer's lag, which also grows when the machine itself pauses
    const sample = () => {
      const now = process.threadCpuUsage()
      const workMs = (now.user + now.system - last.user - last.system) / 1_000
      longestWorkMs = Math.max(longestWorkMs, workMs)
      last = now
    }
    const probe = setInterval(sample, 10)
    const before = performance.eventLoopUtilization()

    // Act
    const result = await host.call(busy, HOST_METHODS.items, ITEMS)
    await exited(children[0])
    const { utilization } = performance.eventLoopUtilization(before)
    clearInterval(probe)
    sample()

    // Assert
    expect(codeOf(result)).toBe('DCK-EXT-011')
    expect(longestWorkMs).toBeLessThan(50)
    // Waiting synchronously for the host uses no CPU but keeps the loop active for a whole deadline
    expect(utilization).toBeGreaterThan(0)
    expect(utilization).toBeLessThan(0.25)
  })

  it('should give the host only the allowed environment when it starts', async () => {
    // Arrange
    const host = start()

    // Act
    const result = await host.call(extension('environment.mjs'), HOST_METHODS.currentUser, {
      connector: 'acme-tracker',
      account: ACCOUNT,
    })

    // Assert
    expect(result).toEqual({
      ok: true,
      value: { ok: true, value: { username: 'dev', name: 'absent' } },
    })
  })

  it('should end the host process when the daemon closes its channel', async () => {
    // Arrange
    const host = start()
    await host.call(extension('acme-tracker.mjs'), HOST_METHODS.items, ITEMS)
    const child = children[0]

    // Act
    child?.transport.close()

    // Assert
    await expect(exited(child)).resolves.toBeUndefined()
  })
})
