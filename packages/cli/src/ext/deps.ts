import { join } from 'node:path'
import { createExtensionFolders, createFileExtensionFinder } from '@dck/adapter-extension-files'
import { createFetchHttpClient, createTarballDownload } from '@dck/adapter-node-fetch'
import { createGitSnapshot, type GitRun } from '@dck/adapter-node-git'
import { BUILT_IN_DECLARATIONS } from '@dck/connectors/declarations'
import {
  APPROVALS_FILE,
  createApprovalStore,
  EXTENSION_API_VERSION,
  type Logger,
  mergeSettings,
  parseSettings,
  type SecretStore,
  type SettingsText,
  type StateFiles,
  settingsEdits,
} from '@dck/core'
import { settingsFromText } from '../settings-file.ts'
import type { ExtDeps } from './commands.ts'

export interface ExtDepsOptions {
  // The window's data folder, where settings.json and the extensions folder live
  readonly configDir: string
  // The root of the current repository, or the current directory outside one
  readonly repositoryRoot: string
  readonly appVersion: string
  readonly logger: Logger
  // Reads and edits settings.json as the window does, comments included
  readonly text: SettingsText
  readFile(path: string): Promise<string | undefined>
  // Replaces the file as a whole (a temporary file, then a rename); false when it could not
  writeFile(path: string, text: string): Promise<boolean>
  // What a relative folder given to `install` is read against
  readonly cwd: string
  readonly interactive: boolean
  ask(question: string): Promise<string>
  // The network, for npm packages; a test passes a fake
  readonly fetch: typeof fetch
  // The git command, for git addresses; a test passes a fake
  readonly runGit?: GitRun
  // Writes the approvals file atomically, as the window's state files are
  readonly stateFiles: StateFiles
  readonly secrets: Pick<SecretStore, 'delete'>
  // DCK_PROFILE, already checked
  readonly profile: string | undefined
  now(): Date
  // The running daemon, if any; it is told when an extension's code changes
  readonly daemon?: { reload(): Promise<void> }
}

export function createExtDeps(options: ExtDepsOptions): ExtDeps {
  const { configDir, appVersion, logger } = options
  const settingsFile = join(configDir, 'settings.json')
  const installedDir = join(configDir, 'extensions')
  return {
    appVersion,
    connectors: BUILT_IN_DECLARATIONS,
    approvals: createApprovalStore({
      files: options.stateFiles,
      path: join(configDir, APPROVALS_FILE),
      logger,
    }),
    secrets: options.secrets,
    profile: options.profile,
    now: () => options.now().toISOString(),
    reloadDaemon: async () => options.daemon?.reload(),
    interactive: options.interactive,
    ask: options.ask,
    folders: createExtensionFolders({ installedDir, cwd: options.cwd, logger }),
    http: createFetchHttpClient(options.fetch),
    tarballs: createTarballDownload({
      fetch: options.fetch,
      userAgent: `dev-cockpit/${appVersion}`,
    }),
    git: createGitSnapshot({ run: options.runGit, logger }),
    async registry() {
      return settingsFromText(options.text, await options.readFile(settingsFile)).extensions
        .registry
    },
    finder: createFileExtensionFinder({
      installedDir,
      globalDir: configDir,
      repositoryDir: join(options.repositoryRoot, '.dck'),
      // No contribution point has a folder of its own: connectors only come built in
      implicit: { apiVersion: EXTENSION_API_VERSION, appVersion, points: {} },
      logger,
    }),
    async disabled() {
      return new Set(
        settingsFromText(options.text, await options.readFile(settingsFile)).extensions.disabled,
      )
    },
    // Only the list changes: the user's comments, order and other values stay as they are
    async saveDisabled(ids) {
      const content = await options.readFile(settingsFile)
      const read = content === undefined ? undefined : options.text.read(content)
      if (read?.kind === 'invalid') return { kind: 'invalid', file: settingsFile }
      const raw = read?.value ?? {}
      const before = parseSettings(raw)
      const next = mergeSettings(before, { extensions: { disabled: [...ids] } })
      const output =
        content === undefined
          ? `${JSON.stringify(next, null, 2)}\n`
          : options.text.edit(content, settingsEdits(raw, before, next))
      const written = await options.writeFile(settingsFile, output)
      return written ? { kind: 'saved' } : { kind: 'unwritable', file: settingsFile }
    },
  }
}
