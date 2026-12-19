import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { createPrompt } from './prompt.ts'

function streams(isTTY: boolean) {
  const input = Object.assign(new PassThrough(), { isTTY })
  const output = new PassThrough()
  const written: string[] = []
  output.on('data', (chunk: Buffer) => written.push(chunk.toString()))
  return { input, output, written }
}

describe('createPrompt', () => {
  it('should be interactive only when stdin is a terminal', () => {
    expect(createPrompt(streams(true)).interactive).toBe(true)
    expect(createPrompt(streams(false)).interactive).toBe(false)
  })

  it('should write the question and return the line when the user answers', async () => {
    const io = streams(true)
    const prompt = createPrompt(io)

    const answer = prompt.ask('Install acme.nord 1.2.0? [y/N] ')
    io.input.write('y\n')

    expect(await answer).toBe('y')
    expect(io.written.join('')).toContain('Install acme.nord 1.2.0? [y/N] ')
  })

  it('should read an empty answer when the input closes before a line', async () => {
    const io = streams(true)
    const prompt = createPrompt(io)

    const answer = prompt.ask('Install acme.nord 1.2.0? [y/N] ')
    io.input.end()

    expect(await answer).toBe('')
  })

  it('should read an empty answer when the user presses Ctrl+C', async () => {
    const io = streams(true)
    const prompt = createPrompt(io)

    const answer = prompt.ask('Install acme.nord 1.2.0? [y/N] ')
    io.input.write('\u0003')

    expect(await answer).toBe('')
  })
})
