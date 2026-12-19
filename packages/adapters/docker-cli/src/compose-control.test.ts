import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type ComposeAction,
  type ComposeContainer,
  type ComposeStatus,
  errorCodeOf,
} from '@dck/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type ComposeRunOutcome,
  composeArguments,
  composeTimeout,
  createComposeControl,
} from './compose-control.ts'

let root = ''
let file = ''
let project = ''

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dck-control-'))
  project = 'acme'
  await mkdir(join(root, project), { recursive: true })
  file = join(root, project, 'compose.yaml')
  await writeFile(file, '')
})

afterEach(() => rm(root, { recursive: true, force: true }))

const api: ComposeContainer = {
  service: 'api',
  name: 'acme-api-1',
  state: 'running',
  health: undefined,
  ports: [],
  status: 'Up 1 hour',
}

// A fake docker: records each call, answers the outcome given and counts the fresh reads
function setup(outcome: ComposeRunOutcome = { kind: 'done' }, release?: Promise<void>) {
  const calls: { args: readonly string[]; timeoutMs: number }[] = []
  const reads: boolean[] = []
  let status: ComposeStatus = { kind: 'ok', project: 'acme', containers: [api] }
  const control = createComposeControl({
    stopAt: root,
    inspector: {
      status: async (_cwd, fresh) => {
        reads.push(fresh === true)
        return status
      },
    },
    run: async (_file, args, timeoutMs) => {
      calls.push({ args, timeoutMs })
      await release
      return outcome
    },
  })
  const setStatus = (next: ComposeStatus) => {
    status = next
  }
  return { control, calls, reads, setStatus }
}

const act = (control: ReturnType<typeof setup>['control'], action: ComposeAction) =>
  control.act(join(root, project), { project, action })

describe('composeArguments', () => {
  it.each([
    [{ kind: 'restart', service: 'api' }, ['restart', 'api']],
    [{ kind: 'stop', service: 'api' }, ['stop', 'api']],
    [{ kind: 'start', service: 'api' }, ['start', 'api']],
    [{ kind: 'up' }, ['up', '-d']],
    [{ kind: 'down' }, ['down']],
  ] as const)('should name the compose file and the action when it is %o', (action, tail) => {
    expect(composeArguments('/home/ana/acme/compose.yaml', action)).toEqual([
      'compose',
      '-f',
      '/home/ana/acme/compose.yaml',
      ...tail,
    ])
  })

  it('should never remove volumes or images when the action is down', () => {
    const args = composeArguments('/home/ana/acme/compose.yaml', { kind: 'down' })

    expect(args.filter((arg) => /^(-v|--volumes|--rmi)/.test(arg))).toEqual([])
  })

  it('should give up ten minutes and the other actions two when choosing the timeout', () => {
    expect(composeTimeout({ kind: 'up' })).toBe(600_000)
    expect(composeTimeout({ kind: 'down' })).toBe(120_000)
    expect(composeTimeout({ kind: 'restart', service: 'api' })).toBe(120_000)
  })
})

describe('createComposeControl', () => {
  it('should run the action and answer the state read again past the cache when docker succeeds', async () => {
    const { control, calls, reads } = setup()

    const result = await act(control, { kind: 'restart', service: 'api' })

    expect(result).toEqual({ ok: true, value: { kind: 'ok', project: 'acme', containers: [api] } })
    expect(calls).toEqual([{ args: ['compose', '-f', file, 'restart', 'api'], timeoutMs: 120_000 }])
    expect(reads).toEqual([true, true])
  })

  it('should refuse a service when the project does not list it', async () => {
    const { control, calls } = setup()

    const result = await act(control, { kind: 'stop', service: 'web' })

    expect(!result.ok && errorCodeOf(result.error)).toBe('DCK-DKR-004')
    expect(calls).toEqual([])
  })

  it('should refuse a service when its name reads as a flag', async () => {
    const { control, calls, setStatus } = setup()
    setStatus({ kind: 'ok', project: 'acme', containers: [{ ...api, service: '-v' }] })

    const result = await act(control, { kind: 'stop', service: '-v' })

    expect(!result.ok && errorCodeOf(result.error)).toBe('DCK-DKR-004')
    expect(calls).toEqual([])
  })

  it('should refuse the action when the folder holds another project than the one shown', async () => {
    const { control, calls } = setup()

    const result = await control.act(join(root, project), {
      project: 'shop',
      action: { kind: 'down' },
    })

    expect(!result.ok && errorCodeOf(result.error)).toBe('DCK-DKR-003')
    expect(calls).toEqual([])
  })

  it('should map a non-zero exit to the failure code with the stderr in the detail', async () => {
    const { control } = setup({ kind: 'failed', exit: '1', stderr: 'no such service: api\n' })

    const result = await act(control, { kind: 'start', service: 'api' })

    expect(!result.ok && errorCodeOf(result.error)).toBe('DCK-DKR-001')
    expect(!result.ok && result.error.message).toContain('start exit 1: no such service: api')
  })

  it('should map a timeout to its own code when docker does not finish', async () => {
    const { control } = setup({ kind: 'timeout', stderr: '' })

    const result = await act(control, { kind: 'up' })

    expect(!result.ok && errorCodeOf(result.error)).toBe('DCK-DKR-002')
  })

  it('should refuse a second Down when the first one still runs on the project', async () => {
    let finish: () => void = () => undefined
    const release = new Promise<void>((resolve) => {
      finish = resolve
    })
    const { control, calls } = setup({ kind: 'done' }, release)

    const first = act(control, { kind: 'down' })
    // Both look up the compose file first, and the file system may answer the second before the first
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    const second = await act(control, { kind: 'down' })
    finish()

    expect(!second.ok && errorCodeOf(second.error)).toBe('DCK-DKR-005')
    expect((await first).ok).toBe(true)
    expect(calls).toHaveLength(1)
  })

  it('should allow the next action when the previous one failed', async () => {
    const { control, calls } = setup({ kind: 'failed', exit: '1', stderr: '' })

    await act(control, { kind: 'up' })
    await act(control, { kind: 'up' })

    expect(calls).toHaveLength(2)
  })
})
