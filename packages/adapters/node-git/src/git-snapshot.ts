import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type ErrorBody,
  errorBody,
  fail,
  type GitSnapshot,
  type GitSnapshotResult,
  type Logger,
  ok,
  PACKAGE_LIMITS,
  type Result,
  silentLogger,
} from '@dck/core'
import { type GitFailure, type GitRun, runGit } from './git-run.ts'

export interface GitSnapshotOptions {
  readonly run?: GitRun
  // Where the temporary clone goes, never inside the extensions folder
  readonly tempRoot?: string
  readonly logger?: Logger
}

const CLONE = { timeoutMs: 120_000, maxBytes: 1_000_000 }
const QUICK = { timeoutMs: 15_000, maxBytes: 1_000_000 }
const COMMIT = /^[0-9a-f]{40}([0-9a-f]{24})?$/

// Only https and ssh reach the network; local paths, file://, git://, ext:: and plain http are refused by
// git itself too. No hook, no template and no fsmonitor can run code from the repository or the folder.
const guarded = (hooks: string) => [
  '-c',
  `core.hooksPath=${hooks}`,
  '-c',
  'core.fsmonitor=false',
  '-c',
  'protocol.allow=never',
  '-c',
  'protocol.https.allow=always',
  '-c',
  'protocol.ssh.allow=always',
]

export function cloneArgs(hooks: string, url: string, ref: string | undefined): string[] {
  return [
    ...guarded(hooks),
    'clone',
    '--template=',
    '--depth',
    '1',
    '--single-branch',
    '--no-checkout',
    '--no-tags',
    ...(ref === undefined ? [] : ['--branch', ref]),
    '--',
    url,
    'repo',
  ]
}

// The last line of git's message says what went wrong; it never holds a password, which the source refuses
const lastLine = (stderr: string) =>
  stderr
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .at(-1)
    ?.slice(0, 300) ?? ''

function failed(failure: GitFailure, step: string): ErrorBody {
  if (failure.kind === 'missing') return errorBody('DCK-GIT-005', step)
  if (failure.kind === 'timeout') return errorBody('DCK-EXT-005', `${step}: timed out`)
  if (failure.kind === 'too-large') return errorBody('DCK-EXT-005', `${step}: output too large`)
  const message = lastLine(failure.stderr)
  return errorBody('DCK-EXT-005', `${step}: exit ${failure.code}${message ? `: ${message}` : ''}`)
}

// A shallow clone with nothing checked out, archived from the commit's tree: a tree has no pax global
// header, which the tar reader refuses, and nothing from the repository ever lands outside the archive
export function createGitSnapshot(options: GitSnapshotOptions = {}): GitSnapshot {
  const run = options.run ?? runGit
  const tempRoot = options.tempRoot ?? tmpdir()
  const logger = options.logger ?? silentLogger

  const take = async (
    folder: string,
    url: string,
    ref: string | undefined,
  ): Promise<Result<GitSnapshotResult, ErrorBody>> => {
    const hooks = join(folder, 'hooks')
    await mkdir(hooks)
    const cloned = await run(folder, cloneArgs(hooks, url, ref), CLONE)
    if (!cloned.ok) return fail(failed(cloned.failure, 'clone'))
    const repo = join(folder, 'repo')
    const head = await run(repo, [...guarded(hooks), 'rev-parse', '--verify', 'HEAD'], QUICK)
    if (!head.ok) return fail(failed(head.failure, 'rev-parse'))
    const commit = head.stdout.trim()
    if (!COMMIT.test(commit)) return fail(errorBody('DCK-EXT-005', 'rev-parse: not a commit'))
    const file = join(folder, 'snapshot.tar')
    const archived = await run(
      repo,
      [...guarded(hooks), 'archive', '--format=tar', '-o', file, 'HEAD^{tree}'],
      CLONE,
    )
    if (!archived.ok) return fail(failed(archived.failure, 'archive'))
    const size = (await stat(file)).size
    if (size > PACKAGE_LIMITS.archive)
      return fail(errorBody('DCK-EXT-006', `archive of ${size} bytes`))
    return ok({ archive: new Uint8Array(await readFile(file)), commit })
  }

  return {
    async snapshot(url, ref) {
      let folder: string
      try {
        folder = await mkdtemp(join(tempRoot, 'dck-git-'))
      } catch (error) {
        return fail(errorBody('DCK-EXT-008', `temporary folder: ${String(error)}`))
      }
      try {
        return await take(folder, url, ref)
      } catch (error) {
        return fail(errorBody('DCK-EXT-008', `temporary folder: ${String(error)}`))
      } finally {
        await rm(folder, { recursive: true, force: true }).catch((error: unknown) =>
          logger.warn('temporary clone not removed', { folder, error: String(error) }),
        )
      }
    },
  }
}
