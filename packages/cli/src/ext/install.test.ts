import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createJsoncSettingsText } from '@dck/adapter-jsonc'
import { createNodeStateFiles } from '@dck/adapter-node-fs'
import type { GitAnswer, GitRun } from '@dck/adapter-node-git'
import { createTranslator, type Locale, silentLogger } from '@dck/core'
import { MemorySecretStore, type TarEntry, tarOf } from '@dck/core/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EXIT } from '../exit-codes.ts'
import { runExtCommand } from './commands.ts'
import { createExtDeps } from './deps.ts'

let root = ''

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dck-install-'))
})

afterEach(() => rm(root, { recursive: true, force: true }))

const manifest = (overrides: Record<string, unknown> = {}) => ({
  id: 'acme.nord',
  name: 'Nord',
  version: '1.2.0',
  description: 'Nord colors',
  apiVersion: 1,
  engines: { dck: '>=0.2.0' },
  ...overrides,
})

async function fixture(name: string, content: unknown, extra: Record<string, string> = {}) {
  const folder = join(root, 'src', name)
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'dck-extension.json'), JSON.stringify(content))
  for (const [path, text] of Object.entries(extra)) {
    await mkdir(join(folder, path, '..'), { recursive: true })
    await writeFile(join(folder, path), text)
  }
  return folder
}

interface Options {
  readonly fetch?: typeof fetch
  readonly runGit?: GitRun
  readonly interactive?: boolean
  readonly answer?: string
  readonly locale?: Locale
  readonly settings?: unknown
}

async function run(args: string[], options: Options = {}) {
  if (options.settings !== undefined) {
    await writeFile(join(root, 'config', 'settings.json'), JSON.stringify(options.settings))
  }
  const out: string[] = []
  const err: string[] = []
  const questions: string[] = []
  const deps = createExtDeps({
    configDir: join(root, 'config'),
    repositoryRoot: join(root, 'project'),
    appVersion: '0.3.0',
    logger: silentLogger,
    text: createJsoncSettingsText(),
    readFile: (path) => readFile(path, 'utf8').catch(() => undefined),
    writeFile: async () => false,
    cwd: join(root, 'src'),
    interactive: options.interactive ?? true,
    ask: async (question) => {
      questions.push(question)
      return options.answer ?? 'y'
    },
    fetch: options.fetch ?? (() => Promise.reject(new Error('invariant: no network here'))),
    runGit: options.runGit ?? (() => Promise.reject(new Error('invariant: no git here'))),
    stateFiles: createNodeStateFiles(),
    secrets: new MemorySecretStore(),
    profile: undefined,
    now: () => new Date('2026-12-01T10:00:00.000Z'),
  })
  const io = {
    out: (text: string) => void out.push(text),
    err: (text: string) => void err.push(text),
    t: createTranslator(options.locale ?? 'en').t,
  }
  const code = await runExtCommand(args, io, deps)
  return { code, out: out.join(''), err: err.join(''), questions }
}

const target = () => join(root, 'config', 'extensions', 'acme.nord')
const installedFiles = () => readdir(target()).catch(() => [])

beforeEach(async () => {
  await mkdir(join(root, 'config'), { recursive: true })
})

describe('dck ext install from a folder', () => {
  it('should show the summary, ask and install the extension when the user agrees', async () => {
    await fixture('nord', manifest(), { 'README.md': 'Nord' })

    const result = await run(['install', './nord'])

    expect(result.code).toBe(EXIT.ok)
    expect(result.questions).toEqual(['Install acme.nord 1.2.0? [y/N] '])
    expect(result.out).toBe(
      [
        'acme.nord 1.2.0  Nord',
        '  Nord colors',
        `  From  folder ${join(root, 'src', 'nord')}`,
        '  Adds  nothing',
        `  Into  ${target()}`,
        'acme.nord 1.2.0 installed',
        '',
      ].join('\n'),
    )
    expect((await installedFiles()).sort()).toEqual([
      '.dck-source.json',
      'README.md',
      'dck-extension.json',
    ])
    expect(JSON.parse(await readFile(join(target(), '.dck-source.json'), 'utf8'))).toEqual({
      kind: 'folder',
      path: join(root, 'src', 'nord'),
    })
  })

  it('should list the extension as installed when the install is done', async () => {
    await fixture('nord', manifest())
    await run(['install', './nord', '--yes'])
    const lines: string[] = []

    await runExtCommand(
      ['list'],
      { out: (text) => void lines.push(text), err: () => {}, t: createTranslator('en').t },
      createExtDeps({
        configDir: join(root, 'config'),
        repositoryRoot: join(root, 'project'),
        appVersion: '0.3.0',
        logger: silentLogger,
        text: createJsoncSettingsText(),
        readFile: async () => undefined,
        writeFile: async () => false,
        cwd: root,
        interactive: false,
        ask: async () => '',
        fetch: () => Promise.reject(new Error('invariant: no network here')),
        stateFiles: createNodeStateFiles(),
        secrets: new MemorySecretStore(),
        profile: undefined,
        now: () => new Date('2026-12-01T10:00:00.000Z'),
      }),
    )

    expect(lines.join('')).toContain('acme.nord     1.2.0  installed  active')
  })

  it('should install without asking when --yes is given', async () => {
    await fixture('nord', manifest())

    const result = await run(['install', '--yes', './nord'], { interactive: false })

    expect(result.code).toBe(EXIT.ok)
    expect(result.questions).toEqual([])
    expect(await installedFiles()).toContain('dck-extension.json')
  })

  it('should write nothing and fail when the user declines', async () => {
    await fixture('nord', manifest())

    const result = await run(['install', './nord'], { answer: 'n' })

    expect(result.code).toBe(EXIT.failed)
    expect(result.out).toContain('Nothing was installed.')
    expect(await installedFiles()).toEqual([])
  })

  it('should accept the Portuguese yes when the user answers sim', async () => {
    await fixture('nord', manifest())

    const result = await run(['install', './nord'], { answer: ' Sim ', locale: 'pt-BR' })

    expect(result.code).toBe(EXIT.ok)
    expect(result.questions).toEqual(['Instalar acme.nord 1.2.0? [s/N] '])
    expect(result.out).toContain('acme.nord 1.2.0 instalada')
  })

  it('should refuse before reading anything when there is no terminal and no --yes', async () => {
    const result = await run(['install', './missing'], { interactive: false })

    expect(result.code).toBe(EXIT.usage)
    expect(result.err).toBe(
      'There is no terminal to confirm the install. Add --yes to install without asking.\n',
    )
  })

  it('should say it is an upgrade and replace the copy when a newer version is installed', async () => {
    await fixture('nord', manifest())
    await run(['install', './nord', '--yes'])
    await fixture('nord-next', manifest({ version: '1.3.0' }))

    const result = await run(['install', './nord-next'])

    expect(result.out).toContain('  Upgrade from 1.2.0\n')
    expect(result.questions).toEqual(['Replace acme.nord 1.2.0 with 1.3.0? [y/N] '])
    expect(JSON.parse(await readFile(join(target(), 'dck-extension.json'), 'utf8')).version).toBe(
      '1.3.0',
    )
  })

  it('should say it is a downgrade when an older version is installed over a newer one', async () => {
    await fixture('nord', manifest({ version: '1.3.0' }))
    await run(['install', './nord', '--yes'])
    await fixture('nord-old', manifest())

    const result = await run(['install', './nord-old', '--yes'])

    expect(result.out).toContain('  Downgrade from 1.3.0\n')
  })

  it('should ask to reinstall when the same version is installed again', async () => {
    await fixture('nord', manifest())
    await run(['install', './nord', '--yes'])

    const result = await run(['install', './nord'])

    expect(result.out).toContain('  Reinstall of the same version\n')
    expect(result.questions).toEqual(['Reinstall acme.nord 1.2.0? [y/N] '])
  })

  it('should say the extension stays disabled when its id is in the disabled list', async () => {
    await fixture('nord', manifest())

    const result = await run(['install', './nord', '--yes'], {
      settings: { extensions: { disabled: ['acme.nord'] } },
    })

    expect(result.out).toContain(
      'acme.nord stays disabled. Turn it on with dck ext enable acme.nord.\n',
    )
  })

  it('should translate the summary when the locale is pt-BR', async () => {
    await fixture('nord', manifest())

    const result = await run(['install', './nord', '--yes'], { locale: 'pt-BR' })

    expect(result.out.split('\n').slice(2, 5)).toEqual([
      `  Origem         pasta ${join(root, 'src', 'nord')}`,
      '  Contribuições  nenhuma',
      `  Destino        ${target()}`,
    ])
  })

  it('should refuse a folder with a link and write nothing when the package is unsafe', async () => {
    const folder = await fixture('nord', manifest())
    await symlink('/etc/passwd', join(folder, 'passwd'))

    const result = await run(['install', './nord', '--yes'])

    expect(result.code).toBe(EXIT.failed)
    expect(result.err).toBe('Unsafe extension package: "passwd" is a link\n')
    expect(await readdir(join(root, 'config'))).toEqual([])
  })

  it('should refuse the reserved dck owner and write nothing when the manifest uses it', async () => {
    await fixture('nord', manifest({ id: 'dck.nord' }))

    const result = await run(['install', './nord', '--yes'])

    expect(result.code).toBe(EXIT.failed)
    expect(result.err).toBe('Invalid extension manifest: dck.nord: the dck owner is reserved\n')
    expect(await readdir(join(root, 'config'))).toEqual([])
  })

  it('should refuse a connector and write nothing when an installed extension declares one', async () => {
    await fixture('nord', manifest({ contributes: { connectors: [] } }))

    const result = await run(['install', './nord', '--yes'])

    expect(result.code).toBe(EXIT.failed)
    expect(result.err).toContain('Extension feature not supported by this version')
  })

  it('should be not found when the folder has no manifest', async () => {
    await mkdir(join(root, 'src', 'empty'), { recursive: true })

    const result = await run(['install', './empty', '--yes'])

    expect(result.code).toBe(EXIT.failed)
    expect(result.err).toBe(
      'Extension source not found: no dck-extension.json at the root of the package\n',
    )
  })

  it.each([
    ['no source', ['install']],
    ['two sources', ['install', './a', './b']],
  ])('should print the usage and fail when the command has %s', async (_label, args) => {
    const result = await run(args)

    expect(result.code).toBe(EXIT.usage)
    expect(result.err).toMatch(/^Usage: dck ext list \| install/)
  })

  it('should fail with the usage code when the source has no known shape', async () => {
    const result = await run(['install', 'ftp:nord'])

    expect(result.code).toBe(EXIT.usage)
    expect(result.err).toContain('ftp:nord')
  })
})

const REGISTRY = 'https://registry.npmjs.org'
const TARBALL = `${REGISTRY}/@acme/dck-nord/-/dck-nord-1.2.0.tgz`

function registry(
  entries: readonly TarEntry[],
  options: { version?: Record<string, unknown>; integrity?: string; host?: string } = {},
) {
  const tgz = gzipSync(tarOf(entries))
  const integrity =
    options.integrity ?? `sha512-${createHash('sha512').update(tgz).digest('base64')}`
  const host = options.host ?? REGISTRY
  const tarball = TARBALL.replace(REGISTRY, host)
  const packument = {
    name: '@acme/dck-nord',
    'dist-tags': { latest: '1.2.0' },
    versions: { '1.2.0': { version: '1.2.0', dist: { tarball, integrity }, ...options.version } },
  }
  const requests: string[] = []
  const fake = (async (url: string) => {
    requests.push(url)
    if (url === `${host}/@acme%2fdck-nord`) return new Response(JSON.stringify(packument))
    if (url === tarball) return new Response(tgz)
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
  return { fake, requests, integrity }
}

const npmPackage = (content: unknown = manifest()): TarEntry[] => [
  { path: 'package/' },
  { path: 'package/dck-extension.json', content: JSON.stringify(content) },
  { path: 'package/package.json', content: '{"name":"@acme/dck-nord","version":"1.2.0"}' },
]

describe('dck ext install from npm', () => {
  it('should read the registry, verify the tarball and install the package when it is clean', async () => {
    const npm = registry(npmPackage())

    const result = await run(['install', '@acme/dck-nord', '--yes'], { fetch: npm.fake })

    expect(result.code).toBe(EXIT.ok)
    expect(result.out).toContain('  From  npm @acme/dck-nord@1.2.0 (registry.npmjs.org)\n')
    expect(npm.requests).toEqual([`${REGISTRY}/@acme%2fdck-nord`, TARBALL])
    expect((await installedFiles()).sort()).toEqual([
      '.dck-source.json',
      'dck-extension.json',
      'package.json',
    ])
    expect(JSON.parse(await readFile(join(target(), '.dck-source.json'), 'utf8'))).toEqual({
      kind: 'npm',
      name: '@acme/dck-nord',
      version: '1.2.0',
      integrity: npm.integrity,
      registry: REGISTRY,
    })
  })

  it('should read the registry the settings name when the user set one', async () => {
    const npm = registry(npmPackage(), { host: 'https://npm.example.com/api/npm' })

    const result = await run(['install', '@acme/dck-nord@1.2.0', '--yes'], {
      fetch: npm.fake,
      settings: { extensions: { registry: 'https://npm.example.com/api/npm/' } },
    })

    expect(result.code).toBe(EXIT.ok)
    expect(npm.requests[0]).toBe('https://npm.example.com/api/npm/@acme%2fdck-nord')
  })

  it('should refuse a package with dependencies without downloading it', async () => {
    const npm = registry(npmPackage(), { version: { dependencies: { 'left-pad': '^1.0.0' } } })

    const result = await run(['install', '@acme/dck-nord', '--yes'], { fetch: npm.fake })

    expect(result.code).toBe(EXIT.failed)
    expect(result.err).toContain(
      'declares dependencies, which an extension cannot install: bundle them into its main file',
    )
    expect(npm.requests).toEqual([`${REGISTRY}/@acme%2fdck-nord`])
  })

  it('should refuse the tarball and write nothing when its hash does not match the registry', async () => {
    const npm = registry(npmPackage(), { integrity: `sha512-${'A'.repeat(86)}==` })

    const result = await run(['install', '@acme/dck-nord', '--yes'], { fetch: npm.fake })

    expect(result.code).toBe(EXIT.failed)
    expect(result.err).toContain('Extension package failed its integrity check')
    expect(await readdir(join(root, 'config'))).toEqual([])
  })

  it('should refuse the package when the manifest version differs from the npm version', async () => {
    const npm = registry(npmPackage(manifest({ version: '1.1.0' })))

    const result = await run(['install', '@acme/dck-nord', '--yes'], { fetch: npm.fake })

    expect(result.code).toBe(EXIT.failed)
    expect(result.err).toContain('the manifest says 1.1.0 but npm published @acme/dck-nord@1.2.0')
  })

  it('should refuse the tarball when it holds a symbolic link', async () => {
    const npm = registry([...npmPackage(), { path: 'package/passwd', type: '2' }])

    const result = await run(['install', '@acme/dck-nord', '--yes'], { fetch: npm.fake })

    expect(result.code).toBe(EXIT.failed)
    expect(result.err).toContain('"package/passwd" is a symbolic link')
  })

  it('should be not found when the registry does not have the package', async () => {
    const npm = registry(npmPackage())

    const result = await run(['install', '@acme/dck-other', '--yes'], { fetch: npm.fake })

    expect(result.code).toBe(EXIT.failed)
    expect(result.err).toBe('Extension source not found: @acme/dck-other is not in the registry\n')
  })

  it('should exit as unavailable when the registry cannot be reached', async () => {
    const offline = (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch

    const result = await run(['install', '@acme/dck-nord', '--yes'], { fetch: offline })

    expect(result.code).toBe(EXIT.unavailable)
    expect(result.err).toMatch(/^Could not fetch the extension: https:\/\/registry\.npmjs\.org/)
  })
})

const REPOSITORY = 'https://gitlab.example.com/acme/dck-nord.git'
const COMMIT = '0123456789abcdef0123456789abcdef01234567'

// Answers like git would; the archive goes where `-o` asks, the clone's arguments are kept
function git(entries: readonly TarEntry[], clone?: GitAnswer) {
  const calls: (readonly string[])[] = []
  const fake: GitRun = async (_cwd, args) => {
    calls.push(args)
    if (args.includes('clone') && clone !== undefined) return clone
    if (args.includes('rev-parse')) return { ok: true, stdout: `${COMMIT}\n`, code: 0 }
    if (args.includes('archive')) {
      await writeFile(args[args.indexOf('-o') + 1] ?? '', tarOf(entries))
    }
    return { ok: true, stdout: '', code: 0 }
  }
  return { fake, calls }
}

const gitTree = (content: unknown = manifest()): TarEntry[] => [
  { path: 'dck-extension.json', content: JSON.stringify(content) },
  { path: 'themes/' },
  { path: 'themes/nord.json', content: '{}' },
]

describe('dck ext install from git', () => {
  it('should clone the tag, install its tree and record the commit when the address has a ref', async () => {
    const repo = git(gitTree())

    const result = await run(['install', `${REPOSITORY}#v1.2.0`, '--yes'], { runGit: repo.fake })

    expect(result.code).toBe(EXIT.ok)
    expect(result.out).toContain(`  From  git ${REPOSITORY} v1.2.0 at 0123456789ab\n`)
    const clone = repo.calls[0] ?? []
    expect(clone).toContain('protocol.allow=never')
    expect(clone.slice(clone.indexOf('clone'))).toEqual([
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
      REPOSITORY,
      'repo',
    ])
    expect((await installedFiles()).sort()).toEqual([
      '.dck-source.json',
      'dck-extension.json',
      'themes',
    ])
    expect(JSON.parse(await readFile(join(target(), '.dck-source.json'), 'utf8'))).toEqual({
      kind: 'git',
      url: REPOSITORY,
      ref: 'v1.2.0',
      commit: COMMIT,
    })
  })

  it('should clone the default branch and record no ref when the address has none', async () => {
    const repo = git(gitTree())

    const result = await run(['install', 'git@gitlab.example.com:acme/dck-nord.git', '--yes'], {
      runGit: repo.fake,
      locale: 'pt-BR',
    })

    expect(result.code).toBe(EXIT.ok)
    expect(result.out).toContain(
      '  Origem         git git@gitlab.example.com:acme/dck-nord.git no commit 0123456789ab\n',
    )
    expect(repo.calls[0]).not.toContain('--branch')
    expect(JSON.parse(await readFile(join(target(), '.dck-source.json'), 'utf8'))).toEqual({
      kind: 'git',
      url: 'git@gitlab.example.com:acme/dck-nord.git',
      commit: COMMIT,
    })
  })

  it.each([
    'http://gitlab.example.com/acme/dck-nord.git',
    'git://gitlab.example.com/acme/dck-nord.git',
    'file:///home/ana/acme/dck-nord',
    'ext::sh -c touch% /home/ana/ran',
    'https://ana:secret@gitlab.example.com/acme/dck-nord.git',
  ])(
    'should refuse the address as a usage error without running git when it is %s',
    async (address) => {
      const repo = git(gitTree())

      const result = await run(['install', address, '--yes'], { runGit: repo.fake })

      expect(result.code).toBe(EXIT.usage)
      expect(result.err).toContain(
        'Give a folder path, an https or ssh git address, or an npm package name.',
      )
      expect(repo.calls).toEqual([])
    },
  )

  it('should refuse the tree and write nothing when the repository holds a symbolic link', async () => {
    const repo = git([...gitTree(), { path: 'passwd', type: '2' }])

    const result = await run(['install', REPOSITORY, '--yes'], { runGit: repo.fake })

    expect(result.code).toBe(EXIT.failed)
    expect(result.err).toContain('"passwd" is a symbolic link')
    expect(await readdir(join(root, 'config'))).toEqual([])
  })

  it('should exit as unavailable with what git said when the clone fails', async () => {
    const repo = git(gitTree(), {
      ok: false,
      failure: {
        kind: 'exit',
        code: 128,
        stderr: 'fatal: Remote branch v9 not found in upstream origin\n',
      },
    })

    const result = await run(['install', `${REPOSITORY}#v9`, '--yes'], { runGit: repo.fake })

    expect(result.code).toBe(EXIT.unavailable)
    expect(result.err).toBe(
      'Could not fetch the extension: clone: exit 128: fatal: Remote branch v9 not found in upstream origin\n',
    )
    expect(await readdir(join(root, 'config'))).toEqual([])
  })

  it('should exit as unavailable when git is not installed', async () => {
    const repo = git(gitTree(), { ok: false, failure: { kind: 'missing' } })

    const result = await run(['install', REPOSITORY, '--yes'], { runGit: repo.fake })

    expect(result.code).toBe(EXIT.unavailable)
    expect(result.err).toBe('Git is not installed: clone\n')
  })
})
