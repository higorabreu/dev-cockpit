// @vitest-environment happy-dom
import { Terminal } from '@xterm/xterm'
import { describe, expect, it } from 'vitest'
import { attachProgramResume } from './program-resume.ts'

// A real xterm parser, so the sequences go through the same code as in a tab
function setup() {
  const terminal = new Terminal()
  const reports: string[] = []
  const handler = attachProgramResume(terminal.parser, (body) => void reports.push(body))
  const write = (data: string) => new Promise<void>((resolve) => terminal.write(data, resolve))
  const screen = () => terminal.buffer.active.getLine(0)?.translateToString(true) ?? ''
  return { handler, reports, write, screen }
}

const BODY = `pid=4242:time=1800000000:argv=L29wdC9jb2RleA==,cmVzdW1l:mac=${'a'.repeat(64)}`

describe('attachProgramResume', () => {
  it('should pass the whole report on when a program writes one, ending in ST or BEL', async () => {
    const { reports, write } = setup()

    await write(`\x1b]7577;${BODY}\x1b\\\x1b]7577;pid=1:time=2:clear=1:mac=${'b'.repeat(64)}\x07`)

    expect(reports).toEqual([BODY, `pid=1:time=2:clear=1:mac=${'b'.repeat(64)}`])
  })

  it('should print nothing and pass nothing on when the report is longer than the protocol allows', async () => {
    const { reports, write, screen } = setup()

    await write(`\x1b]7577;${'a'.repeat(2049)}\x1b\\ok`)

    expect(reports).toEqual([])
    expect(screen()).toBe('ok')
  })

  it('should stop passing reports on when the handler is disposed', async () => {
    const { handler, reports, write } = setup()

    handler.dispose()
    await write(`\x1b]7577;${BODY}\x1b\\`)

    expect(reports).toEqual([])
  })
})
