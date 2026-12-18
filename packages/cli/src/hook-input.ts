import { agentHookEventSchema } from '@dck/core'

export interface HookStream {
  readonly isTTY?: boolean
  on(event: 'data', listener: (chunk: Buffer | string) => void): unknown
  on(event: 'end' | 'error', listener: () => void): unknown
  destroy(): unknown
}

// What the cockpit takes from an agent hook's event; everything else in it is left unread
export interface HookFacts {
  readonly session?: string
  readonly reason?: string
}

// A tool's output can make an event large; past this the event is skipped, not read whole
const MAX_INPUT = 256 * 1024
const WAIT_MS = 300

// Claude Code hands each hook its event as JSON on stdin; a terminal or a pipe left open gives nothing
export function readHookInput(stream: HookStream, waitMs = WAIT_MS): Promise<string | undefined> {
  if (stream.isTTY) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    let text = ''
    const finish = (value: string | undefined) => {
      clearTimeout(timer)
      stream.destroy()
      resolve(value)
    }
    const timer = setTimeout(() => finish(undefined), waitMs)
    stream.on('data', (chunk) => {
      text += String(chunk)
      if (text.length > MAX_INPUT) finish(undefined)
    })
    stream.on('end', () => finish(text))
    stream.on('error', () => finish(undefined))
  })
}

export function hookFacts(input: string | undefined): HookFacts {
  if (!input) return {}
  let json: unknown
  try {
    json = JSON.parse(input)
  } catch {
    // Not an agent's event: the state alone still goes through
    return {}
  }
  const parsed = agentHookEventSchema.safeParse(json)
  if (!parsed.success) return {}
  return {
    ...(parsed.data.session_id ? { session: parsed.data.session_id } : {}),
    ...(parsed.data.reason ? { reason: parsed.data.reason } : {}),
  }
}
