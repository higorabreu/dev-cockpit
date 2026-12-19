import { join } from 'node:path'
import { findRepositoryRoot } from '@dck/adapter-extension-files'
import { createJsoncSettingsText } from '@dck/adapter-jsonc'
import { createNodeStateFiles } from '@dck/adapter-node-fs'
import {
  createTranslator,
  environmentLanguages,
  localeFor,
  type SettingsText,
  silentLogger,
  type Translate,
} from '@dck/core'
import packageJson from '../package.json' with { type: 'json' }
import { type CliDeps, runCli } from './cli.ts'
import { createExtDeps } from './ext/deps.ts'
import { createPrompt } from './ext/prompt.ts'
import { settingsFromText } from './settings-file.ts'

export interface FullCliOptions extends Omit<CliDeps, 't' | 'env' | 'ext'> {
  // The window's data folder, where settings.json and the extensions live
  readonly configDir: string
}

const stateFiles = createNodeStateFiles()

// A file the CLI cannot read is treated as absent: the command then says what it found missing
const readText = async (path: string) => {
  const read = await stateFiles.read(path)
  return read.ok ? read.value : undefined
}

// The language chosen in the window's settings, else the terminal's
export async function translatorForUser(
  configDir: string,
  text: SettingsText = createJsoncSettingsText(),
): Promise<Translate> {
  const settings = settingsFromText(text, await readText(join(configDir, 'settings.json')))
  return createTranslator(localeFor(settings.language, environmentLanguages(process.env))).t
}

export async function runFullCli(
  args: readonly string[],
  options: FullCliOptions,
): Promise<number> {
  const { configDir, ...io } = options
  const settingsText = createJsoncSettingsText()
  return runCli(args, {
    ...io,
    t: await translatorForUser(configDir, settingsText),
    env: process.env,
    ext: createExtDeps({
      configDir,
      repositoryRoot: (await findRepositoryRoot(process.cwd())) ?? process.cwd(),
      appVersion: packageJson.version,
      logger: silentLogger,
      text: settingsText,
      readFile: readText,
      writeFile: async (path, text) => (await stateFiles.write(path, text)).ok,
      cwd: process.cwd(),
      fetch: globalThis.fetch,
      ...createPrompt({ input: process.stdin, output: process.stderr }),
    }),
  })
}
