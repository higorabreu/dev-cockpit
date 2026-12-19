import { execFile } from 'node:child_process'
import { basename, dirname } from 'node:path'
import {
  type ComposeAction,
  type ComposeControl,
  type ComposeInspector,
  createComposeLocks,
  errorBody,
  fail,
  isProjectAction,
  isServiceOf,
  ok,
} from '@dck/core'
import { findComposeFile } from './compose-inspector.ts'

// Up may pull images first; the others only stop and start what exists
const UP_TIMEOUT_MS = 10 * 60_000
const TIMEOUT_MS = 2 * 60_000
const STDERR_TAIL = 1000

export type ComposeRunOutcome =
  | { readonly kind: 'done' }
  | { readonly kind: 'failed'; readonly exit: string; readonly stderr: string }
  | { readonly kind: 'timeout'; readonly stderr: string }

export interface ComposeControlOptions {
  // Read again, past its cache, to check a service and to answer the new state
  readonly inspector: ComposeInspector
  // Folder where the search for the compose file stops, normally the user's home
  readonly stopAt?: string
  // Runs `docker` with the arguments in the compose file's folder
  readonly run?: (
    file: string,
    args: readonly string[],
    timeoutMs: number,
  ) => Promise<ComposeRunOutcome>
}

// Never `down -v` or `--rmi`: volumes and images hold the user's data and downloads
export function composeArguments(file: string, action: ComposeAction): readonly string[] {
  const base = ['compose', '-f', file]
  if (!isProjectAction(action)) return [...base, action.kind, action.service]
  return action.kind === 'up' ? [...base, 'up', '-d'] : [...base, 'down']
}

export const composeTimeout = (action: ComposeAction): number =>
  action.kind === 'up' ? UP_TIMEOUT_MS : TIMEOUT_MS

const runDocker = (file: string, args: readonly string[], timeoutMs: number) =>
  new Promise<ComposeRunOutcome>((resolve) => {
    execFile(
      'docker',
      [...args],
      { cwd: dirname(file), timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 },
      (error, _stdout, stderr) => {
        if (!error) return resolve({ kind: 'done' })
        // Only the timeout kills the process here
        if (error.killed) return resolve({ kind: 'timeout', stderr })
        resolve({ kind: 'failed', exit: String(error.code ?? error.signal), stderr })
      },
    )
  })

const tail = (text: string) => text.trim().slice(-STDERR_TAIL)

export function createComposeControl(options: ComposeControlOptions): ComposeControl {
  const run = options.run ?? runDocker
  const locks = createComposeLocks()

  return {
    async act(cwd, { project, action }) {
      const file = await findComposeFile(cwd, options.stopAt)
      if (!file || basename(dirname(file)) !== project) {
        return fail(errorBody('DCK-DKR-003', project))
      }
      if (!isProjectAction(action)) {
        const status = await options.inspector.status(cwd, true)
        if (status.kind !== 'ok' || !isServiceOf(action.service, status.containers)) {
          return fail(errorBody('DCK-DKR-004', action.service))
        }
      }
      if (!locks.take(file, action)) return fail(errorBody('DCK-DKR-005', action.kind))
      let outcome: ComposeRunOutcome
      try {
        outcome = await run(file, composeArguments(file, action), composeTimeout(action))
      } finally {
        locks.release(file, action)
      }
      // Read again either way: a failed Up may have started part of the project
      const status = await options.inspector.status(cwd, true)
      if (outcome.kind === 'timeout') {
        return fail(errorBody('DCK-DKR-002', `${action.kind}: ${tail(outcome.stderr)}`))
      }
      if (outcome.kind === 'failed') {
        const detail = `${action.kind} exit ${outcome.exit}: ${tail(outcome.stderr)}`
        return fail(errorBody('DCK-DKR-001', detail))
      }
      return ok(status)
    },
  }
}
