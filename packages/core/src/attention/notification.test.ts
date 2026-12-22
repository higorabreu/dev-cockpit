import { describe, expect, it } from 'vitest'
import { createTranslator } from '../i18n/translator.ts'
import { notificationText } from './notification.ts'

const { t } = createTranslator('en')
const finished = (source: 'agent' | 'command', process: string) =>
  ({ kind: 'finished', tabId: 'a', source, process, durationMs: 7000, notify: true }) as const

describe('notificationText', () => {
  it('should name the command and how long it ran when a command the shell ran finished', () => {
    expect(notificationText(finished('command', 'sleep'), 'shell 1', t)).toEqual({
      title: 'shell 1',
      body: 'sleep finished in 7 s',
    })
  })

  it('should say the agent answered when an agent ended its turn', () => {
    expect(notificationText(finished('agent', 'claude'), 'api', t)).toEqual({
      title: 'api',
      body: 'The agent answered in 7 s',
    })
  })

  it('should speak of the command when its name is unknown', () => {
    expect(notificationText(finished('command', ''), 'shell 1', t)).toEqual({
      title: 'shell 1',
      body: 'The command finished in 7 s',
    })
  })

  it('should say the agent needs the user when it stopped to ask', () => {
    const event = { kind: 'needs-you', tabId: 'a', notify: true } as const

    expect(notificationText(event, 'api', t)).toEqual({ title: 'api', body: 'The agent needs you' })
  })

  it('should put the hint on a line the system keeps when there is one', () => {
    const { body } = notificationText(finished('agent', 'claude'), 'api', t, 'F9 opens it')

    expect(body).toBe('The agent answered in 7 s\u2028F9 opens it')
  })

  it('should cut the title when the tab has a very long name', () => {
    expect(notificationText(finished('command', ''), 'a'.repeat(300), t).title).toHaveLength(200)
  })
})
