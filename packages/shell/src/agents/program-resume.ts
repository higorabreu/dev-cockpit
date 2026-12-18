import {
  checkResumeReport,
  LEGACY_RESUME_TOKEN_ENV,
  PROGRAM_RESUME_TOKEN_ENV,
  type TabResume,
  tabResumeOf,
} from '@dck/core'

export interface ProgramResumeOptions {
  // Read at each new terminal: turned off, programs are not told the terminal keeps their command
  enabled(): boolean
  // A fresh random token, 22 to 64 characters of [A-Za-z0-9_-]
  token(): string
  sha256Hex(text: string): string
  // Seconds since 1970
  now(): number
}

// Of one terminal: its token, and the time of the last report accepted from each of its programs
interface Terminal {
  readonly token: string
  readonly times: Map<number, number>
}

// Bounds what a terminal remembers of programs that came and went
const MAX_PROGRAMS = 32

// The Program Resume Protocol's side in the main process (OSC 7577): each terminal gets its own token at
// spawn and the window hands each report back here to be checked, so the token never leaves this process
export function createProgramResume(options: ProgramResumeOptions) {
  const terminals = new Map<number, Terminal>()
  return {
    // What a new terminal adds to its environment
    issue(ptyId: number): Record<string, string> {
      if (!options.enabled()) return {}
      const token = options.token()
      terminals.set(ptyId, { token, times: new Map() })
      return { [PROGRAM_RESUME_TOKEN_ENV]: token }
    },
    forget(ptyId: number) {
      terminals.delete(ptyId)
    },
    // A report a program wrote to that terminal; undefined when it changes nothing
    read(ptyId: number, report: string): TabResume | undefined {
      const terminal = terminals.get(ptyId)
      if (!terminal) return undefined
      const verdict = checkResumeReport(report, {
        token: terminal.token,
        now: options.now(),
        lastTime: (pid) => terminal.times.get(pid),
        sha256Hex: options.sha256Hex,
      })
      if (verdict.kind === 'ignored') return undefined
      if (terminal.times.size >= MAX_PROGRAMS) terminal.times.clear()
      terminal.times.set(verdict.pid, verdict.time)
      return tabResumeOf(verdict.record)
    },
  }
}

export type ProgramResume = ReturnType<typeof createProgramResume>

// A token the cockpit itself was started with belongs to the terminal it was started from, never to a tab
export function dropInheritedTokens(env: Record<string, string | undefined>) {
  delete env[PROGRAM_RESUME_TOKEN_ENV]
  delete env[LEGACY_RESUME_TOKEN_ENV]
}
