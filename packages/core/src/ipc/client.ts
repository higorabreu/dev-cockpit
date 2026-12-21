import type { Unsubscribe } from '../ports/pty.ts'
import { fail, ok, type Result } from '../result.ts'
import {
  CANCEL_REQUEST,
  type ErrorBody,
  errorBody,
  isNotification,
  isResponse,
  type Message,
} from './protocol.ts'

export interface Transport {
  send(message: Message): void
  onMessage(listener: (message: Message) => void): Unsubscribe
  onClose(listener: () => void): Unsubscribe
  close(): void
}

// When `signal` aborts, the peer is told the request is cancelled and it settles with `failure`
export interface Cancellation {
  readonly signal: AbortSignal
  readonly failure: ErrorBody
}

export interface Client {
  request(
    method: string,
    params?: unknown,
    cancellation?: Cancellation,
  ): Promise<Result<unknown, ErrorBody>>
  subscribe(topic: string, listener: (data: unknown) => void): Promise<Result<unknown, ErrorBody>>
  close(): void
}

export function createClient(transport: Transport): Client {
  let nextId = 1
  const pending = new Map<number, (result: Result<unknown, ErrorBody>) => void>()
  const topics = new Map<string, Set<(data: unknown) => void>>()

  transport.onMessage((message) => {
    if (isResponse(message)) {
      const settle = pending.get(message.id)
      pending.delete(message.id)
      if (settle) settle('error' in message ? fail(message.error) : ok(message.result))
    } else if (isNotification(message)) {
      for (const listener of topics.get(message.method) ?? []) listener(message.params)
    }
  })

  let closed = false

  transport.onClose(() => {
    closed = true
    for (const settle of pending.values()) settle(fail(errorBody('DCK-IPC-005')))
    pending.clear()
  })

  function request(method: string, params?: unknown, cancellation?: Cancellation) {
    return new Promise<Result<unknown, ErrorBody>>((resolve) => {
      if (cancellation?.signal.aborted) return resolve(fail(cancellation.failure))
      // A closed transport never answers, so the request would wait forever
      if (closed) return resolve(fail(errorBody('DCK-IPC-005')))
      const id = nextId++
      const cancel = () => {
        if (!pending.delete(id)) return
        transport.send({ jsonrpc: '2.0', method: CANCEL_REQUEST, params: { id } })
        resolve(fail(cancellation?.failure ?? errorBody('DCK-IPC-005')))
      }
      pending.set(id, (result) => {
        cancellation?.signal.removeEventListener('abort', cancel)
        resolve(result)
      })
      cancellation?.signal.addEventListener('abort', cancel, { once: true })
      transport.send({ jsonrpc: '2.0', id, method, params })
    })
  }

  return {
    request,
    async subscribe(topic, listener) {
      const listeners = topics.get(topic) ?? new Set<(data: unknown) => void>()
      listeners.add(listener)
      topics.set(topic, listeners)
      return request('subscribe', { topic })
    },
    close: () => transport.close(),
  }
}
