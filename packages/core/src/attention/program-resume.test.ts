import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { checkResumeReport, type ResumeCheck, tabResumeOf } from './program-resume.ts'

const TOKEN = 'pane-token-0123456789abcdef'
const NOW = 1_800_000_000
const ID = '019b2a3c-4d5e-7f60-8a1b-2c3d4e5f6a7b'
const CODEX =
  '/home/ana/.npm/lib/node_modules/@openai/codex/vendor/x86_64-unknown-linux-musl/bin/codex'

const sha256Hex = (text: string) => createHash('sha256').update(text).digest('hex')
const base64 = (text: string) => Buffer.from(text, 'utf8').toString('base64')

// A report as Codex 0.179.0 writes it (codex-rs/tui/src/app/terminal_resume.rs): the body, then the
// SHA-256 of "body:token"
function report(body: string, token = TOKEN) {
  return `${body}:mac=${sha256Hex(`${body}:${token}`)}`
}

function codexBody(options: { time?: number; args?: string[]; cwd?: string } = {}) {
  const argv = [CODEX, 'resume', ID, ...(options.args ?? [])].map(base64).join(',')
  const cwd = options.cwd ?? '/home/ana/acme/api'
  return `pid=4242:time=${options.time ?? NOW}:argv=${argv}:cwd=${base64(cwd)}`
}

function check(lastTime?: number): ResumeCheck {
  return { token: TOKEN, now: NOW, lastTime: () => lastTime, sha256Hex }
}

describe('checkResumeReport', () => {
  it('should read the command and the folder when Codex reports its conversation', () => {
    // Arrange
    const body = codexBody({ args: ['--no-daemon'] })

    // Act
    const verdict = checkResumeReport(report(body), check())

    // Assert
    expect(verdict).toEqual({
      kind: 'accepted',
      pid: 4242,
      time: NOW,
      record: {
        kind: 'command',
        argv: [CODEX, 'resume', ID, '--no-daemon'],
        cwd: '/home/ana/acme/api',
      },
    })
  })

  it('should read a clear when the program says it has nothing to resume', () => {
    const verdict = checkResumeReport(report(`pid=4242:time=${NOW}:clear=1`), check())

    expect(verdict).toEqual({ kind: 'accepted', pid: 4242, time: NOW, record: { kind: 'clear' } })
  })

  it('should ignore the report when it is signed with another token or not signed', () => {
    const results = [
      checkResumeReport(report(codexBody(), 'another-token-0123456789'), check()),
      checkResumeReport(codexBody(), check()),
      checkResumeReport(`${codexBody()}:mac=${'0'.repeat(64)}`, check()),
    ]

    expect(results).toEqual([{ kind: 'ignored' }, { kind: 'ignored' }, { kind: 'ignored' }])
  })

  it('should ignore the report when its time is far from now or older than the last one accepted', () => {
    const results = [
      checkResumeReport(report(codexBody({ time: NOW - 61 })), check()),
      checkResumeReport(report(codexBody({ time: NOW + 61 })), check()),
      checkResumeReport(report(codexBody({ time: NOW - 5 })), check(NOW - 4)),
    ]

    expect(results).toEqual([{ kind: 'ignored' }, { kind: 'ignored' }, { kind: 'ignored' }])
  })

  it('should take the report when it is as old as the last one accepted', () => {
    const verdict = checkResumeReport(report(codexBody({ time: NOW - 4 })), check(NOW - 4))

    expect(verdict.kind).toBe('accepted')
  })

  it('should ignore the report when it is longer than the protocol allows', () => {
    const body = `${codexBody()}:pad=${'a'.repeat(2048)}`

    expect(checkResumeReport(report(body), check())).toEqual({ kind: 'ignored' })
  })

  it('should clear the record when a signed report breaks the protocol', () => {
    // Arrange: both kinds at once, a relative program, a relative folder, a key it must know, a repeat
    const argv = (program: string) => [program, 'resume', ID].map(base64).join(',')
    const bodies = [
      `pid=1:time=${NOW}:argv=${argv(CODEX)}:clear=1`,
      `pid=1:time=${NOW}:argv=${argv('bin/codex')}`,
      `pid=1:time=${NOW}:argv=${argv(CODEX)}:cwd=${base64('acme/api')}`,
      `pid=1:time=${NOW}:argv=${argv(CODEX)}:need=env`,
      `pid=1:time=${NOW}:argv=${argv(CODEX)}:cwd=not*base64`,
      `pid=1:time=${NOW}:argv=${argv(CODEX)},${base64('line\nbreak')}`,
      `pid=1:time=${NOW}:argv=,${base64('resume')}`,
      `pid=1:time=${NOW}`,
    ]

    // Act
    const records = bodies.map((body) => {
      const verdict = checkResumeReport(report(body), check())
      return verdict.kind === 'accepted' ? verdict.record : verdict
    })

    // Assert
    expect(records).toEqual(bodies.map(() => ({ kind: 'clear' })))
  })

  it('should ignore a key it does not know when the report does not need it', () => {
    const verdict = checkResumeReport(report(`${codexBody()}:extra=1`), check())

    expect(verdict.kind === 'accepted' && verdict.record.kind).toBe('command')
  })
})

describe('tabResumeOf', () => {
  it('should give the agent conversation when the command is an agent resuming one', () => {
    const results = [
      tabResumeOf({ kind: 'command', argv: [CODEX, 'resume', ID] }),
      tabResumeOf({ kind: 'command', argv: ['codex', 'resume', ID, '--no-daemon'] }),
    ]

    expect(results).toEqual([
      { kind: 'conversation', conversation: { agent: 'codex', id: ID } },
      { kind: 'conversation', conversation: { agent: 'codex', id: ID } },
    ])
  })

  it('should give no conversation when the program cleared its record', () => {
    expect(tabResumeOf({ kind: 'clear' })).toEqual({ kind: 'none' })
  })

  it('should give nothing when the command is another program or an id that is not a UUID', () => {
    const results = [
      tabResumeOf({ kind: 'command', argv: ['/usr/bin/vim', 'notes.md'] }),
      tabResumeOf({ kind: 'command', argv: [CODEX, 'resume', `${ID}; rm -rf /home/ana`] }),
      tabResumeOf({ kind: 'command', argv: [CODEX, 'resume', ID, '--dangerously-bypass'] }),
      tabResumeOf({ kind: 'command', argv: [CODEX, 'fork', ID] }),
    ]

    expect(results).toEqual([undefined, undefined, undefined, undefined])
  })
})
