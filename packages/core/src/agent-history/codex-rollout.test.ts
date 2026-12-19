import { describe, expect, it } from 'vitest'
import { readCodexRollout } from './codex-rollout.ts'

const ID = '5973b6c0-94b8-487b-a530-2aeb6098ae0e'
const NAME = `rollout-2025-05-07T17-24-21-${ID}`
const line = (record: object) => JSON.stringify(record)
const meta = (extra: object = {}) =>
  line({
    type: 'session_meta',
    payload: {
      id: ID,
      cwd: '/home/ana/acme/web',
      git: { branch: 'feat/csv', commit_hash: 'abc' },
      ...extra,
    },
  })
const typed = (message: string) =>
  line({ type: 'event_msg', payload: { type: 'user_message', message } })
const said = (text: string) =>
  line({
    type: 'response_item',
    payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
  })
const whole = (...lines: string[]) => ({ head: `${lines.join('\n')}\n`, tail: '', name: NAME })

describe('readCodexRollout', () => {
  it('should read the id, the folder and the branch when the rollout starts with its meta', () => {
    // Arrange
    const slices = whole(
      meta(),
      said('<environment_context>x</environment_context>'),
      typed('Add tests to the CSV parser'),
    )

    // Act
    const summary = readCodexRollout(slices)

    // Assert
    expect(summary).toEqual({
      id: ID,
      title: 'Add tests to the CSV parser',
      prompt: 'Add tests to the CSV parser',
      cwd: '/home/ana/acme/web',
      branch: 'feat/csv',
    })
  })

  it('should take the request from the messages when the rollout has no user events', () => {
    // Arrange
    const slices = whole(
      meta(),
      said('# AGENTS.md instructions for /home/ana/acme/web'),
      said('Explain the build'),
    )

    // Act
    const summary = readCodexRollout(slices)

    // Assert
    expect(summary?.title).toBe('Explain the build')
  })

  it('should find the folder in the first line when the head cut it before its end', () => {
    // Arrange
    const long = meta({ base_instructions: { text: 'x'.repeat(200) } })
    const slices = {
      head: long.slice(0, 120),
      tail: `${typed('first')}\n${typed('Rename the module')}\n`,
      name: NAME,
    }

    // Act
    const summary = readCodexRollout(slices)

    // Assert
    expect(summary).toMatchObject({ id: ID, cwd: '/home/ana/acme/web', title: 'Rename the module' })
  })

  it('should read the folder from the first turn when the rollout predates session meta', () => {
    // Arrange
    const slices = whole(
      line({ id: ID, timestamp: '2025-04-01T10:00:00Z', instructions: null }),
      line({
        type: 'message',
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: '<environment_context><cwd>/home/ana/acme/api</cwd></environment_context>',
          },
        ],
      }),
      line({ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Ship it' }] }),
    )

    // Act
    const summary = readCodexRollout(slices)

    // Assert
    expect(summary).toMatchObject({ cwd: '/home/ana/acme/api', title: 'Ship it' })
  })

  it('should return nothing when the user never asked anything', () => {
    // Arrange
    const slices = whole(meta())

    // Act
    const summary = readCodexRollout(slices)

    // Assert
    expect(summary).toBeUndefined()
  })
})
