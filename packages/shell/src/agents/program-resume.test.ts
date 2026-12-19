import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createProgramResume, dropInheritedTokens } from './program-resume.ts'

const NOW = 1_800_000_000
const ID = '019b2a3c-4d5e-7f60-8a1b-2c3d4e5f6a7b'
const sha256Hex = (text: string) => createHash('sha256').update(text).digest('hex')
const base64 = (text: string) => Buffer.from(text).toString('base64')

function setup(enabled = true) {
  let next = 0
  const resume = createProgramResume({
    enabled: () => enabled,
    token: () => `pane-token-0123456789-${next++}`,
    sha256Hex,
    now: () => NOW,
  })
  return { resume }
}

// Signed with the token the terminal handed to its first process, as Codex signs it
function codexReport(token: string, options: { time?: number; clear?: boolean } = {}) {
  const what = options.clear
    ? 'clear=1'
    : `argv=${['/opt/codex/bin/codex', 'resume', ID].map(base64).join(',')}`
  const body = `pid=4242:time=${options.time ?? NOW}:${what}`
  return `${body}:mac=${sha256Hex(`${body}:${token}`)}`
}

describe('createProgramResume', () => {
  it('should give each terminal its own token when the setting is on', () => {
    const { resume } = setup()

    const tokens = [resume.issue(1), resume.issue(2)]

    expect(tokens).toEqual([
      { OSC7577_TOKEN: 'pane-token-0123456789-0' },
      { OSC7577_TOKEN: 'pane-token-0123456789-1' },
    ])
  })

  it('should give no token and read no report when the setting is off', () => {
    const { resume } = setup(false)

    const env = resume.issue(1)

    expect(env).toEqual({})
    expect(resume.read(1, codexReport('pane-token-0123456789-0'))).toBeUndefined()
  })

  it("should read the conversation when the report is signed with that terminal's token", () => {
    const { resume } = setup()
    const first = resume.issue(1).OSC7577_TOKEN ?? ''
    const second = resume.issue(2).OSC7577_TOKEN ?? ''

    const results = [resume.read(1, codexReport(first)), resume.read(1, codexReport(second))]

    expect(results).toEqual([
      { kind: 'conversation', conversation: { agent: 'codex', id: ID } },
      undefined,
    ])
  })

  it('should ignore a report older than the last one its program sent', () => {
    const { resume } = setup()
    const token = resume.issue(1).OSC7577_TOKEN ?? ''
    resume.read(1, codexReport(token, { clear: true }))

    const replayed = resume.read(1, codexReport(token, { time: NOW - 1 }))

    expect(replayed).toBeUndefined()
  })

  it('should read nothing once the terminal is gone', () => {
    const { resume } = setup()
    const token = resume.issue(1).OSC7577_TOKEN ?? ''

    resume.forget(1)

    expect(resume.read(1, codexReport(token))).toBeUndefined()
  })
})

describe('dropInheritedTokens', () => {
  it('should remove a token the cockpit was started with when it starts', () => {
    const env: Record<string, string | undefined> = {
      OSC7577_TOKEN: 'outer-token-0123456789ab',
      PROGRAM_RESUME_TOKEN: 'older-token-0123456789ab',
      HOME: '/home/ana',
    }

    dropInheritedTokens(env)

    expect(env).toEqual({ HOME: '/home/ana' })
  })
})
