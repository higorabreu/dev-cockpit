import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectTo } from '@dck/adapter-node-net'
import { createClient, createHub, ok, silentLogger } from '@dck/core'
import { connectLoopback, createFakeViews } from '@dck/core/testing'
import { startDaemon } from '@dck/daemon'
import { afterEach, describe, expect, it } from 'vitest'
import { EXIT, runCli } from './cli.ts'

const SESSION = '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function bootDaemon() {
  const endpoint = join(mkdtempSync(join(tmpdir(), 'dck-signal-')), 'daemon.sock')
  const started = await startDaemon({
    endpoint,
    logger: silentLogger,
    views: new Map([['gitlab', createFakeViews()]]),
    checks: new Map(),
  })
  if (!started.ok) throw new Error(started.error.message)
  cleanups.push(() => started.value.stop())
  return endpoint
}

async function subscriber(endpoint: string, topic = 'agent') {
  const connected = await connectTo(endpoint, silentLogger)
  if (!connected.ok) throw new Error(connected.error.message)
  const client = createClient(connected.value)
  cleanups.push(async () => client.close())
  const received: unknown[] = []
  await client.subscribe(topic, (data) => received.push(data))
  return received
}

async function signal(
  args: string[],
  endpoint: string,
  env: Record<string, string>,
  input?: object | string,
  files: Record<string, string> = {},
) {
  const out: string[] = []
  const err: string[] = []
  const code = await runCli(['agent', 'signal', ...args], {
    endpoint,
    env,
    ...(input === undefined
      ? {}
      : {
          readInput: async () => (typeof input === 'string' ? input : JSON.stringify(input)),
        }),
    readFile: async (path) => files[path],
    connect: (target) => connectTo(target, silentLogger),
    out: (text) => out.push(text),
    err: (text) => err.push(text),
  })
  await new Promise((resolve) => setTimeout(resolve, 30))
  return { code, printed: [...out, ...err] }
}

describe('dck agent signal', () => {
  it('should relay the state with the terminal id when it runs in a cockpit terminal', async () => {
    const endpoint = await bootDaemon()
    const received = await subscriber(endpoint)

    const result = await signal(['needs-you'], endpoint, { DCK_PTY_ID: '4' })

    expect(result).toEqual({ code: EXIT.ok, printed: [] })
    expect(received).toEqual([{ ptyId: 4, state: 'needs-you' }])
  })

  it('should send the conversation id when the hook event carries one', async () => {
    const endpoint = await bootDaemon()
    const received = await subscriber(endpoint)

    await signal(
      ['your-turn'],
      endpoint,
      { DCK_PTY_ID: '2' },
      { session_id: SESSION, cwd: '/home/ana' },
    )

    expect(received).toEqual([{ ptyId: 2, state: 'your-turn', session: SESSION }])
  })

  it('should name the agent with the conversation id when the hook names it', async () => {
    const endpoint = await bootDaemon()
    const received = await subscriber(endpoint)

    await signal(
      ['working'],
      endpoint,
      { DCK_PTY_ID: '2', DCK_AGENT: 'claude-code' },
      {
        session_id: SESSION,
      },
    )
    await signal(
      ['working'],
      endpoint,
      { DCK_PTY_ID: '2', DCK_AGENT: 'other' },
      {
        session_id: SESSION,
      },
    )

    expect(received).toEqual([
      { ptyId: 2, state: 'working', session: SESSION, agent: 'claude-code' },
      { ptyId: 2, state: 'working' },
    ])
  })

  it('should mark the conversation closed when the user ended it', async () => {
    const endpoint = await bootDaemon()
    const received = await subscriber(endpoint)

    for (const reason of ['prompt_input_exit', 'clear', 'logout'])
      await signal(['ended'], endpoint, { DCK_PTY_ID: '2' }, { session_id: SESSION, reason })

    expect(received).toEqual(
      Array.from({ length: 3 }, () => ({
        ptyId: 2,
        state: 'ended',
        session: SESSION,
        closed: true,
      })),
    )
  })

  it('should keep the conversation when it ended for any other reason', async () => {
    const endpoint = await bootDaemon()
    const received = await subscriber(endpoint)

    await signal(['ended'], endpoint, { DCK_PTY_ID: '2' }, { session_id: SESSION, reason: 'other' })

    expect(received).toEqual([{ ptyId: 2, state: 'ended', session: SESSION }])
  })

  it('should send the state alone when the event is not JSON or its id is not a UUID', async () => {
    const endpoint = await bootDaemon()
    const received = await subscriber(endpoint)

    await signal(['working'], endpoint, { DCK_PTY_ID: '2' }, 'not json')
    await signal(['working'], endpoint, { DCK_PTY_ID: '2' }, { session_id: 'x; rm -rf /home/ana' })

    expect(received).toEqual([
      { ptyId: 2, state: 'working' },
      { ptyId: 2, state: 'working' },
    ])
  })

  it('should exit successfully and print nothing when it runs outside a cockpit terminal', async () => {
    const endpoint = await bootDaemon()
    const received = await subscriber(endpoint)

    const result = await signal(['working'], endpoint, {})

    expect(result).toEqual({ code: EXIT.ok, printed: [] })
    expect(received).toEqual([])
  })

  it('should exit successfully and print nothing when the cockpit is closed', async () => {
    const endpoint = join(mkdtempSync(join(tmpdir(), 'dck-signal-')), 'daemon.sock')

    const result = await signal(['your-turn'], endpoint, { DCK_PTY_ID: '1' })

    expect(result).toEqual({ code: EXIT.ok, printed: [] })
  })

  it('should exit successfully and send nothing when the state is unknown', async () => {
    const endpoint = await bootDaemon()
    const received = await subscriber(endpoint)

    const results = [
      await signal(['done'], endpoint, { DCK_PTY_ID: '1' }),
      await signal([], endpoint, { DCK_PTY_ID: '1' }),
      await signal(['working', 'extra'], endpoint, { DCK_PTY_ID: '1' }),
      await signal(['working'], endpoint, { DCK_PTY_ID: 'abc' }),
    ]

    expect(results.every((result) => result.code === EXIT.ok && result.printed.length === 0)).toBe(
      true,
    )
    expect(received).toEqual([])
  })

  it('should give up and exit successfully when the daemon never answers', async () => {
    const silent = createHub({ 'agent.signal': () => new Promise(() => {}) }, silentLogger)
    const started = Date.now()

    const code = await runCli(['agent', 'signal', 'working'], {
      endpoint: 'unused',
      env: { DCK_PTY_ID: '1' },
      connect: async () => ok(connectLoopback(silent)),
      out: () => {},
      err: () => {},
    })

    expect(code).toBe(EXIT.ok)
    expect(Date.now() - started).toBeLessThan(1500)
  })

  it('should print the usage when the agent subcommand is unknown', async () => {
    const err: string[] = []

    const code = await runCli(['agent'], {
      endpoint: 'unused',
      connect: async () => {
        throw new Error('unexpected connection')
      },
      out: () => {},
      err: (text) => err.push(text),
    })

    expect(code).toBe(EXIT.usage)
    expect(err.join('')).toContain('dck agent signal')
  })

  describe('subagent', () => {
    // The shapes Claude Code 2.1.352 sends, seen in a real run with a recording CLI
    const project = '/home/ana/.claude/projects/-home-ana-backend'
    const common = {
      session_id: SESSION,
      transcript_path: `${project}/${SESSION}.jsonl`,
      cwd: '/home/ana/backend',
      agent_id: 'a8965ee0a718ae967',
      agent_type: 'Explore',
    }
    const base = `${project}/${SESSION}/subagents/agent-a8965ee0a718ae967`

    it('should relay the subagent with its task and transcript when it starts', async () => {
      const endpoint = await bootDaemon()
      const received = await subscriber(endpoint, 'subagent')
      const meta = JSON.stringify({ agentType: 'Explore', description: 'List notes file' })

      await signal(
        ['subagent'],
        endpoint,
        { DCK_PTY_ID: '2' },
        { ...common, hook_event_name: 'SubagentStart' },
        { [`${base}.meta.json`]: meta },
      )

      expect(received).toEqual([
        {
          ptyId: 2,
          id: 'a8965ee0a718ae967',
          running: true,
          type: 'Explore',
          task: 'List notes file',
          transcript: `${base}.jsonl`,
        },
      ])
    })

    it('should relay that the subagent stopped when it stops', async () => {
      const endpoint = await bootDaemon()
      const received = await subscriber(endpoint, 'subagent')

      await signal(
        ['subagent'],
        endpoint,
        { DCK_PTY_ID: '2' },
        {
          ...common,
          hook_event_name: 'SubagentStop',
          agent_transcript_path: `${base}.jsonl`,
          last_assistant_message: 'Done',
        },
      )

      expect(received).toEqual([
        { ptyId: 2, id: 'a8965ee0a718ae967', running: false, type: 'Explore' },
      ])
    })

    it("should send nothing when the event is the agent's own helper or not a subagent's", async () => {
      const endpoint = await bootDaemon()
      const received = await subscriber(endpoint, 'subagent')
      const agents = await subscriber(endpoint)

      await signal(
        ['subagent'],
        endpoint,
        { DCK_PTY_ID: '2' },
        {
          ...common,
          agent_type: '',
          hook_event_name: 'SubagentStop',
        },
      )
      await signal(
        ['subagent'],
        endpoint,
        { DCK_PTY_ID: '2' },
        { ...common, hook_event_name: 'Stop' },
      )
      await signal(['subagent'], endpoint, { DCK_PTY_ID: '2' }, 'not json')
      await signal(['subagent'], endpoint, {}, { ...common, hook_event_name: 'SubagentStart' })

      expect(received).toEqual([])
      expect(agents).toEqual([])
    })

    it('should leave the transcript out when the session id is not a UUID', async () => {
      const endpoint = await bootDaemon()
      const received = await subscriber(endpoint, 'subagent')

      await signal(
        ['subagent'],
        endpoint,
        { DCK_PTY_ID: '2' },
        {
          ...common,
          session_id: '../../etc',
          hook_event_name: 'SubagentStart',
        },
      )

      expect(received).toEqual([
        { ptyId: 2, id: 'a8965ee0a718ae967', running: true, type: 'Explore' },
      ])
    })
  })
})
