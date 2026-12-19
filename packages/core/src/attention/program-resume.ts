import { reportedConversation } from '../agent-history/conversation-query.ts'
import type { SavedConversation } from '../tabs/saved-tabs.ts'

// The Program Resume Protocol, a draft terminal protocol: a program tells its terminal the command that
// brings it back, signed with a token only that terminal's programs know. Codex writes it since 0.176.0
export const PROGRAM_RESUME_OSC = 7577

// The terminal hands each new terminal's first process its own token in this variable
export const PROGRAM_RESUME_TOKEN_ENV = 'OSC7577_TOKEN'
// An older draft's name, never handed on: a token from the cockpit's own terminal is not the tab's
export const LEGACY_RESUME_TOKEN_ENV = 'PROGRAM_RESUME_TOKEN'

// The protocol's advice: a report further than this from the clock is not from now
export const RESUME_REPORT_WINDOW_S = 60
// The protocol keeps a whole report within what every terminal reads
export const MAX_RESUME_REPORT = 2048

// What one accepted report says about its program: the command that brings it back, or that it has none
export type ResumeRecord =
  | { readonly kind: 'command'; readonly argv: readonly string[]; readonly cwd?: string }
  | { readonly kind: 'clear' }

export type ResumeVerdict =
  // A bad signature or an old time changes nothing, as the protocol asks
  | { readonly kind: 'ignored' }
  | {
      readonly kind: 'accepted'
      readonly pid: number
      readonly time: number
      readonly record: ResumeRecord
    }

export interface ResumeCheck {
  readonly token: string
  // Seconds since 1970
  readonly now: number
  // The time of the last report accepted from that process in the same terminal
  lastTime(pid: number): number | undefined
  sha256Hex(text: string): string
}

const KEY = /^[a-z]+$/
const VALUE = /^[A-Za-z0-9_.,+/=-]*$/
const MAC = /^[0-9a-f]{64}$/
const COUNT = /^[1-9][0-9]{0,15}$/
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what it refuses
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/
const ABSOLUTE = /^(?:\/|[A-Za-z]:[\\/])/
// The keys this reader knows; a report that needs another one is refused
const KNOWN = new Set(['pid', 'time', 'argv', 'cwd', 'clear', 'need'])

const utf8 = new TextDecoder('utf-8', { fatal: true })

// One base64 element as text, undefined when it is not strict base64 of UTF-8 without control characters
function decoded(value: string): string | undefined {
  if (!BASE64.test(value)) return undefined
  try {
    const text = utf8.decode(Uint8Array.from(atob(value), (char) => char.charCodeAt(0)))
    return CONTROL.test(text) ? undefined : text
  } catch {
    // Not UTF-8: the element is refused with its report
    return undefined
  }
}

// The pairs it can read, and whether every pair was well formed and given once
function pairsOf(signed: string) {
  const pairs = new Map<string, string>()
  let wellFormed = true
  for (const pair of signed.split(':')) {
    const equals = pair.indexOf('=')
    const key = pair.slice(0, equals)
    const value = pair.slice(equals + 1)
    if (equals < 0 || !KEY.test(key) || !VALUE.test(value) || pairs.has(key)) wellFormed = false
    else pairs.set(key, value)
  }
  return { pairs, wellFormed }
}

function commandOf(argv: string): readonly string[] | undefined {
  const words = argv.split(',').map(decoded)
  const [program] = words
  if (!program || words.some((word) => word === undefined)) return undefined
  // A bare name is found on PATH; a relative path would depend on the folder
  if (/[\\/]/.test(program) && !ABSOLUTE.test(program)) return undefined
  return words as readonly string[]
}

// The rules past the signature and the time; a report that breaks one clears its program's record
function recordOf(pairs: Map<string, string>): ResumeRecord {
  const clear = { kind: 'clear' } as const
  const need = pairs.get('need')
  if (need !== undefined && need.split(',').some((key) => !KNOWN.has(key))) return clear
  const argv = pairs.get('argv')
  // A report carries a command or `clear=1`; both at once is refused, which drops the record too
  if (argv === undefined || pairs.has('clear')) return clear
  const command = commandOf(argv)
  const cwdValue = pairs.get('cwd')
  const cwd = cwdValue === undefined ? undefined : decoded(cwdValue)
  if (!command || (cwdValue !== undefined && (cwd === undefined || !ABSOLUTE.test(cwd))))
    return clear
  return { kind: 'command', argv: command, ...(cwd === undefined ? {} : { cwd }) }
}

// Reads an OSC 7577 report (`pid=1:time=2:argv=<base64>,...:cwd=<base64>:mac=<sha256>`): the signature
// first, then the time, then the rest
export function checkResumeReport(report: string, check: ResumeCheck): ResumeVerdict {
  const ignored = { kind: 'ignored' } as const
  const at = report.lastIndexOf(':mac=')
  if (report.length > MAX_RESUME_REPORT || at < 0) return ignored
  const signed = report.slice(0, at)
  const mac = report.slice(at + ':mac='.length)
  if (!MAC.test(mac) || check.sha256Hex(`${signed}:${check.token}`) !== mac) return ignored
  const { pairs, wellFormed } = pairsOf(signed)
  const pid = pairs.get('pid') ?? ''
  const time = pairs.get('time') ?? ''
  if (!COUNT.test(pid) || !COUNT.test(time)) return ignored
  const seconds = Number(time)
  const last = check.lastTime(Number(pid))
  if (
    Math.abs(seconds - check.now) > RESUME_REPORT_WINDOW_S ||
    (last !== undefined && seconds < last)
  )
    return ignored
  const record = wellFormed ? recordOf(pairs) : ({ kind: 'clear' } as const)
  return { kind: 'accepted', pid: Number(pid), time: seconds, record }
}

// What a tab learns from a record: the agent conversation it reopens, or that it has none
export type TabResume =
  | { readonly kind: 'conversation'; readonly conversation: SavedConversation }
  | { readonly kind: 'none' }

// Another program's command is not the cockpit's to run, so it leaves the tab's conversation as it was
export function tabResumeOf(record: ResumeRecord): TabResume | undefined {
  if (record.kind === 'clear') return { kind: 'none' }
  const conversation = reportedConversation(record.argv)
  return conversation ? { kind: 'conversation', conversation } : undefined
}
