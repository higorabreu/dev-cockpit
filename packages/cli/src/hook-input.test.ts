import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { type HookStream, hookFacts, readHookInput } from './hook-input.ts'

function fakeStream(isTTY = false) {
  const emitter = new EventEmitter()
  let destroyed = false
  const stream: HookStream = {
    isTTY,
    on: emitter.on.bind(emitter),
    destroy: () => {
      destroyed = true
    },
  }
  return { stream, emitter, destroyed: () => destroyed }
}

describe('readHookInput', () => {
  it('should return what the hook wrote when the stream ends', async () => {
    const { stream, emitter, destroyed } = fakeStream()

    const reading = readHookInput(stream)
    emitter.emit('data', Buffer.from('{"session_id":'))
    emitter.emit('data', '"abc"}')
    emitter.emit('end')

    expect(await reading).toBe('{"session_id":"abc"}')
    expect(destroyed()).toBe(true)
  })

  it('should return nothing when the command runs in a terminal', async () => {
    const { stream } = fakeStream(true)

    expect(await readHookInput(stream)).toBeUndefined()
  })

  it('should give up when the stream stays open', async () => {
    const { stream, destroyed } = fakeStream()

    const value = await readHookInput(stream, 10)

    expect(value).toBeUndefined()
    expect(destroyed()).toBe(true)
  })

  it('should skip an event larger than the limit', async () => {
    const { stream, emitter } = fakeStream()

    const reading = readHookInput(stream)
    emitter.emit('data', 'x'.repeat(300 * 1024))

    expect(await reading).toBeUndefined()
  })
})

describe('hookFacts', () => {
  it('should take the session and the reason when the event carries them', () => {
    const facts = hookFacts(
      JSON.stringify({ session_id: 'abc', reason: 'clear', cwd: '/home/ana', prompt: 'hi' }),
    )

    expect(facts).toEqual({ session: 'abc', reason: 'clear' })
  })

  it('should return nothing when the input is missing, not JSON or not an object', () => {
    const results = [hookFacts(undefined), hookFacts('nope'), hookFacts('[1]'), hookFacts('null')]

    expect(results).toEqual([{}, {}, {}, {}])
  })
})
