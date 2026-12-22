import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createJsoncSettingsText } from '@dck/adapter-jsonc'
import { createNodeStateFiles } from '@dck/adapter-node-fs'
import { connectorTokenKey, createTranslator, type Locale, silentLogger } from '@dck/core'
import { MemorySecretStore } from '@dck/core/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EXIT } from '../exit-codes.ts'
import { runExtCommand } from './commands.ts'
import { createExtDeps } from './deps.ts'

let root = ''
let secrets = new MemorySecretStore()
let reloads: string[] = []

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dck-approve-'))
  secrets = new MemorySecretStore()
  reloads = []
  await mkdir(join(root, 'config'), { recursive: true })
})

afterEach(() => rm(root, { recursive: true, force: true }))

const tracker = {
  id: 'tracker',
  name: 'Acme Tracker',
  connection: {
    address: { placeholder: 'https://tracker.example.com' },
    token: { label: '%token%', hint: '%token.hint%' },
  },
  views: [
    { id: 'acmeTasks', kind: 'issue', title: '%tasks%', description: '%tasks%', empty: '%tasks%' },
  ],
}

const manifest = (overrides: Record<string, unknown> = {}) => ({
  id: 'acme.tracker',
  name: 'Acme Tracker',
  version: '1.0.0',
  apiVersion: 1,
  engines: { dck: '>=0.3.0' },
  main: 'extension.mjs',
  permissions: { network: ['connection'] },
  contributes: { connectors: [tracker] },
  ...overrides,
})

const TEXTS = { token: 'Token', 'token.hint': 'A personal token', tasks: 'Tasks' }

async function source(name: string, content: unknown) {
  const folder = join(root, 'src', name)
  await mkdir(join(folder, 'l10n'), { recursive: true })
  await writeFile(join(folder, 'dck-extension.json'), JSON.stringify(content))
  await writeFile(join(folder, 'extension.mjs'), 'export function activate() {}\n')
  await writeFile(join(folder, 'l10n', 'en.json'), JSON.stringify(TEXTS))
  return folder
}

interface Options {
  readonly interactive?: boolean
  readonly answer?: string
  readonly locale?: Locale
}

async function run(args: string[], options: Options = {}) {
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
    fetch: () => Promise.reject(new Error('invariant: no network here')),
    stateFiles: createNodeStateFiles(),
    secrets,
    profile: 'dev',
    now: () => new Date('2026-12-01T10:00:00.000Z'),
    daemon: { reload: async () => void reloads.push(args[0] ?? '') },
  })
  const io = {
    out: (text: string) => void out.push(text),
    err: (text: string) => void err.push(text),
    t: createTranslator(options.locale ?? 'en').t,
  }
  const code = await runExtCommand(args, io, deps)
  return { code, out: out.join(''), err: err.join(''), questions }
}

const approvalsFile = () => join(root, 'config', 'extension-approvals.json')
const approvals = async () =>
  JSON.parse(await readFile(approvalsFile(), 'utf8').catch(() => '{"extensions":{}}')).extensions

const listed = async () => (await run(['list'])).out

describe('dck ext install of a code extension', () => {
  it('should show what it may do and ask one question that covers running code when on a terminal', async () => {
    await source(
      'tracker',
      manifest({ permissions: { network: ['connection', 'api.example.com'] } }),
    )

    const result = await run(['install', './tracker'])

    expect(result.code).toBe(EXIT.ok)
    expect(result.out).toContain(
      [
        "  Permissions  Runs code on this computer with your user's rights",
        '               Connects to the address you enter for its account',
        '               Connects to api.example.com',
      ].join('\n'),
    )
    expect(result.questions).toEqual([
      'Install acme.tracker 1.0.0 and allow it to run code? [y/N] ',
    ])
    expect(await approvals()).toEqual({
      'acme.tracker': {
        version: '1.0.0',
        main: true,
        permissions: { network: ['connection', 'api.example.com'] },
        provenance: { kind: 'folder', path: join(root, 'src', 'tracker') },
        approvedAt: '2026-12-01T10:00:00.000Z',
      },
    })
    expect(await listed()).toMatch(/acme\.tracker\s+1\.0\.0\s+installed\s+active/)
  })

  it('should install and leave it waiting for approval when only --yes is given', async () => {
    await source('tracker', manifest())

    const result = await run(['install', './tracker', '--yes'], { interactive: false })

    expect(result.code).toBe(EXIT.ok)
    expect(result.questions).toEqual([])
    expect(result.out).toContain(
      'acme.tracker does not run until it is approved. Approve it with dck ext approve acme.tracker.\n',
    )
    expect(await approvals()).toEqual({})
    expect(await listed()).toMatch(/acme\.tracker\s+1\.0\.0\s+installed\s+needs approval/)
  })

  it('should install and approve without asking when --approve is given', async () => {
    await source('tracker', manifest())

    const result = await run(['install', './tracker', '--approve'], { interactive: false })

    expect(result.code).toBe(EXIT.ok)
    expect(result.questions).toEqual([])
    expect(Object.keys(await approvals())).toEqual(['acme.tracker'])
  })

  it('should refuse with the usage exit code when there is no terminal and no flag', async () => {
    await source('tracker', manifest())

    const result = await run(['install', './tracker'], { interactive: false })

    expect(result.code).toBe(EXIT.usage)
    expect(await approvals()).toEqual({})
  })

  it('should ask the plain question when an upgrade asks for nothing new', async () => {
    await source('tracker', manifest())
    await run(['install', './tracker', '--approve'], { interactive: false })
    await source('tracker', manifest({ version: '1.1.0' }))

    const result = await run(['install', './tracker'])

    expect(result.questions).toEqual(['Replace acme.tracker 1.0.0 with 1.1.0? [y/N] '])
    expect(await listed()).toMatch(/acme\.tracker\s+1\.1\.0\s+installed\s+active/)
  })

  it('should hold the upgrade back when it asks for a new host and only --yes is given', async () => {
    await source('tracker', manifest())
    await run(['install', './tracker', '--approve'], { interactive: false })
    await source(
      'tracker',
      manifest({ version: '1.1.0', permissions: { network: ['connection', 'api.example.com'] } }),
    )

    const result = await run(['install', './tracker', '--yes'], { interactive: false })

    expect(result.out).toContain('acme.tracker does not run until it is approved.')
    expect(await listed()).toMatch(/acme\.tracker\s+1\.1\.0\s+installed\s+needs approval/)
  })
})

describe('dck ext approve', () => {
  it('should show what grew since the last approval and record it when the user agrees', async () => {
    await source('tracker', manifest())
    await run(['install', './tracker', '--approve'], { interactive: false })
    await source(
      'tracker',
      manifest({ version: '1.1.0', permissions: { network: ['connection', 'api.example.com'] } }),
    )
    await run(['install', './tracker', '--yes'], { interactive: false })

    const result = await run(['approve', 'acme.tracker'])

    expect(result.code).toBe(EXIT.ok)
    expect(result.out).toBe(
      [
        'acme.tracker 1.1.0  Acme Tracker',
        "  Permissions  Runs code on this computer with your user's rights",
        '               Connects to the address you enter for its account',
        '               Connects to api.example.com',
        'New since the last approval:',
        '  Connects to api.example.com',
        'acme.tracker approved',
        '',
      ].join('\n'),
    )
    expect(result.questions).toEqual(['Allow acme.tracker to run code? [y/N] '])
    expect((await approvals())['acme.tracker'].permissions.network).toEqual([
      'connection',
      'api.example.com',
    ])
    expect(await listed()).toMatch(/acme\.tracker\s+1\.1\.0\s+installed\s+active/)
  })

  it('should record nothing and fail when the user declines', async () => {
    await source('tracker', manifest())
    await run(['install', './tracker', '--yes'], { interactive: false })

    const result = await run(['approve', 'acme.tracker'], { answer: 'n' })

    expect(result.code).toBe(EXIT.failed)
    expect(result.out).toContain('Nothing was approved.\n')
    expect(await approvals()).toEqual({})
  })

  it('should approve without asking when --yes is given and there is no terminal', async () => {
    await source('tracker', manifest())
    await run(['install', './tracker', '--yes'], { interactive: false })

    const result = await run(['approve', 'acme.tracker', '--yes'], { interactive: false })

    expect(result.code).toBe(EXIT.ok)
    expect(Object.keys(await approvals())).toEqual(['acme.tracker'])
  })

  it('should refuse with the usage exit code when there is no terminal and no --yes', async () => {
    await source('tracker', manifest())
    await run(['install', './tracker', '--yes'], { interactive: false })

    const result = await run(['approve', 'acme.tracker'], { interactive: false })

    expect(result.code).toBe(EXIT.usage)
    expect(result.err).toBe(
      'There is no terminal to confirm the approval. Add --yes to approve without asking.\n',
    )
  })

  it('should say so and ask nothing when the approval already covers the extension', async () => {
    await source('tracker', manifest())
    await run(['install', './tracker', '--approve'], { interactive: false })

    const result = await run(['approve', 'acme.tracker'])

    expect(result).toMatchObject({ code: EXIT.ok, out: 'acme.tracker is already approved.\n' })
    expect(result.questions).toEqual([])
  })

  it('should say no approval is needed when the extension runs no code', async () => {
    const { main: _main, permissions: _permissions, ...plain } = manifest({ contributes: {} })
    await source('plain', plain)
    await run(['install', './plain', '--yes'], { interactive: false })

    const result = await run(['approve', 'acme.tracker'])

    expect(result.out).toBe('acme.tracker runs no code, so it needs no approval.\n')
  })

  it('should name the command in Portuguese when the locale is pt-BR', async () => {
    await source('tracker', manifest())

    const result = await run(['install', './tracker', '--yes'], {
      interactive: false,
      locale: 'pt-BR',
    })

    expect(result.out).toContain(
      'acme.tracker não é executada até ser aprovada. Aprove-a com dck ext approve acme.tracker.\n',
    )
    expect(result.out).toContain(
      '  Permissões     Executa código neste computador com os direitos do seu usuário',
    )
  })
})

describe('the daemon after a change', () => {
  it('should be told to read the extensions again when an install, an approval or a removal succeeds', async () => {
    await source('tracker', manifest())

    await run(['install', './tracker', '--yes'], { interactive: false })
    await run(['approve', 'acme.tracker', '--yes'], { interactive: false })
    await run(['list'])
    await run(['approve', 'acme.tracker', '--yes'], { interactive: false })
    await run(['remove', 'acme.tracker'])

    expect(reloads).toEqual(['install', 'approve', 'approve', 'remove'])
  })

  it('should not be told anything when the command fails', async () => {
    const result = await run(['approve', 'acme.missing', '--yes'], { interactive: false })

    expect(result.code).toBe(EXIT.usage)
    expect(reloads).toEqual([])
  })
})

describe('dck ext remove of a code extension', () => {
  it('should delete its approval and its connectors tokens when it is removed', async () => {
    await source('tracker', manifest())
    await run(['install', './tracker', '--approve'], { interactive: false })
    const key = connectorTokenKey('tracker', 'dev', 'acme.tracker')
    await secrets.set(key, 'glpat-example')
    await secrets.set('dev:gitlab.token', 'glpat-other')

    const result = await run(['remove', 'acme.tracker'])

    expect(result.code).toBe(EXIT.ok)
    expect(await approvals()).toEqual({})
    expect(await secrets.get(key)).toEqual({ ok: true, value: undefined })
    expect(await secrets.get('dev:gitlab.token')).toEqual({ ok: true, value: 'glpat-other' })
  })

  it('should keep its approval and tokens when it is only disabled', async () => {
    await source('tracker', manifest())
    await run(['install', './tracker', '--approve'], { interactive: false })
    const key = connectorTokenKey('tracker', 'dev', 'acme.tracker')
    await secrets.set(key, 'glpat-example')

    await run(['disable', 'acme.tracker'])

    expect(Object.keys(await approvals())).toEqual(['acme.tracker'])
    expect(await secrets.get(key)).toEqual({ ok: true, value: 'glpat-example' })
  })
})
