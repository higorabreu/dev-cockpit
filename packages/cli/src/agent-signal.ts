import {
  agentSignalSchema,
  createClient,
  type ErrorBody,
  type Result,
  type Transport,
} from '@dck/core'
import { hookFacts } from './hook-input.ts'

export interface SignalDeps {
  readonly endpoint: string
  readonly env: Readonly<Record<string, string | undefined>>
  connect(endpoint: string): Promise<Result<Transport, ErrorBody>>
  readonly timeoutMs?: number
  // The hook's event on stdin, absent when the command runs by hand
  readInput?(): Promise<string | undefined>
}

const DEFAULT_TIMEOUT_MS = 1000

// The reasons Claude Code gives when the user ends a conversation; any other end (the terminal closed, the
// cockpit quit) keeps it for the next start
const USER_ENDED = new Set(['clear', 'logout', 'prompt_input_exit'])

// An agent's hooks run this on every event: it never fails, prints nothing and gives up quickly
export async function signalAgent(args: readonly string[], deps: SignalDeps): Promise<void> {
  const ptyId = deps.env.DCK_PTY_ID
  const parsed = agentSignalSchema.safeParse({
    ptyId: ptyId ? Number(ptyId) : undefined,
    state: args[0],
  })
  // Outside a cockpit terminal or with an unknown state there is no tab to tell
  if (!parsed.success || args.length !== 1) return
  const facts = hookFacts(await deps.readInput?.())
  const closed = parsed.data.state === 'ended' && USER_ENDED.has(facts.reason ?? '')
  const known = { ...parsed.data, ...(closed ? { closed } : {}) }
  // An id that is not a UUID, or an agent the cockpit does not know, is dropped, not the state. The agent
  // comes in the environment, not as an argument, so an older `dck` on PATH still takes the state
  const withSession = agentSignalSchema.safeParse({
    ...known,
    session: facts.session,
    ...(deps.env.DCK_AGENT ? { agent: deps.env.DCK_AGENT } : {}),
  })
  const signal = withSession.success ? withSession.data : known
  const connected = await deps.connect(deps.endpoint)
  // Without a daemon the cockpit is closed: the normal case, not an error
  if (!connected.ok) return
  const client = createClient(connected.value)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      client.request('agent.signal', signal),
      new Promise((resolve) => {
        timer = setTimeout(resolve, deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
      }),
    ])
  } finally {
    clearTimeout(timer)
    client.close()
  }
}
