import {
  agentSignalSchema,
  createClient,
  type ErrorBody,
  type Result,
  type Transport,
} from '@dck/core'
import { hookFacts, subagentSignal } from './hook-input.ts'

export interface SignalDeps {
  readonly endpoint: string
  readonly env: Readonly<Record<string, string | undefined>>
  connect(endpoint: string): Promise<Result<Transport, ErrorBody>>
  readonly timeoutMs?: number
  // The hook's event on stdin, absent when the command runs by hand
  readInput?(): Promise<string | undefined>
  // A small file beside a subagent's transcript; undefined when it cannot be read
  readFile?(path: string): Promise<string | undefined>
}

const DEFAULT_TIMEOUT_MS = 1000

// The reasons Claude Code gives when the user ends a conversation; any other end (the terminal closed, the
// cockpit quit) keeps it for the next start
const USER_ENDED = new Set(['clear', 'logout', 'prompt_input_exit'])

// Sends one message to the daemon and gives up quickly; without a daemon the cockpit is closed, the
// normal case and not an error
async function deliver(method: string, params: unknown, deps: SignalDeps): Promise<void> {
  const connected = await deps.connect(deps.endpoint)
  if (!connected.ok) return
  const client = createClient(connected.value)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      client.request(method, params),
      new Promise((resolve) => {
        timer = setTimeout(resolve, deps.timeoutMs ?? DEFAULT_TIMEOUT_MS)
      }),
    ])
  } finally {
    clearTimeout(timer)
    client.close()
  }
}

// `dck agent signal subagent`: the hook's event says whether a subagent started or stopped
async function signalSubagent(args: readonly string[], deps: SignalDeps): Promise<void> {
  const ptyId = Number(deps.env.DCK_PTY_ID)
  if (args.length !== 1 || !deps.env.DCK_PTY_ID || !Number.isInteger(ptyId) || ptyId < 0) return
  const readFile = deps.readFile ?? (async () => undefined)
  const signal = await subagentSignal(ptyId, await deps.readInput?.(), readFile)
  if (signal) await deliver('agent.subagent', signal, deps)
}

// An agent's hooks run this on every event: it never fails, prints nothing and gives up quickly
export async function signalAgent(args: readonly string[], deps: SignalDeps): Promise<void> {
  if (args[0] === 'subagent') return signalSubagent(args, deps)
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
  await deliver('agent.signal', signal, deps)
}
