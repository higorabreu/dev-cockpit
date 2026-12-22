import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createJsoncSettingsText } from '@dck/adapter-jsonc'
import { createNodeStateFiles } from '@dck/adapter-node-fs'
import { createTranslator, type Locale, silentLogger } from '@dck/core'
import { MemorySecretStore } from '@dck/core/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EXIT } from '../exit-codes.ts'
import { runExtCommand } from './commands.ts'
import { createExtDeps } from './deps.ts'

let root = ''
let extensions = ''

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dck-remove-'))
  extensions = join(root, 'config', 'extensions')
  await mkdir(extensions, { recursive: true })
})

afterEach(() => rm(root, { recursive: true, force: true }))

async function extension(folder: string, manifest: unknown) {
  await mkdir(folder, { recursive: true })
  await writeFile(
    join(folder, 'dck-extension.json'),
    typeof manifest === 'string' ? manifest : JSON.stringify(manifest),
  )
}

const manifest = (id: string) => ({
  id,
  name: 'Nord',
  version: '1.2.0',
  apiVersion: 1,
  engines: { dck: '>=0.2.0' },
})

async function run(args: string[], locale: Locale = 'en') {
  const out: string[] = []
  const err: string[] = []
  const deps = createExtDeps({
    configDir: join(root, 'config'),
    repositoryRoot: join(root, 'project'),
    appVersion: '0.3.0',
    logger: silentLogger,
    text: createJsoncSettingsText(),
    readFile: (path) => readFile(path, 'utf8').catch(() => undefined),
    writeFile: () => Promise.reject(new Error('invariant: remove never writes the settings')),
    cwd: root,
    interactive: false,
    ask: () => Promise.reject(new Error('invariant: remove never asks')),
    fetch: () => Promise.reject(new Error('invariant: no network here')),
    stateFiles: createNodeStateFiles(),
    secrets: new MemorySecretStore(),
    profile: undefined,
    now: () => new Date('2026-12-01T10:00:00.000Z'),
  })
  const io = {
    out: (text: string) => void out.push(text),
    err: (text: string) => void err.push(text),
    t: createTranslator(locale).t,
  }
  const code = await runExtCommand(args, io, deps)
  return { code, out: out.join(''), err: err.join('') }
}

describe('dck ext remove', () => {
  it('should delete the installed folder without asking and leave it out of the list when removing', async () => {
    await extension(join(extensions, 'acme.nord'), manifest('acme.nord'))

    const result = await run(['remove', 'acme.nord'])

    expect(result).toEqual({ code: EXIT.ok, out: 'acme.nord removed\n', err: '' })
    expect(await readdir(extensions)).toEqual(['.staging'])
    expect((await run(['list'])).out).not.toContain('acme.nord')
  })

  it('should delete the folder that holds the id when it was copied in under another name', async () => {
    await extension(join(extensions, 'nord-theme'), manifest('acme.nord'))

    const result = await run(['remove', 'acme.nord'], 'pt-BR')

    expect(result).toEqual({ code: EXIT.ok, out: 'acme.nord removida\n', err: '' })
    expect(await readdir(extensions)).toEqual(['.staging'])
  })

  it('should delete a refused extension by its folder name when its manifest is broken', async () => {
    await extension(join(extensions, 'acme.broken'), '{ not json')

    const result = await run(['remove', 'acme.broken'])

    expect(result.code).toBe(EXIT.ok)
    expect(await readdir(extensions)).toEqual(['.staging'])
  })

  it('should leave the disabled list as it is when the removed extension was disabled', async () => {
    await extension(join(extensions, 'acme.nord'), manifest('acme.nord'))
    const settings = '{ "extensions": { "disabled": ["acme.nord"] } }\n'
    await writeFile(join(root, 'config', 'settings.json'), settings)

    const result = await run(['remove', 'acme.nord'])

    expect(result.code).toBe(EXIT.ok)
    expect(await readFile(join(root, 'config', 'settings.json'), 'utf8')).toBe(settings)
  })

  it('should point to disable and change nothing when the id is built in', async () => {
    const result = await run(['remove', 'dck.gitlab'])

    expect(result).toEqual({
      code: EXIT.usage,
      out: '',
      err: 'dck.gitlab comes with the app and cannot be removed. Turn it off with dck ext disable dck.gitlab.\n',
    })
  })

  it('should be a usage error when no installed extension has the id', async () => {
    await extension(join(root, 'project', '.dck'), manifest('acme.backend'))

    const result = await run(['remove', 'acme.backend'], 'pt-BR')

    expect(result).toEqual({
      code: EXIT.usage,
      out: '',
      err: 'Nenhuma extensão instalada tem o id acme.backend. Veja dck ext list.\n',
    })
  })

  it('should never reach the hidden staging folder when the id names it', async () => {
    await mkdir(join(extensions, '.staging', 'install-77-dead'), { recursive: true })

    const result = await run(['remove', '.staging'])

    expect(result.code).toBe(EXIT.usage)
    expect(await readdir(join(extensions, '.staging'))).toEqual(['install-77-dead'])
  })

  it('should print the usage when the id is missing', async () => {
    const result = await run(['remove'])

    expect(result.code).toBe(EXIT.usage)
    expect(result.err).toContain('remove <id>')
  })
})

describe('dck help', () => {
  it.each([
    ['en', 'List, install or remove the extensions'],
    ['pt-BR', 'Lista, instala ou remove as extensões'],
  ] as const)('should name install and remove when the language is %s', (locale, line) => {
    const usage = createTranslator(locale).t('cli.usage')

    expect(usage).toContain(line)
    expect(usage).toContain('(list, install, remove, enable, disable)')
  })
})
