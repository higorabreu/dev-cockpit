import { isAbsolute } from 'node:path'
import {
  ACCOUNT_EMAIL_MAX,
  ACCOUNT_TOKEN_MAX,
  ACCOUNT_URL_MAX,
  type AgentHistory,
  type Autostart,
  type Clipboard,
  CONNECTOR_ID_MAX,
  type ComposeRequest,
  type ComposeStatus,
  type ConnectionStatus,
  type Connections,
  connectorOfView,
  type DiffSource,
  type ErrorBody,
  errorBody,
  errorCodeOf,
  fail,
  hostChannels,
  isBaseRef,
  LIMITS,
  type Logger,
  type Notifier,
  type ProjectCatalog,
  type PtyCreateOptions,
  type PtyHost,
  type PtyOptions,
  type PtySession,
  type Result,
  type ReviewNotes,
  type SavedTabs,
  type SessionActivityInfo,
  type SessionSnapshot,
  type SettingsFileLocation,
  type SettingsPatch,
  type SettingsUpdate,
  type SettingsView,
  type SystemFonts,
  type ThemeFile,
  type ThemeFiles,
  themeFileSchema,
  VIEW_ID_MAX,
} from '@dck/core'
import { z } from 'zod'
import type { ProgramResume } from '../agents/program-resume.ts'
import type { ViewsGateway } from '../daemon/views-gateway.ts'
import { savedTabsSchema } from '../tabs/saved-tabs-file.ts'
import { createTerminalPaths, type TerminalFiles } from './terminal-paths.ts'

// Each field's value is validated and corrected by the settings model itself
const patchSchema = z.record(z.string(), z.unknown())
// A window height in pixels, beyond any screen there is
const heightSchema = z.number().int().min(1).max(20_000)

const connectorIdSchema = z.string().min(1).max(CONNECTOR_ID_MAX)

// The token only passes through here, is never returned nor logged
const connectSchema = z.object({
  id: connectorIdSchema,
  fields: z.object({
    url: z.string().max(ACCOUNT_URL_MAX),
    // An empty or malformed e-mail reaches the connector, which says what is wrong with it
    email: z.string().trim().max(ACCOUNT_EMAIL_MAX).optional(),
  }),
  token: z.string().trim().min(1).max(ACCOUNT_TOKEN_MAX),
})

const viewRequestSchema = z.object({
  view: z.string().min(1).max(VIEW_ID_MAX),
  maxAgeMs: z.number().int().nonnegative().optional(),
})

// The mascot drawn by the window: a PNG small enough to cross the bridge on every notification
const NOTIFICATION_ICON_MAX = 256_000

const notificationSchema = z.object({
  title: z.string().max(200),
  body: z.string().max(500),
  tabId: z.string().max(100),
  icon: z
    .string()
    .max(NOTIFICATION_ICON_MAX)
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/)
    .optional(),
  silent: z.boolean().optional(),
})

// Only addresses from the origin of a connected account; the data comes from the server, so it is not trusted
function parseOwnUrl(input: string, origins: readonly string[]): string | undefined {
  const url = URL.parse(input)
  if (url === null) return undefined
  return origins.some((origin) => URL.parse(origin)?.origin === url.origin) ? url.href : undefined
}

// Terminal output is not trusted: only the web, no credentials in the address and a sane length
const MAX_LINK_LENGTH = 2048
const webLinkSchema = z
  .string()
  .max(MAX_LINK_LENGTH)
  .transform((text) => URL.parse(text))
  .refine(
    (url) =>
      url !== null &&
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.username === '' &&
      url.password === '',
  )

// Only the scheme reaches the log: the rest of a refused address may carry a token
function schemeOf(input: unknown): string {
  return (typeof input === 'string' && URL.parse(input)?.protocol) || 'invalid'
}

// Paths come from terminal output: few per call, short, no NUL, and the base and targets absolute
const MAX_PATHS_PER_CALL = 50
const MAX_CANDIDATE_LENGTH = 1024
const MAX_ABSOLUTE_LENGTH = 4096
const pathText = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((text) => !text.includes('\0'))
const absolutePathSchema = pathText(MAX_ABSOLUTE_LENGTH).refine((text) => isAbsolute(text))
const resolvePathsSchema = z.object({
  base: absolutePathSchema.optional(),
  paths: z.array(pathText(MAX_CANDIDATE_LENGTH)).max(MAX_PATHS_PER_CALL),
})

// The tab's folder goes into git's arguments, so it must be an absolute folder that exists
const diffRequestSchema = z.object({
  cwd: absolutePathSchema,
  scope: z.enum(['uncommitted', 'branch', 'unpushed']),
  ignoreWhitespace: z.boolean(),
  // Handed to git as a revision, so only a plain branch name passes
  base: z.string().refine(isBaseRef).optional(),
})
const fileLinesSchema = z.object({
  root: absolutePathSchema,
  path: pathText(MAX_ABSOLUTE_LENGTH).refine((text) => !isAbsolute(text)),
})
const untrackedSchema = fileLinesSchema.extend({ ignoreWhitespace: z.boolean() })
// The comments of one review: a few kilobytes, so a megabyte is a bug or abuse, not a review
const MAX_NOTES_LENGTH = 1024 * 1024
const notesSchema = z.object({
  root: absolutePathSchema,
  markdown: z.string().max(MAX_NOTES_LENGTH),
})

// A page is drawn whole, so a query asks for a bounded number of rows
const MAX_HISTORY_ROWS = 1000
const MAX_HISTORY_SEARCH = 200
const historyQuerySchema = z.object({
  within: absolutePathSchema.optional(),
  search: z.string().max(MAX_HISTORY_SEARCH),
  limit: z.number().int().min(1).max(MAX_HISTORY_ROWS),
})

// The picker's answer becomes `projects.root`, so it must fit the setting and be an absolute folder
const chosenRootSchema = pathText(LIMITS.projectsRoot.max).refine((text) => isAbsolute(text))

// A service name becomes a docker argument: never one that reads as a flag (the list check is the adapter's)
const serviceSchema = z
  .string()
  .min(1)
  .max(255)
  .refine((name) => !name.startsWith('-'))
const composeRequestSchema = z.object({
  project: z.string().min(1).max(255),
  action: z.union([
    z.object({ kind: z.enum(['restart', 'stop', 'start']), service: serviceSchema }),
    z.object({ kind: z.enum(['up', 'down']) }),
  ]),
})

// The window opens this path in a tab, so it leaves here only as two absolute paths
const settingsLocationSchema = z.object({
  path: absolutePathSchema,
  folder: absolutePathSchema,
})

export interface IpcMainApi {
  handle(channel: string, listener: (event: unknown, ...args: never[]) => unknown): void
  on(channel: string, listener: (event: unknown, ...args: never[]) => void): void
}

export interface BridgeOptions {
  readonly ipcMain: IpcMainApi
  readonly ptyHost: PtyHost
  readonly clipboard: Clipboard
  readonly projects: ProjectCatalog
  readonly history: AgentHistory
  readonly fonts: SystemFonts
  // The tabs of the last run, read on start and written as they change
  readonly savedTabs: {
    load(): Promise<SavedTabs | undefined>
    save(tabs: SavedTabs): Promise<void>
  }
  // The system folder picker over the window; undefined when the user cancels
  pickFolder(): Promise<string | undefined>
  readonly notifier: Notifier
  readonly settings: {
    get(): SettingsView
    update(patch: SettingsPatch): Promise<SettingsUpdate>
    openFile(): Promise<SettingsFileLocation | undefined>
  }
  // The user's themes folder and the extensions' themes; a theme to create comes from the window, is
  // checked here and only ever goes to the user's folder
  readonly themes: {
    list(): Promise<ThemeFiles>
    create(theme: ThemeFile): Promise<SettingsFileLocation | undefined>
  }
  readonly autostart: Autostart
  readonly connections: Connections
  readonly views: ViewsGateway
  // Opens in the system browser; `allowedOrigins` are the addresses of the connected accounts and only limit `open`
  readonly external: { open(url: string): void; allowedOrigins(): readonly string[] }
  readonly environment: {
    status(pid: number): Promise<ComposeStatus>
    act(pid: number, request: ComposeRequest): Promise<Result<ComposeStatus, ErrorBody>>
  }
  readonly files: TerminalFiles
  readonly review: DiffSource
  readonly reviewNotes: ReviewNotes
  readonly sessions: {
    activity(pid: number): Promise<SessionActivityInfo | undefined>
    snapshot(pid: number): Promise<SessionSnapshot | undefined>
  }
  // What a new terminal adds to its environment so agents report to their tab (D99), read at each spawn
  agentEnvironment(): Record<string, string>
  // Each terminal's token for the programs that report how to bring them back (OSC 7577)
  readonly programResume: ProgramResume
  readonly shell: Pick<PtyOptions, 'file' | 'args'>
  readonly home: string
  readonly logger: Logger
  send(channel: string, ...args: unknown[]): void
  toggleFullHeight(): void
  resizeWindow(height: number): number | undefined
  endResizeWindow(keep: boolean): void
  previewKey(): Promise<string | undefined>
  endPeek(expand: boolean): void
}

// Wires the preload channels to the ports: PTY, clipboard and window
export function registerHostBridge(options: BridgeOptions) {
  const { ipcMain, ptyHost, clipboard, logger, send } = options
  const sessions = new Map<number, PtySession>()
  const paths = createTerminalPaths({ files: options.files, home: options.home, logger })
  let nextId = 1

  const isFolder = (path: string) =>
    options.files.stat(path).then(
      (stats) => stats.isDirectory(),
      () => false,
    )

  ipcMain.handle(hostChannels.ptyCreate, async (_event, create: PtyCreateOptions) => {
    const id = nextId++
    // A folder a restored tab kept may be gone since: the terminal starts at home rather than not at all
    const cwd = create.cwd !== undefined && (await isFolder(create.cwd)) ? create.cwd : options.home
    const session = ptyHost.spawn({
      file: options.shell.file,
      args: options.shell.args,
      cwd,
      // Anything running in this terminal, like an agent's hooks, knows which tab it belongs to
      env: {
        ...options.agentEnvironment(),
        ...options.programResume.issue(id),
        DCK_PTY_ID: String(id),
      },
      cols: create.cols,
      rows: create.rows,
    })
    session.onData((data) => send(hostChannels.ptyData, id, data))
    session.onExit((exit) => {
      sessions.delete(id)
      options.programResume.forget(id)
      send(hostChannels.ptyExit, id, exit)
    })
    sessions.set(id, session)
    logger.info('pty created', { id, pid: session.pid })
    return id
  })
  ipcMain.on(hostChannels.ptyWrite, (_event, id: number, data: string) =>
    sessions.get(id)?.write(data),
  )
  ipcMain.on(hostChannels.ptyResize, (_event, id: number, cols: number, rows: number) =>
    sessions.get(id)?.resize(cols, rows),
  )
  ipcMain.on(hostChannels.ptyKill, (_event, id: number) => {
    sessions.get(id)?.kill()
    sessions.delete(id)
    options.programResume.forget(id)
  })
  ipcMain.handle(hostChannels.ptyResume, (_event, id: unknown, report: unknown) =>
    typeof id === 'number' && typeof report === 'string'
      ? options.programResume.read(id, report)
      : undefined,
  )
  ipcMain.handle(hostChannels.clipboardRead, () => clipboard.readText())
  ipcMain.handle(hostChannels.clipboardWrite, (_event, text: string) => clipboard.writeText(text))
  ipcMain.on(hostChannels.notificationsShow, (_event, payload: unknown) => {
    const parsed = notificationSchema.safeParse(payload)
    if (parsed.success) {
      logger.info('notification requested', { tabId: parsed.data.tabId })
      options.notifier.notify(parsed.data)
    } else logger.warn('invalid notification request ignored')
  })
  ipcMain.handle(hostChannels.settingsGet, () => options.settings.get())
  ipcMain.handle(hostChannels.settingsUpdate, (_event, patch: unknown) =>
    options.settings.update(patchSchema.parse(patch) as SettingsPatch),
  )
  // Takes no argument on purpose: the host knows the one file it opens
  ipcMain.handle(hostChannels.settingsOpenFile, async () => {
    const location = await options.settings.openFile()
    if (location === undefined) return undefined
    const parsed = settingsLocationSchema.safeParse(location)
    if (!parsed.success) logger.warn('settings file location refused', { file: location.path })
    return parsed.success ? parsed.data : undefined
  })
  ipcMain.handle(hostChannels.themesList, () => options.themes.list())
  // The window opens the new file in a tab, so its location leaves here checked like the settings file's
  ipcMain.handle(hostChannels.themesCreate, async (_event, theme: unknown) => {
    const parsed = themeFileSchema.safeParse(theme)
    if (!parsed.success) {
      logger.warn('theme to create refused')
      return undefined
    }
    const location = await options.themes.create(parsed.data)
    if (location === undefined) return undefined
    const checked = settingsLocationSchema.safeParse(location)
    if (!checked.success) logger.warn('theme file location refused', { file: location.path })
    return checked.success ? checked.data : undefined
  })
  const { connections } = options
  const byId =
    (action: (id: string) => Promise<ConnectionStatus>) => (_event: unknown, id: unknown) => {
      const parsed = connectorIdSchema.safeParse(id)
      return parsed.success ? action(parsed.data) : ({ kind: 'none' } satisfies ConnectionStatus)
    }
  ipcMain.handle(hostChannels.connectionsList, () => connections.list())
  ipcMain.handle(hostChannels.connectionsDisabled, () => connections.disabled())
  ipcMain.handle(hostChannels.connectionsStatus, byId(connections.status))
  ipcMain.handle(hostChannels.connectionsConnect, (_event, payload: unknown) => {
    const parsed = connectSchema.safeParse(payload)
    if (!parsed.success) {
      logger.warn('invalid connect request ignored')
      return { kind: 'error', url: undefined, code: 'DCK-IPC-003' } satisfies ConnectionStatus
    }
    const { id, fields, token } = parsed.data
    return connections.connect(id, fields, token)
  })
  ipcMain.handle(hostChannels.connectionsDisconnect, byId(connections.disconnect))
  ipcMain.on(hostChannels.externalOpen, (_event, url: unknown) => {
    const origins = options.external.allowedOrigins()
    const target = typeof url === 'string' ? parseOwnUrl(url, origins) : undefined
    if (target) options.external.open(target)
    else logger.warn('external address refused', { origins })
  })
  ipcMain.on(hostChannels.externalOpenLink, (_event, url: unknown) => {
    const parsed = webLinkSchema.safeParse(url)
    if (parsed.success && parsed.data) options.external.open(parsed.data.href)
    else logger.warn('terminal link refused', { scheme: schemeOf(url) })
  })
  ipcMain.handle(hostChannels.pathsResolve, (_event, request: unknown) => {
    const parsed = resolvePathsSchema.safeParse(request)
    if (parsed.success) return paths.resolve(parsed.data.base, parsed.data.paths)
    logger.warn('terminal path request refused', { kind: 'resolve' })
    return []
  })
  const openRequest =
    (kind: 'file' | 'dir', open: (path: string) => Promise<void>) =>
    (_event: unknown, path: unknown) => {
      const parsed = absolutePathSchema.safeParse(path)
      if (parsed.success) return open(parsed.data)
      logger.warn('terminal path request refused', { kind })
      return undefined
    }
  ipcMain.on(hostChannels.pathsOpenFile, openRequest('file', paths.openFile))
  ipcMain.on(hostChannels.pathsOpenFolder, openRequest('dir', paths.openFolder))
  // Only the views of the enabled connectors reach the daemon
  const enabledView = (view: string) => connectorOfView(connections.list(), view) !== undefined
  ipcMain.handle(hostChannels.viewsSnapshot, (_event, view: unknown) => {
    const parsed = viewRequestSchema.shape.view.safeParse(view)
    return parsed.success && enabledView(parsed.data)
      ? options.views.snapshot(parsed.data)
      : undefined
  })
  ipcMain.handle(hostChannels.viewsRefresh, (_event, payload: unknown) => {
    const parsed = viewRequestSchema.safeParse(payload)
    return parsed.success && enabledView(parsed.data.view)
      ? options.views.refresh(parsed.data.view, parsed.data.maxAgeMs)
      : undefined
  })
  // A file is only read from a repository a diff found, never from any folder the window names
  const reviewRoots = new Set<string>()
  ipcMain.handle(hostChannels.reviewDiff, async (_event, payload: unknown) => {
    const parsed = diffRequestSchema.safeParse(payload)
    if (!parsed.success || !(await isFolder(parsed.data.cwd))) {
      logger.warn('review request refused', { kind: 'diff' })
      return fail(errorBody('DCK-IPC-003', 'review diff'))
    }
    const result = await options.review.diff(parsed.data)
    if (result.ok && result.value.kind === 'ok') reviewRoots.add(result.value.diff.root)
    if (!result.ok) logger.warn('review diff failed', { error: result.error.message })
    return result
  })
  ipcMain.handle(hostChannels.reviewFile, (_event, payload: unknown) => {
    const parsed = fileLinesSchema.safeParse(payload)
    if (!parsed.success || !reviewRoots.has(parsed.data.root)) {
      logger.warn('review request refused', { kind: 'file' })
      return fail(errorBody('DCK-IPC-003', 'review file'))
    }
    return options.review.fileLines(parsed.data.root, parsed.data.path)
  })
  ipcMain.handle(hostChannels.reviewUntracked, (_event, payload: unknown) => {
    const parsed = untrackedSchema.safeParse(payload)
    if (!parsed.success || !reviewRoots.has(parsed.data.root)) {
      logger.warn('review request refused', { kind: 'untracked' })
      return fail(errorBody('DCK-IPC-003', 'review untracked'))
    }
    const { root, path, ignoreWhitespace } = parsed.data
    return options.review.untrackedFile(root, path, ignoreWhitespace)
  })
  // The only write of the review: the comments for the agent, beside a repository a diff found
  ipcMain.handle(hostChannels.reviewNotes, async (_event, payload: unknown) => {
    const parsed = notesSchema.safeParse(payload)
    if (!parsed.success || !reviewRoots.has(parsed.data.root)) {
      logger.warn('review request refused', { kind: 'notes' })
      return fail(errorBody('DCK-IPC-003', 'review notes'))
    }
    const result = await options.reviewNotes.save(parsed.data.root, parsed.data.markdown)
    if (result.ok) logger.info('review comments saved', { file: result.value })
    else logger.warn('review comments not saved', { error: result.error.message })
    return result
  })
  // Asked every few seconds while a review is open: a refused folder answers nothing, without a log line
  ipcMain.handle(hostChannels.reviewFingerprint, async (_event, cwd: unknown) => {
    const parsed = absolutePathSchema.safeParse(cwd)
    if (!parsed.success || !(await isFolder(parsed.data))) return undefined
    return options.review.fingerprint(parsed.data)
  })
  // Asked when a tab's folder changes, to write its files' paths from the project; nothing else is read
  ipcMain.handle(hostChannels.reviewRoot, async (_event, cwd: unknown) => {
    const parsed = absolutePathSchema.safeParse(cwd)
    if (!parsed.success || !(await isFolder(parsed.data))) return undefined
    return options.review.root(parsed.data)
  })
  ipcMain.handle(hostChannels.autostartGet, () => options.autostart.isEnabled())
  ipcMain.handle(hostChannels.autostartSet, async (_event, enabled: unknown) => {
    await options.autostart.setEnabled(enabled === true)
    return options.autostart.isEnabled()
  })
  ipcMain.handle(
    hostChannels.environmentInspect,
    async (_event, id: number): Promise<ComposeStatus> => {
      const session = sessions.get(id)
      return session ? options.environment.status(session.pid) : { kind: 'none' }
    },
  )
  // The panel's only write: docker's stderr stays in the log, the window gets the code alone
  ipcMain.handle(hostChannels.environmentAct, async (_event, id: unknown, payload: unknown) => {
    const parsed = composeRequestSchema.safeParse(payload)
    const session = typeof id === 'number' ? sessions.get(id) : undefined
    if (!parsed.success || !session) {
      logger.warn('compose action refused', { id: String(id) })
      return fail(errorBody('DCK-IPC-003', 'compose action'))
    }
    const { project, action } = parsed.data
    const service = 'service' in action ? action.service : undefined
    logger.info('compose action', { project, action: action.kind, service })
    const result = await options.environment.act(session.pid, parsed.data)
    if (result.ok) return result
    logger.warn('compose action failed', {
      project,
      action: action.kind,
      error: result.error.message,
    })
    return fail(errorBody(errorCodeOf(result.error), action.kind))
  })

  ipcMain.handle(hostChannels.sessionActivity, (_event, id: number) => {
    const session = sessions.get(id)
    return session ? options.sessions.activity(session.pid) : undefined
  })
  ipcMain.handle(hostChannels.sessionInspect, (_event, id: number) => {
    const session = sessions.get(id)
    return session ? options.sessions.snapshot(session.pid) : undefined
  })
  ipcMain.handle(hostChannels.historyList, (_event, query: unknown) => {
    const parsed = historyQuerySchema.safeParse(query)
    if (parsed.success) return options.history.list(parsed.data)
    logger.warn('history query refused')
    return { items: [], more: false }
  })
  ipcMain.handle(hostChannels.projectsList, () => options.projects.list())
  ipcMain.handle(hostChannels.projectsToggleFavorite, (_event, path: string) =>
    options.projects.toggleFavorite(path),
  )
  ipcMain.handle(hostChannels.projectsChooseRoot, async () => {
    const chosen = await options.pickFolder()
    if (chosen === undefined) return undefined
    const parsed = chosenRootSchema.safeParse(chosen)
    if (parsed.success && (await isFolder(parsed.data))) return parsed.data
    logger.warn('chosen projects folder refused')
    return undefined
  })
  ipcMain.on(hostChannels.projectsTouch, (_event, path: string) => {
    void options.projects.touch(path)
  })
  ipcMain.on(hostChannels.windowToggleFullHeight, () => options.toggleFullHeight())
  ipcMain.handle(hostChannels.windowResize, (_event, height: unknown) => {
    const parsed = heightSchema.safeParse(height)
    return parsed.success ? options.resizeWindow(parsed.data) : undefined
  })
  ipcMain.on(hostChannels.windowResizeEnd, (_event, keep: unknown) =>
    options.endResizeWindow(keep === true),
  )
  ipcMain.handle(hostChannels.windowPreviewKey, () => options.previewKey())
  ipcMain.on(hostChannels.windowPeekEnd, (_event, expand: unknown) =>
    options.endPeek(expand === true),
  )
  ipcMain.handle(hostChannels.fontsSystem, () => options.fonts.read())
  ipcMain.handle(hostChannels.tabsSaved, () => options.savedTabs.load())
  ipcMain.on(hostChannels.tabsSave, (_event, payload: unknown) => {
    const parsed = savedTabsSchema.safeParse(payload)
    if (parsed.success) void options.savedTabs.save(parsed.data)
    else logger.warn('tabs to save refused')
  })

  return {
    // The shell of each open terminal, to read what runs in it before quitting
    pids: () => [...sessions.values()].map((session) => session.pid),
    killAll() {
      for (const session of sessions.values()) session.kill()
      sessions.clear()
    },
  }
}
