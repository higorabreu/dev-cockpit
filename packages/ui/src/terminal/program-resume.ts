import { MAX_RESUME_REPORT, PROGRAM_RESUME_OSC } from '@dck/core'
import type { OscParser } from './program-status.ts'

// The command a program in this terminal reports to bring it back (OSC 7577), passed on unread: only the
// main process holds the terminal's token that proves it
export function attachProgramResume(parser: OscParser, report: (body: string) => void) {
  return parser.registerOscHandler(PROGRAM_RESUME_OSC, (data) => {
    if (data.length <= MAX_RESUME_REPORT) report(data)
    // Handled even when too long, so xterm prints nothing
    return true
  })
}
