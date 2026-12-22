import type { IBuffer, IBufferLine, Terminal } from '@xterm/xterm'

// The terminal as the search addon reads it, each line cut at the terminal's width. In a full-screen program
// xterm keeps the cells past a width that shrank: the addon would count that unseen text and throw while
// outlining it, also from its own timer, where no caller can catch it
export function visibleText(terminal: Terminal): Terminal {
  const cutLine = (line: IBufferLine): IBufferLine =>
    Object.create(line, {
      translateToString: {
        value: (trimRight?: boolean, start?: number, end = terminal.cols) =>
          line.translateToString(trimRight, start, Math.min(end, terminal.cols)),
      },
    })
  const cutBuffer = (buffer: IBuffer): IBuffer =>
    Object.create(buffer, {
      getLine: {
        value(y: number) {
          const line = buffer.getLine(y)
          return line && cutLine(line)
        },
      },
    })
  return Object.create(terminal, {
    buffer: { get: () => ({ active: cutBuffer(terminal.buffer.active) }) },
  })
}
