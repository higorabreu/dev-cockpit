import { execFileSync } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { errorBody, fail, ok, PACKAGE_LIMITS, readTar } from '@dck/core'
import { tarOf } from '@dck/core/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { GitAnswer, GitRun, GitRunOptions } from './git-run.ts'
import { cloneArgs, createGitSnapshot } from './git-snapshot.ts'

const COMMIT = 'a'.repeat(40)
const URL = 'https://gitlab.example.com/acme/dck-nord.git'

interface Call {
  readonly cwd: string
  readonly args: readonly string[]
  readonly options: GitRunOptions
}

let root = ''

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dck-snapshot-'))
})

afterEach(() => rm(root, { recursive: true, force: true }))

const archive = tarOf([{ path: 'dck-extension.json', content: '{"id":"acme.nord"}' }])

// Answers like git would and writes the archive where `-o` asks
function fakeGit(answers: Partial<Record<string, GitAnswer>> = {}, bytes = archive) {
  const calls: Call[] = []
  const run: GitRun = async (cwd, args, options) => {
    calls.push({ cwd, args, options })
    const step = ['clone', 'rev-parse', 'archive'].find((name) => args.includes(name)) ?? ''
    const answer = answers[step]
    if (answer !== undefined) return answer
    if (step === 'rev-parse') return { ok: true, stdout: `${COMMIT}\n`, code: 0 }
    if (step === 'archive') await writeFile(args[args.indexOf('-o') + 1] ?? '', bytes)
    return { ok: true, stdout: '', code: 0 }
  }
  return { run, calls }
}

const exit = (code: number, stderr: string): GitAnswer => ({
  ok: false,
  failure: { kind: 'exit', code, stderr },
})

describe('cloneArgs', () => {
  it('should allow only https and ssh and turn off hooks, templates and fsmonitor when cloning', () => {
    // Act
    const args = cloneArgs('/tmp/x/hooks', URL, 'v1.2.0')

    // Assert
    expect(args).toEqual([
      '-c',
      'core.hooksPath=/tmp/x/hooks',
      '-c',
      'core.fsmonitor=false',
      '-c',
      'protocol.allow=never',
      '-c',
      'protocol.https.allow=always',
      '-c',
      'protocol.ssh.allow=always',
      'clone',
      '--template=',
      '--depth',
      '1',
      '--single-branch',
      '--no-checkout',
      '--no-tags',
      '--branch',
      'v1.2.0',
      '--',
      URL,
      'repo',
    ])
  })

  it('should clone the default branch when no ref is given', () => {
    // Act
    const args = cloneArgs('/tmp/x/hooks', URL, undefined)

    // Assert
    expect(args).not.toContain('--branch')
    expect(args.slice(-3)).toEqual(['--', URL, 'repo'])
  })
})

describe('createGitSnapshot', () => {
  it('should return the tree archive and the commit and remove the clone when it succeeds', async () => {
    // Arrange
    const git = fakeGit()
    const snapshot = createGitSnapshot({ run: git.run, tempRoot: root })

    // Act
    const result = await snapshot.snapshot(URL, 'main')

    // Assert
    expect(result).toEqual(ok({ archive: new Uint8Array(archive), commit: COMMIT }))
    const [clone, head, tree] = git.calls
    const folder = clone?.cwd ?? ''
    expect(folder.startsWith(join(root, 'dck-git-'))).toBe(true)
    expect(clone?.args).toEqual(cloneArgs(join(folder, 'hooks'), URL, 'main'))
    expect(head?.cwd).toBe(join(folder, 'repo'))
    expect(head?.args.slice(-3)).toEqual(['rev-parse', '--verify', 'HEAD'])
    expect(tree?.args.slice(-5)).toEqual([
      'archive',
      '--format=tar',
      '-o',
      join(folder, 'snapshot.tar'),
      'HEAD^{tree}',
    ])
    expect(tree?.args).toContain('protocol.allow=never')
    expect(await readdir(root)).toEqual([])
  })

  it('should fail with DCK-EXT-005 and the last line of git and remove the clone when the clone fails', async () => {
    // Arrange
    const git = fakeGit({
      clone: exit(128, "Cloning into 'repo'...\nfatal: repository not found\n"),
    })
    const snapshot = createGitSnapshot({ run: git.run, tempRoot: root })

    // Act
    const result = await snapshot.snapshot(URL, undefined)

    // Assert
    expect(result).toEqual(
      fail(errorBody('DCK-EXT-005', 'clone: exit 128: fatal: repository not found')),
    )
    expect(git.calls).toHaveLength(1)
    expect(await readdir(root)).toEqual([])
  })

  it('should fail with DCK-GIT-005 when git is not installed', async () => {
    // Arrange
    const git = fakeGit({ clone: { ok: false, failure: { kind: 'missing' } } })

    // Act
    const result = await createGitSnapshot({ run: git.run, tempRoot: root }).snapshot(
      URL,
      undefined,
    )

    // Assert
    expect(result).toEqual(fail(errorBody('DCK-GIT-005', 'clone')))
  })

  it('should fail with DCK-EXT-005 when the clone runs out of time', async () => {
    // Arrange
    const git = fakeGit({ clone: { ok: false, failure: { kind: 'timeout' } } })

    // Act
    const result = await createGitSnapshot({ run: git.run, tempRoot: root }).snapshot(
      URL,
      undefined,
    )

    // Assert
    expect(result).toEqual(fail(errorBody('DCK-EXT-005', 'clone: timed out')))
    expect(await readdir(root)).toEqual([])
  })

  it('should fail with DCK-EXT-005 when the head is not a commit id', async () => {
    // Arrange
    const git = fakeGit({ 'rev-parse': { ok: true, stdout: 'main\n', code: 0 } })

    // Act
    const result = await createGitSnapshot({ run: git.run, tempRoot: root }).snapshot(
      URL,
      undefined,
    )

    // Assert
    expect(result).toEqual(fail(errorBody('DCK-EXT-005', 'rev-parse: not a commit')))
  })

  it('should fail with DCK-EXT-006 and remove the clone when the archive is over the limit', async () => {
    // Arrange
    const git = fakeGit({}, new Uint8Array(PACKAGE_LIMITS.archive + 1))

    // Act
    const result = await createGitSnapshot({ run: git.run, tempRoot: root }).snapshot(
      URL,
      undefined,
    )

    // Assert
    expect(result).toEqual(
      fail(errorBody('DCK-EXT-006', `archive of ${PACKAGE_LIMITS.archive + 1} bytes`)),
    )
    expect(await readdir(root)).toEqual([])
  })

  it('should fail with DCK-EXT-008 when the temporary folder cannot be made', async () => {
    // Arrange
    const git = fakeGit()

    // Act
    const result = await createGitSnapshot({
      run: git.run,
      tempRoot: join(root, 'missing'),
    }).snapshot(URL, undefined)

    // Assert
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error.data?.code).toBe('DCK-EXT-008')
    expect(git.calls).toEqual([])
  })
})

const gitAvailable = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    // No git on this machine: the real refusals below are skipped
    return false
  }
})()

// A committed repository outside the clone root, so a refused clone has something real to refuse
async function sourceRepo(): Promise<string> {
  const repo = await mkdtemp(join(tmpdir(), 'dck-source-'))
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      cwd: repo,
      stdio: 'ignore',
    })
  git('init', '-q', '-b', 'main')
  await writeFile(join(repo, 'dck-extension.json'), '{"id":"acme.nord"}')
  git('add', '.')
  git('commit', '-q', '-m', 'first')
  return repo
}

describe.runIf(gitAvailable)('createGitSnapshot with the real git', () => {
  let source = ''

  beforeEach(async () => {
    source = await sourceRepo()
  })

  afterEach(() => rm(source, { recursive: true, force: true }))

  it.each([
    ['a local path', (repo: string) => repo],
    ['file://', (repo: string) => `file://${repo}`],
    ['git://', () => 'git://gitlab.example.com/acme/dck-nord.git'],
    ['plain http', () => 'http://gitlab.example.com/acme/dck-nord.git'],
    ['ext::', (repo: string) => `ext::sh -c touch% ${join(repo, 'ran')}`],
  ])('should refuse the transport and run nothing when the address is %s', async (_name, url) => {
    // Arrange
    const snapshot = createGitSnapshot({ tempRoot: root })

    // Act
    const result = await snapshot.snapshot(url(source), undefined)

    // Assert
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error.data?.code).toBe('DCK-EXT-005')
    expect(!result.ok && result.error.message).toMatch(/transport '\w+' not allowed/)
    expect(await readdir(source)).not.toContain('ran')
    expect(await readdir(root)).toEqual([])
  })

  it('should write an archive the tar reader accepts when git archives the tree', async () => {
    // Arrange: the same archive arguments on a local repository, since a clone needs the network
    const file = join(root, 'snapshot.tar')
    execFileSync('git', ['archive', '--format=tar', '-o', file, 'HEAD^{tree}'], { cwd: source })

    // Act
    const entries = readTar(new Uint8Array(await readFile(file)))

    // Assert
    expect(entries.ok).toBe(true)
    expect(entries.ok && entries.value.map((entry) => entry.path)).toEqual(['dck-extension.json'])
  })
})
