import { describe, expect, it } from 'vitest'
import { silentLogger } from '../ports/logger.ts'
import { connectLoopback } from '../testing/loopback.ts'
import { createClient } from './client.ts'
import { createHub } from './hub.ts'
import { errorBody } from './protocol.ts'

describe('createClient', () => {
  it('should fail pending requests with a closed connection error when the transport closes', async () => {
    const hub = createHub({ preso: () => new Promise(() => {}) }, silentLogger)
    const client = createClient(connectLoopback(hub))

    const pending = client.request('preso')
    client.close()
    const result = await pending

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.data?.code).toBe('DCK-IPC-005')
  })

  it('should fail at once with a closed connection error when a request follows the close', async () => {
    // Arrange
    const hub = createHub({ answer: () => 'late' }, silentLogger)
    const client = createClient(connectLoopback(hub))
    client.close()

    // Act
    const result = await client.request('answer')

    // Assert
    expect(result.ok ? undefined : result.error.data?.code).toBe('DCK-IPC-005')
  })
})

describe('request cancellation', () => {
  it('should settle with the given failure and abort the handler when the signal aborts', async () => {
    // Arrange
    let aborted: Promise<boolean> | undefined
    const hub = createHub(
      {
        slow: (_params, _peer, signal) => {
          aborted = new Promise((resolve) => signal.addEventListener('abort', () => resolve(true)))
          return new Promise(() => {})
        },
      },
      silentLogger,
    )
    const client = createClient(connectLoopback(hub))
    const controller = new AbortController()

    // Act
    const pending = client.request('slow', undefined, {
      signal: controller.signal,
      failure: errorBody('DCK-IPC-002', 'deadline'),
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    controller.abort()
    const result = await pending

    // Assert
    expect(!result.ok && result.error.message).toContain('deadline')
    expect(await aborted).toBe(true)
  })

  it('should not send the request when the signal has already aborted', async () => {
    // Arrange
    let called = false
    const hub = createHub({ ping: () => (called = true) }, silentLogger)
    const client = createClient(connectLoopback(hub))

    // Act
    const result = await client.request('ping', undefined, {
      signal: AbortSignal.abort(),
      failure: errorBody('DCK-IPC-002'),
    })

    // Assert
    expect(result.ok).toBe(false)
    expect(called).toBe(false)
  })

  it('should keep the answer when it arrives before the signal aborts', async () => {
    // Arrange
    const hub = createHub({ ping: () => 'pong' }, silentLogger)
    const client = createClient(connectLoopback(hub))
    const controller = new AbortController()

    // Act
    const result = await client.request('ping', undefined, {
      signal: controller.signal,
      failure: errorBody('DCK-IPC-002'),
    })
    controller.abort()

    // Assert
    expect(result).toEqual({ ok: true, value: 'pong' })
  })
})

describe('hub disconnection', () => {
  it('should abort the running handlers when the peer disconnects', async () => {
    // Arrange
    let aborted: Promise<boolean> | undefined
    const hub = createHub(
      {
        slow: (_params, _peer, signal) => {
          aborted = new Promise((resolve) => signal.addEventListener('abort', () => resolve(true)))
          return new Promise(() => {})
        },
      },
      silentLogger,
    )
    const client = createClient(connectLoopback(hub))

    // Act
    void client.request('slow')
    await new Promise((resolve) => setTimeout(resolve, 0))
    client.close()

    // Assert
    expect(await aborted).toBe(true)
  })
})
