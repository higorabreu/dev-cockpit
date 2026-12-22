import { createHash } from 'node:crypto'
import {
  type ComposeRequest,
  type ComposeStatus,
  type ConnectionFields,
  type Connector,
  type ConversationQuery,
  type DiffRequest,
  defaultSettings,
  type ErrorBody,
  errorBody,
  errorCodeOf,
  fail,
  GITLAB_CONNECTOR,
  hostChannels,
  type LogContext,
  noBranchInfo,
  ok,
  type Result,
  reviewDiff,
  type SavedTabs,
  type SettingsFileLocation,
  settingsFileOk,
  type TabNotification,
  type ThemeFile,
} from '@dck/core'
import { FakePtyHost, MemoryClipboard } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import { createProgramResume } from '../agents/program-resume.ts'
import { type IpcMainApi, registerHostBridge } from './host-bridge.ts'

const RESUME_TOKEN = 'pane-token-0123456789abcdef'
const RESUME_NOW = 1_800_000_000

interface DiskEntry {
  readonly kind: 'file' | 'dir'
  readonly mode: number
  // Where a symbolic link points
  readonly real?: string
}

const file = (mode = 0o644): DiskEntry => ({ kind: 'file', mode })
const dir: DiskEntry = { kind: 'dir', mode: 0o755 }

const disk = new Map<string, DiskEntry>([
  ['/home/usuario', dir],
  ['/home/usuario/notes.md', file()],
  ['/srv/acme/backend', dir],
  ['/srv/acme/backend/src', dir],
  ['/srv/acme/backend/src/app.ts', file()],
  ['/srv/acme/backend/build', file(0o755)],
  ['/srv/acme/backend/only-group-runs', file(0o650)],
  ['/srv/acme/backend/launcher.desktop', file()],
  ['/srv/acme/backend/Tool.AppImage', file()],
  ['/srv/acme/backend/deploy.sh', file()],
  ['/srv/acme/backend/README.txt', { ...file(), real: '/srv/acme/backend/launcher.desktop' }],
  ['/srv/acme/backend/Bundle.app', dir],
])

function setup(picked: string | undefined = undefined) {
  const agentEnv: { current: Record<string, string> } = { current: {} }
  const resumeOn = { current: false }
  const handlers = new Map<string, (...args: never[]) => unknown>()
  const ipcMain: IpcMainApi = {
    handle: (channel, listener) => void handlers.set(channel, listener),
    on: (channel, listener) => void handlers.set(channel, listener),
  }
  const ptyHost = new FakePtyHost()
  const clipboard = new MemoryClipboard('conteúdo')
  const sent: Array<[string, ...unknown[]]> = []
  let fullHeightToggles = 0
  const resizes: number[] = []
  const resizeEnds: boolean[] = []
  const touched: string[] = []
  const histories: ConversationQuery[] = []
  const acts: { pid: number; request: ComposeRequest }[] = []
  const actResult: { current: Result<ComposeStatus, ErrorBody> } = {
    current: ok({ kind: 'ok', project: 'acme', containers: [] }),
  }
  let autostartOn = false
  let settingsFileOpens = 0
  const createdThemes: ThemeFile[] = []
  const themeLocation = {
    path: '/home/usuario/.config/dck/themes/dusk.json',
    folder: '/home/usuario/.config/dck/themes',
  }
  let settingsLocation: SettingsFileLocation | undefined = {
    path: '/home/usuario/.config/dck/settings.json',
    folder: '/home/usuario/.config/dck',
  }
  const notified: TabNotification[] = []
  const connects: { id: string; fields: ConnectionFields; token: string }[] = []
  let connectors: readonly Connector[] = [GITLAB_CONNECTOR]
  const viewRefreshes: { view: string; maxAgeMs: number | undefined }[] = []
  const opened: string[] = []
  const warnings: { message: string; context: LogContext | undefined }[] = []
  const openedPaths: string[] = []
  const shownPaths: string[] = []
  const diffRequests: DiffRequest[] = []
  const fileReads: string[] = []
  const savedNotes: string[] = []
  let savedTabs: SavedTabs | undefined
  const bridge = registerHostBridge({
    ipcMain,
    ptyHost,
    clipboard,
    sessions: {
      activity: async (pid: number) => ({
        cwd: `/pid/${pid}`,
        process: 'zsh',
        activity: 'idle' as const,
      }),
      snapshot: async (pid: number) => ({
        cwd: `/pid/${pid}`,
        process: 'zsh',
        activity: 'idle' as const,
      }),
    },
    agentEnvironment: () => agentEnv.current,
    programResume: createProgramResume({
      enabled: () => resumeOn.current,
      token: () => RESUME_TOKEN,
      sha256Hex: (text) => createHash('sha256').update(text).digest('hex'),
      now: () => RESUME_NOW,
    }),
    environment: {
      status: async (pid: number) => ({ kind: 'ok' as const, project: `p${pid}`, containers: [] }),
      act: async (pid: number, request: ComposeRequest) => {
        acts.push({ pid, request })
        return actResult.current
      },
    },
    files: {
      stat: async (path) => {
        const entry = disk.get(path)
        if (!entry) throw new Error('ENOENT')
        return {
          mode: entry.mode,
          isFile: () => entry.kind === 'file',
          isDirectory: () => entry.kind === 'dir',
        }
      },
      realpath: async (path) => disk.get(path)?.real ?? path,
      openPath: async (path) => {
        openedPaths.push(path)
        return ''
      },
      showItemInFolder: (path) => void shownPaths.push(path),
    },
    review: {
      diff: async (request) => {
        diffRequests.push(request)
        return ok({
          kind: 'ok' as const,
          diff: reviewDiff('/srv/acme/backend', request.scope, noBranchInfo, []),
        })
      },
      untrackedFile: async (root, path, ignoreWhitespace) => {
        fileReads.push(`${root}|${path}|${ignoreWhitespace ? 'w' : ''}`)
        return fail(errorBody('DCK-GIT-001', 'untracked file not readable'))
      },
      fileLines: async (root, path) => {
        fileReads.push(`${root}|${path}`)
        return ok(['one'])
      },
      fingerprint: async (cwd) => `print of ${cwd}`,
      root: async (cwd) => `root of ${cwd}`,
    },
    reviewNotes: {
      save: async (root, markdown) => {
        savedNotes.push(`${root}|${markdown}`)
        return ok(`${root}/.git/dck/review-20261117-143000.md`)
      },
    },
    settings: {
      get: () => ({
        settings: defaultSettings,
        locked: [],
        fresh: true,
        file: settingsFileOk,
        path: '/home/usuario/.config/dck/settings.json',
      }),
      update: async (patch) => ({
        settings: { ...defaultSettings, theme: (patch as { theme?: 'light' }).theme ?? 'dark' },
        locked: [],
        fresh: false,
        file: settingsFileOk,
        path: '/home/usuario/.config/dck/settings.json',
        rejected: [],
      }),
      openFile: async () => {
        settingsFileOpens += 1
        return settingsLocation
      },
    },
    themes: {
      list: async () => ({
        folder: '/home/usuario/.config/dck/themes',
        themes: [],
        extensions: [],
      }),
      create: async (theme) => {
        createdThemes.push(theme)
        return themeLocation
      },
    },
    autostart: {
      isEnabled: async () => autostartOn,
      setEnabled: async (enabled) => {
        autostartOn = enabled
      },
    },
    connections: {
      list: () => connectors,
      disabled: () =>
        connectors.length === 0 ? [{ extension: 'dck.gitlab', id: 'gitlab', name: 'GitLab' }] : [],
      status: async () => ({ kind: 'none' as const }),
      connect: async (id, fields, token) => {
        connects.push({ id, fields, token })
        return { kind: 'none' as const }
      },
      disconnect: async () => ({ kind: 'none' as const }),
    },
    views: {
      snapshot: async (view) => ({
        view,
        items: [],
        updatedAt: 1,
        state: 'idle' as const,
        error: undefined,
      }),
      refresh: async (view, maxAgeMs) => {
        viewRefreshes.push({ view, maxAgeMs })
        return { view, items: [], updatedAt: 2, state: 'idle' as const, error: undefined }
      },
      configure: async () => undefined,
      parse: () => undefined,
    },
    external: {
      open: (url) => void opened.push(url),
      allowedOrigins: () => ['https://gl.test'],
    },
    notifier: { notify: (notification) => void notified.push(notification) },
    history: {
      list: async (query) => {
        histories.push(query)
        return { items: [], more: false }
      },
    },
    projects: {
      list: async () => [{ name: 'alpha', path: '/p/alpha' }],
      touch: async (path: string) => void touched.push(path),
      toggleFavorite: async (path: string) => !path.endsWith('/pinned'),
    },
    fonts: {
      read: async () => ({
        terminal: 'MesloLGS NF',
        families: [],
        monospaceFamilies: [],
        symbols: [],
      }),
    },
    savedTabs: {
      load: async () => savedTabs,
      save: async (tabs) => {
        savedTabs = tabs
      },
    },
    pickFolder: async () => picked,
    shell: { file: '/bin/zsh', args: [] },
    home: '/home/usuario',
    logger: {
      info() {},
      warn: (message, context) => void warnings.push({ message, context }),
      error() {},
    },
    send: (channel, ...args) => sent.push([channel, ...args]),
    toggleFullHeight: () => {
      fullHeightToggles += 1
    },
    resizeWindow: (height) => {
      resizes.push(height)
      return Math.round((height / 1000) * 100) / 100
    },
    endResizeWindow: (keep) => void resizeEnds.push(keep),
    previewKey: async () => undefined,
    endPeek() {},
  })
  const call = (channel: string, ...args: unknown[]) =>
    (handlers.get(channel) as (...a: unknown[]) => unknown)({}, ...args)
  return {
    ptyHost,
    agentEnv,
    resumeOn,
    clipboard,
    sent,
    settingsFileOpens: () => settingsFileOpens,
    createdThemes,
    setSettingsLocation: (location: SettingsFileLocation | undefined) => {
      settingsLocation = location
    },
    call,
    bridge,
    touched,
    histories,
    acts,
    actResult,
    notified,
    connects,
    disableConnectors: () => {
      connectors = []
    },
    viewRefreshes,
    opened,
    warnings,
    openedPaths,
    shownPaths,
    diffRequests,
    fileReads,
    savedNotes,
    fullHeights: () => fullHeightToggles,
    resizes,
    resizeEnds,
  }
}

describe('registerHostBridge pty', () => {
  it('should create a session in the home directory when no directory is given', async () => {
    const { call, ptyHost } = setup()

    const id = await call(hostChannels.ptyCreate, { cols: 100, rows: 30 })

    expect(id).toBe(1)
    expect(ptyHost.sessions).toHaveLength(1)
    expect(ptyHost.sessions[0]?.size).toEqual({ cols: 100, rows: 30 })
  })

  it('should start a terminal in the folder a restored tab kept when it still exists', async () => {
    const { call, ptyHost } = setup()

    await call(hostChannels.ptyCreate, { cols: 80, rows: 24, cwd: '/srv/acme/backend/src' })

    expect(ptyHost.sessions[0]?.cwd).toBe('/srv/acme/backend/src')
  })

  it('should start a terminal at home when the folder a restored tab kept is gone', async () => {
    const { call, ptyHost } = setup()

    await call(hostChannels.ptyCreate, { cols: 80, rows: 24, cwd: '/srv/acme/removed' })

    expect(ptyHost.sessions[0]?.cwd).toBe('/home/usuario')
  })

  it('should forward the process output to the interface when the session prints', async () => {
    const { call, ptyHost, sent } = setup()
    await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    ptyHost.sessions[0]?.emitData('olá')

    expect(sent).toContainEqual([hostChannels.ptyData, 1, 'olá'])
  })

  it('should write typed input to the right session when the interface sends input', async () => {
    const { call, ptyHost } = setup()
    await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })
    await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    call(hostChannels.ptyWrite, 2, 'ls\n')

    expect(ptyHost.sessions[0]?.written).toEqual([])
    expect(ptyHost.sessions[1]?.written).toEqual(['ls\n'])
  })

  it('should resize the session when the interface reports a new size', async () => {
    const { call, ptyHost } = setup()
    await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    call(hostChannels.ptyResize, 1, 120, 40)

    expect(ptyHost.sessions[0]?.size).toEqual({ cols: 120, rows: 40 })
  })

  it('should notify the interface and forget the session when the process exits', async () => {
    const { call, ptyHost, sent } = setup()
    await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    ptyHost.sessions[0]?.emitExit({ code: 0, signal: null })
    call(hostChannels.ptyWrite, 1, 'tarde demais')

    expect(sent).toContainEqual([hostChannels.ptyExit, 1, { code: 0, signal: null }])
    expect(ptyHost.sessions[0]?.written).toEqual([])
  })

  it('should kill every session when the bridge is shut down', async () => {
    const { call, ptyHost, bridge } = setup()
    await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })
    await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    bridge.killAll()

    expect(ptyHost.sessions.every((session) => session.killed)).toBe(true)
  })

  it('should list the shell of each open terminal when a terminal has exited', async () => {
    // Arrange
    const { call, ptyHost, bridge } = setup()
    await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })
    await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    // Act
    ptyHost.sessions[0]?.emitExit({ code: 0, signal: null })

    // Assert
    expect(bridge.pids()).toEqual([ptyHost.sessions[1]?.pid])
  })
})

describe('registerHostBridge clipboard and window', () => {
  it('should read and write the clipboard through the port when the interface asks', async () => {
    const { call, clipboard } = setup()

    await call(hostChannels.clipboardWrite, 'novo')
    const text = await call(hostChannels.clipboardRead)

    expect(clipboard.text).toBe('novo')
    expect(text).toBe('novo')
  })

  it('should ask for the full height toggle when the interface requests it', () => {
    const { call, fullHeights } = setup()

    call(hostChannels.windowToggleFullHeight)

    expect(fullHeights()).toBe(1)
  })

  it('should pass a valid history query on when the interface lists past conversations', async () => {
    const { call, histories } = setup()

    const page = await call(hostChannels.historyList, {
      within: '/home/ana/acme',
      search: 'login',
      limit: 20,
    })

    expect(page).toEqual({ items: [], more: false })
    expect(histories).toEqual([{ within: '/home/ana/acme', search: 'login', limit: 20 }])
  })

  it('should refuse a history query when its folder is relative or its limit too large', async () => {
    const { call, histories } = setup()

    const relative = await call(hostChannels.historyList, { within: 'acme', search: '', limit: 20 })
    const large = await call(hostChannels.historyList, { search: '', limit: 1_000_000 })

    expect([relative, large]).toEqual([
      { items: [], more: false },
      { items: [], more: false },
    ])
    expect(histories).toEqual([])
  })

  it('should return the catalog projects when the interface lists projects', async () => {
    const { call } = setup()

    const projects = await call(hostChannels.projectsList)

    expect(projects).toEqual([{ name: 'alpha', path: '/p/alpha' }])
  })

  it('should answer the folder the user picked when the interface asks for the projects folder', async () => {
    const { call } = setup('/srv/acme/backend')

    const root = await call(hostChannels.projectsChooseRoot)

    expect(root).toBe('/srv/acme/backend')
  })

  it('should answer nothing when the user cancels the folder picker', async () => {
    const { call, warnings } = setup(undefined)

    const root = await call(hostChannels.projectsChooseRoot)

    expect(root).toBeUndefined()
    expect(warnings).toEqual([])
  })

  it.each([
    ['a relative path', 'acme'],
    ['a folder that does not exist', '/srv/missing'],
    ['a file', '/home/usuario/notes.md'],
    ['a path longer than the setting allows', `/srv/${'a'.repeat(1100)}`],
  ])('should refuse %s when the folder picker answers it', async (_case, path) => {
    const { call, warnings } = setup(path)

    const root = await call(hostChannels.projectsChooseRoot)

    expect(root).toBeUndefined()
    expect(warnings.map((warning) => warning.message)).toEqual(['chosen projects folder refused'])
  })

  it('should record the project as recently used when the interface touches it', () => {
    const { call, touched } = setup()

    call(hostChannels.projectsTouch, '/p/alpha')

    expect(touched).toEqual(['/p/alpha'])
  })

  it('should inspect the process of the session when the interface asks for it', async () => {
    const { call, ptyHost } = setup()
    const id = await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    const snapshot = await call(hostChannels.sessionInspect, id)

    expect(snapshot).toEqual({
      cwd: `/pid/${ptyHost.sessions[0]?.pid}`,
      process: 'zsh',
      activity: 'idle',
    })
  })

  it('should return nothing when the session does not exist', async () => {
    const { call } = setup()

    expect(await call(hostChannels.sessionInspect, 99)).toBeUndefined()
  })

  it('should return the light activity of the session when the interface asks for it', async () => {
    const { call, ptyHost } = setup()
    const id = await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    const info = await call(hostChannels.sessionActivity, id)

    expect(info).toEqual({
      cwd: `/pid/${ptyHost.sessions[0]?.pid}`,
      process: 'zsh',
      activity: 'idle',
    })
  })

  it('should pass a valid notification request to the notifier when the interface asks', () => {
    const { call, notified } = setup()

    call(hostChannels.notificationsShow, { title: 'Dev Cockpit', body: 'terminou', tabId: 'tab-2' })

    expect(notified).toEqual([{ title: 'Dev Cockpit', body: 'terminou', tabId: 'tab-2' }])
  })

  it('should ignore a malformed notification request when the payload is not valid', () => {
    const { call, notified } = setup()

    call(hostChannels.notificationsShow, { title: 42 })

    expect(notified).toEqual([])
  })

  it('should pass the mascot along when the notification carries a PNG', () => {
    const { call, notified } = setup()
    const icon = 'data:image/png;base64,iVBORw0KGgo='

    call(hostChannels.notificationsShow, { title: 'Dev Cockpit', body: 'b', tabId: 'tab-2', icon })

    expect(notified).toEqual([{ title: 'Dev Cockpit', body: 'b', tabId: 'tab-2', icon }])
  })

  it('should pass the wish for no system sound along when the notification is silent', () => {
    const { call, notified } = setup()

    call(hostChannels.notificationsShow, { title: 't', body: 'b', tabId: 'tab-2', silent: true })

    expect(notified).toEqual([{ title: 't', body: 'b', tabId: 'tab-2', silent: true }])
  })

  it.each([
    { kind: 'another type', icon: 'data:image/svg+xml;base64,PHN2Zz4=' },
    { kind: 'a file address', icon: 'file:///home/ana/acme.png' },
    { kind: 'an oversized image', icon: `data:image/png;base64,${'A'.repeat(300_000)}` },
  ])('should ignore the notification when its icon is $kind', ({ icon }) => {
    const { call, notified } = setup()

    call(hostChannels.notificationsShow, { title: 't', body: 'b', tabId: 'tab-2', icon })

    expect(notified).toEqual([])
  })

  it('should read the environment of the session when the interface asks for it', async () => {
    const { call, ptyHost } = setup()
    const id = await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    const status = await call(hostChannels.environmentInspect, id)

    expect(status).toEqual({ kind: 'ok', project: `p${ptyHost.sessions[0]?.pid}`, containers: [] })
  })

  it('should report none when the session does not exist and the environment is asked', async () => {
    const { call } = setup()

    expect(await call(hostChannels.environmentInspect, 99)).toEqual({ kind: 'none' })
  })

  it('should run a compose action for the session when the request is valid', async () => {
    const { call, ptyHost, acts } = setup()
    const id = await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })
    const request = { project: 'acme', action: { kind: 'restart', service: 'api' } }

    const result = await call(hostChannels.environmentAct, id, request)

    expect(result).toEqual({ ok: true, value: { kind: 'ok', project: 'acme', containers: [] } })
    expect(acts).toEqual([{ pid: ptyHost.sessions[0]?.pid, request }])
  })

  it.each([
    [
      'a service that reads as a flag',
      { project: 'acme', action: { kind: 'stop', service: '-v' } },
    ],
    ['an unknown action', { project: 'acme', action: { kind: 'rm', service: 'api' } }],
    ['a container action without a service', { project: 'acme', action: { kind: 'start' } }],
    ['no project', { action: { kind: 'up' } }],
    ['a text', 'down -v'],
  ])('should refuse the compose action when the request has %s', async (_name, request) => {
    const { call, acts, warnings } = setup()
    const id = await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    const result = (await call(hostChannels.environmentAct, id, request)) as Result<
      unknown,
      ErrorBody
    >

    expect(!result.ok && errorCodeOf(result.error)).toBe('DCK-IPC-003')
    expect(acts).toEqual([])
    expect(warnings.map((warning) => warning.message)).toEqual(['compose action refused'])
  })

  it('should refuse the compose action when the session does not exist', async () => {
    const { call, acts } = setup()

    const result = (await call(hostChannels.environmentAct, 99, {
      project: 'acme',
      action: { kind: 'up' },
    })) as Result<unknown, ErrorBody>

    expect(!result.ok && errorCodeOf(result.error)).toBe('DCK-IPC-003')
    expect(acts).toEqual([])
  })

  it('should keep the stderr in the log and send the window only the code when docker fails', async () => {
    const { call, actResult, warnings } = setup()
    actResult.current = fail(errorBody('DCK-DKR-001', 'down exit 1: Error response from daemon'))
    const id = await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    const result = (await call(hostChannels.environmentAct, id, {
      project: 'acme',
      action: { kind: 'down' },
    })) as Result<unknown, ErrorBody>

    expect(!result.ok && errorCodeOf(result.error)).toBe('DCK-DKR-001')
    expect(!result.ok && result.error.message).not.toContain('daemon')
    expect(warnings[0]?.context?.error).toContain('Error response from daemon')
  })

  it('should give every terminal its own id in the environment when it is created', async () => {
    const { call, ptyHost } = setup()

    const first = await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })
    const second = await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    expect(ptyHost.sessions[0]?.env.DCK_PTY_ID).toBe(String(first))
    expect(ptyHost.sessions[1]?.env.DCK_PTY_ID).toBe(String(second))
  })

  it("should give a new terminal the agents' variables as they are when it is created", async () => {
    // Arrange
    const { call, ptyHost, agentEnv } = setup()
    agentEnv.current = { CLAUDE_CODE_PLUGIN_DIRS: '/opt/dck/claude-code', DCK_PTY_ID: '999' }
    await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    // Act
    agentEnv.current = {}
    const second = await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    // Assert
    expect(ptyHost.sessions[0]?.env.CLAUDE_CODE_PLUGIN_DIRS).toBe('/opt/dck/claude-code')
    expect(ptyHost.sessions[0]?.env.DCK_PTY_ID).not.toBe('999')
    expect(ptyHost.sessions[1]?.env).toEqual({ DCK_PTY_ID: String(second) })
  })

  it('should give the terminal a token and read a report signed with it when resuming is on', async () => {
    // Arrange: Codex's report of its conversation, signed as it signs it
    const { call, ptyHost, resumeOn } = setup()
    resumeOn.current = true
    const id = await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })
    const conversation = '019b2a3c-4d5e-7f60-8a1b-2c3d4e5f6a7b'
    const argv = ['/opt/codex/bin/codex', 'resume', conversation]
      .map((word) => Buffer.from(word).toString('base64'))
      .join(',')
    const body = `pid=4242:time=${RESUME_NOW}:argv=${argv}`
    const mac = createHash('sha256').update(`${body}:${RESUME_TOKEN}`).digest('hex')

    // Act
    const read = await call(hostChannels.ptyResume, id, `${body}:mac=${mac}`)
    const forged = await call(hostChannels.ptyResume, id, `${body}:mac=${'0'.repeat(64)}`)
    const wrong = await call(hostChannels.ptyResume, String(id), `${body}:mac=${mac}`)

    // Assert
    expect(ptyHost.sessions[0]?.env.OSC7577_TOKEN).toBe(RESUME_TOKEN)
    expect(read).toEqual({
      kind: 'conversation',
      conversation: { agent: 'codex', id: conversation },
    })
    expect([forged, wrong]).toEqual([undefined, undefined])
  })

  it('should give the terminal no token when resuming is off', async () => {
    const { call, ptyHost } = setup()

    await call(hostChannels.ptyCreate, { cols: 80, rows: 24 })

    expect(ptyHost.sessions[0]?.env.OSC7577_TOKEN).toBeUndefined()
  })

  it('should return the new favorite state when the interface toggles a project', async () => {
    const { call } = setup()

    expect(await call(hostChannels.projectsToggleFavorite, '/p/alpha')).toBe(true)
    expect(await call(hostChannels.projectsToggleFavorite, '/p/pinned')).toBe(false)
  })

  it('should return the current settings when the interface asks for them', async () => {
    const { call } = setup()

    expect(await call(hostChannels.settingsGet)).toMatchObject({ fresh: true, locked: [] })
  })

  it('should pass the patch to the store and return the result when the interface updates settings', async () => {
    const { call } = setup()

    const result = (await call(hostChannels.settingsUpdate, { theme: 'light' })) as {
      settings: { theme: string }
    }

    expect(result.settings.theme).toBe('light')
  })

  it('should return the one settings file and its folder whatever the interface passes when it asks to open it', async () => {
    // Arrange
    const { call, settingsFileOpens } = setup()

    // Act
    const opened = await call(hostChannels.settingsOpenFile, '/etc/passwd')

    // Assert
    expect(opened).toEqual({
      path: '/home/usuario/.config/dck/settings.json',
      folder: '/home/usuario/.config/dck',
    })
    expect(settingsFileOpens()).toBe(1)
  })

  it('should return nothing when the host could not write the settings file to open', async () => {
    // Arrange
    const { call, setSettingsLocation } = setup()
    setSettingsLocation(undefined)

    // Act
    const opened = await call(hostChannels.settingsOpenFile)

    // Assert
    expect(opened).toBeUndefined()
  })

  it('should refuse a settings file location that is not two absolute paths when the host answers one', async () => {
    // Arrange
    const { call, setSettingsLocation, warnings } = setup()
    setSettingsLocation({ path: 'settings.json', folder: '.' })

    // Act
    const opened = await call(hostChannels.settingsOpenFile)

    // Assert
    expect(opened).toBeUndefined()
    expect(warnings.map((warning) => warning.message)).toEqual(['settings file location refused'])
  })

  it('should write a checked theme and return its location when the interface creates one', async () => {
    // Arrange
    const { call, createdThemes } = setup()
    const theme = {
      name: 'Dusk',
      type: 'dark',
      colors: { bg: '#101418' },
      terminal: {},
      syntax: {},
    }

    // Act
    const created = await call(hostChannels.themesCreate, theme)

    // Assert
    expect(created).toEqual({
      path: '/home/usuario/.config/dck/themes/dusk.json',
      folder: '/home/usuario/.config/dck/themes',
    })
    expect(createdThemes).toEqual([theme])
  })

  it('should write nothing when the interface creates a theme with a value that is not a color', async () => {
    // Arrange
    const { call, createdThemes, warnings } = setup()

    // Act
    const created = await call(hostChannels.themesCreate, {
      name: 'Dusk',
      type: 'dark',
      colors: { bg: 'url(https://example.com)' },
      terminal: {},
      syntax: {},
    })

    // Assert
    expect(created).toBeUndefined()
    expect(createdThemes).toEqual([])
    expect(warnings.map((warning) => warning.message)).toEqual(['theme to create refused'])
  })

  it('should refuse a patch that is not an object when the interface updates settings', () => {
    const { call } = setup()

    expect(() => call(hostChannels.settingsUpdate, 'oops')).toThrow()
  })

  it('should toggle the autostart and report the new state when the interface sets it', async () => {
    const { call } = setup()

    expect(await call(hostChannels.autostartSet, true)).toBe(true)
    expect(await call(hostChannels.autostartGet)).toBe(true)
    expect(await call(hostChannels.autostartSet, false)).toBe(false)
  })
})

describe('registerHostBridge connections', () => {
  it('should forward the connector, the address and the trimmed token when the request is valid', async () => {
    const { call, connects } = setup()

    await call(hostChannels.connectionsConnect, {
      id: 'gitlab',
      fields: { url: 'https://gl.test' },
      token: ' glpat-x ',
    })

    expect(connects).toEqual([
      { id: 'gitlab', fields: { url: 'https://gl.test' }, token: 'glpat-x' },
    ])
  })

  it.each([
    ['no token', { id: 'gitlab', fields: { url: 'https://gl.test' }, token: '  ' }],
    ['a payload that is not an object', 'glpat-x'],
    [
      'a token that is too long',
      { id: 'gitlab', fields: { url: 'https://gl.test' }, token: 'x'.repeat(513) },
    ],
    ['no connector', { fields: { url: 'https://gl.test' }, token: 'glpat-x' }],
    ['the address outside the fields', { id: 'gitlab', url: 'https://gl.test', token: 'glpat-x' }],
  ])('should refuse the request without connecting when it has %s', async (_label, payload) => {
    const { call, connects } = setup()

    const status = await call(hostChannels.connectionsConnect, payload)

    expect(status).toEqual({ kind: 'error', url: undefined, code: 'DCK-IPC-003' })
    expect(connects).toEqual([])
  })

  it('should list the enabled connectors when asked', async () => {
    const { call } = setup()

    expect(await call(hostChannels.connectionsList)).toEqual([GITLAB_CONNECTOR])
  })

  it('should list the disabled connectors when asked', async () => {
    const { call, disableConnectors } = setup()
    disableConnectors()

    expect(await call(hostChannels.connectionsDisabled)).toEqual([
      { extension: 'dck.gitlab', id: 'gitlab', name: 'GitLab' },
    ])
  })

  it('should answer none when the status asks for an id that is not text', async () => {
    const { call } = setup()

    expect(await call(hostChannels.connectionsStatus, 42)).toEqual({ kind: 'none' })
  })
})

describe('registerHostBridge views', () => {
  it('should return the snapshot of the view when the view is valid', async () => {
    const { call } = setup()

    expect(await call(hostChannels.viewsSnapshot, 'review')).toMatchObject({ view: 'review' })
  })

  it('should forward the view and the age limit when refreshing', async () => {
    const { call, viewRefreshes } = setup()

    await call(hostChannels.viewsRefresh, { view: 'mine', maxAgeMs: 30_000 })

    expect(viewRefreshes).toEqual([{ view: 'mine', maxAgeMs: 30_000 }])
  })

  it.each([
    ['an unknown view', { view: 'other' }],
    ['a negative age', { view: 'review', maxAgeMs: -5 }],
    ['not an object', 'review'],
  ])('should ignore the refresh when the request has %s', async (_label, payload) => {
    const { call, viewRefreshes } = setup()

    expect(await call(hostChannels.viewsRefresh, payload)).toBeUndefined()
    expect(viewRefreshes).toEqual([])
  })

  it('should not ask the daemon when the view belongs to a disabled connector', async () => {
    const { call, viewRefreshes, disableConnectors } = setup()
    disableConnectors()

    expect(await call(hostChannels.viewsSnapshot, 'review')).toBeUndefined()
    expect(await call(hostChannels.viewsRefresh, { view: 'review' })).toBeUndefined()
    expect(viewRefreshes).toEqual([])
  })
})

describe('registerHostBridge external', () => {
  it('should open the address when it belongs to a connected account', () => {
    const { call, opened } = setup()

    call(hostChannels.externalOpen, 'https://gl.test/g/p/-/merge_requests/5')

    expect(opened).toEqual(['https://gl.test/g/p/-/merge_requests/5'])
  })

  it.each([
    ['another host', 'https://evil.test/g/p'],
    ['a look alike host', 'https://gl.test.evil.test/x'],
    ['another protocol', 'file:///etc/passwd'],
    ['a plain http downgrade', 'http://gl.test/x'],
    ['text that is not an address', 'nada'],
    ['a value that is not text', 42],
  ])('should refuse to open %s when it is not the connected origin', (_label, url) => {
    const { call, opened } = setup()

    call(hostChannels.externalOpen, url)

    expect(opened).toEqual([])
  })
})

describe('registerHostBridge terminal links', () => {
  it.each([
    ['an https address', 'https://example.com/docs?q=1#top', 'https://example.com/docs?q=1#top'],
    ['an http address', 'http://localhost:5173/', 'http://localhost:5173/'],
    ['an address on any host', 'https://evil.test/x', 'https://evil.test/x'],
  ])('should open %s when the terminal asks to open a link', (_label, url, expected) => {
    const { call, opened } = setup()

    call(hostChannels.externalOpenLink, url)

    expect(opened).toEqual([expected])
  })

  it.each([
    ['a file address', 'file:///etc/passwd', 'file:'],
    ['a script address', 'javascript:alert(1)', 'javascript:'],
    ['a data address', 'data:text/html,<b>x</b>', 'data:'],
    ['a user and password', 'https://ana:secret@example.com/', 'https:'],
    ['only a user', 'https://ana@example.com/', 'https:'],
    ['an address that is too long', `https://example.com/${'a'.repeat(2048)}`, 'https:'],
    ['text that is not an address', 'nada', 'invalid'],
    ['a value that is not text', 42, 'invalid'],
  ])('should refuse and log only the scheme when the link has %s', (_label, url, scheme) => {
    const { call, opened, warnings } = setup()

    call(hostChannels.externalOpenLink, url)

    expect(opened).toEqual([])
    expect(warnings).toEqual([{ message: 'terminal link refused', context: { scheme } }])
  })

  it('should keep the GitLab only rule when the old channel gets any other address', () => {
    const { call, opened } = setup()

    call(hostChannels.externalOpen, 'https://example.com/docs')

    expect(opened).toEqual([])
  })
})

describe('registerHostBridge terminal paths', () => {
  const resolve = (call: (channel: string, ...args: unknown[]) => unknown, request: unknown) =>
    call(hostChannels.pathsResolve, request)

  it('should resolve each path against the base and the home folder when the request is valid', async () => {
    const { call } = setup()

    const resolved = await resolve(call, {
      base: '/srv/acme/backend',
      paths: [
        'src/app.ts',
        './src',
        '../backend/src/app.ts',
        '/home/usuario/notes.md',
        '~/notes.md',
      ],
    })

    expect(resolved).toEqual([
      { path: '/srv/acme/backend/src/app.ts', kind: 'file' },
      { path: '/srv/acme/backend/src', kind: 'dir' },
      { path: '/srv/acme/backend/src/app.ts', kind: 'file' },
      { path: '/home/usuario/notes.md', kind: 'file' },
      { path: '/home/usuario/notes.md', kind: 'file' },
    ])
  })

  it('should report a path as missing when it is not on disk', async () => {
    const { call } = setup()

    const resolved = await resolve(call, { base: '/srv/acme/backend', paths: ['src/gone.ts'] })

    expect(resolved).toEqual([{ path: '/srv/acme/backend/src/gone.ts', kind: 'missing' }])
  })

  it('should report a relative path as missing when the tab directory is unknown', async () => {
    const { call } = setup()

    const resolved = await resolve(call, { paths: ['src/app.ts', '/srv/acme/backend'] })

    expect(resolved).toEqual([
      { path: 'src/app.ts', kind: 'missing' },
      { path: '/srv/acme/backend', kind: 'dir' },
    ])
  })

  it.each([
    ['too many paths', { base: '/srv/acme/backend', paths: Array(51).fill('src/app.ts') }],
    ['a path that is too long', { base: '/srv/acme/backend', paths: [`a/${'b'.repeat(1024)}`] }],
    ['a relative base', { base: 'acme/backend', paths: ['src/app.ts'] }],
    ['a NUL in a path', { base: '/srv/acme/backend', paths: ['src/app.ts\0x'] }],
    ['an empty path', { base: '/srv/acme/backend', paths: [''] }],
    ['paths that are not text', { base: '/srv/acme/backend', paths: [42] }],
    ['a payload that is not an object', 'src/app.ts'],
  ])('should resolve nothing and log the kind when the request has %s', async (_label, request) => {
    const { call, warnings } = setup()

    const resolved = await resolve(call, request)

    expect(resolved).toEqual([])
    expect(warnings).toEqual([
      { message: 'terminal path request refused', context: { kind: 'resolve' } },
    ])
  })

  it('should open a plain file with the default app when the terminal asks to open it', async () => {
    const { call, openedPaths, shownPaths } = setup()

    await call(hostChannels.pathsOpenFile, '/srv/acme/backend/src/app.ts')

    expect(openedPaths).toEqual(['/srv/acme/backend/src/app.ts'])
    expect(shownPaths).toEqual([])
  })

  it.each([
    ['it has the execute bit', '/srv/acme/backend/build'],
    ['only its group may run it', '/srv/acme/backend/only-group-runs'],
    ['it is a desktop launcher', '/srv/acme/backend/launcher.desktop'],
    ['it is an AppImage', '/srv/acme/backend/Tool.AppImage'],
    ['it is a shell script', '/srv/acme/backend/deploy.sh'],
    ['its link points at a launcher', '/srv/acme/backend/README.txt'],
  ])('should only show the file in its folder when %s', async (_label, path) => {
    const { call, openedPaths, shownPaths } = setup()

    await call(hostChannels.pathsOpenFile, path)

    expect(openedPaths).toEqual([])
    expect(shownPaths).toEqual([path])
  })

  it('should open the folder in the file manager when the terminal asks to', async () => {
    const { call, openedPaths } = setup()

    await call(hostChannels.pathsOpenFolder, '/srv/acme/backend/src')

    expect(openedPaths).toEqual(['/srv/acme/backend/src'])
  })

  it('should only show an application bundle in its folder when it is a folder', async () => {
    const { call, openedPaths, shownPaths } = setup()

    await call(hostChannels.pathsOpenFolder, '/srv/acme/backend/Bundle.app')

    expect(openedPaths).toEqual([])
    expect(shownPaths).toEqual(['/srv/acme/backend/Bundle.app'])
  })

  it.each([
    ['a folder as a file', hostChannels.pathsOpenFile, '/srv/acme/backend/src', 'file', 'dir'],
    [
      'a file as a folder',
      hostChannels.pathsOpenFolder,
      '/srv/acme/backend/src/app.ts',
      'dir',
      'file',
    ],
    ['a missing file', hostChannels.pathsOpenFile, '/srv/acme/backend/gone.ts', 'file', 'missing'],
  ])(
    'should refuse and log only the kinds when asked to open %s',
    async (_label, channel, path, expected, kind) => {
      const { call, openedPaths, shownPaths, warnings } = setup()

      await call(channel, path)

      expect([...openedPaths, ...shownPaths]).toEqual([])
      expect(warnings).toEqual([{ message: 'terminal path refused', context: { expected, kind } }])
    },
  )

  it.each([
    ['a relative path', 'src/app.ts'],
    ['a value that is not text', 42],
    ['a path that is too long', `/srv/${'a'.repeat(4096)}`],
  ])('should refuse to open %s without logging it', async (_label, path) => {
    const { call, openedPaths, shownPaths, warnings } = setup()

    await call(hostChannels.pathsOpenFile, path)
    await call(hostChannels.pathsOpenFolder, path)

    expect([...openedPaths, ...shownPaths]).toEqual([])
    expect(warnings).toEqual([
      { message: 'terminal path request refused', context: { kind: 'file' } },
      { message: 'terminal path request refused', context: { kind: 'dir' } },
    ])
  })
})

describe('registerHostBridge review', () => {
  const request = (cwd: unknown, extra: Record<string, unknown> = {}) => ({
    cwd,
    scope: 'uncommitted',
    ignoreWhitespace: false,
    ...extra,
  })

  it('should read the diff of the folder when it is an absolute folder that exists', async () => {
    const { call, diffRequests } = setup()

    const result = await call(hostChannels.reviewDiff, request('/srv/acme/backend/src'))
    await call(hostChannels.reviewDiff, request('/srv/acme/backend', { base: 'origin/develop' }))

    expect(result).toMatchObject({ ok: true, value: { kind: 'ok' } })
    expect(diffRequests).toEqual([
      request('/srv/acme/backend/src'),
      request('/srv/acme/backend', { base: 'origin/develop' }),
    ])
  })

  it.each([
    ['a relative folder', request('acme/backend')],
    ['a folder that does not exist', request('/srv/acme/gone')],
    ['a file instead of a folder', request('/srv/acme/backend/src/app.ts')],
    ['a NUL in the folder', request('/srv/acme/backend\0')],
    ['an unknown scope', request('/srv/acme/backend', { scope: 'stash' })],
    ['a base that reads as an option', request('/srv/acme/backend', { base: '--output=/tmp/x' })],
    ['a base that is a range', request('/srv/acme/backend', { base: 'main..HEAD' })],
    ['a payload that is not an object', '/srv/acme/backend'],
  ])('should refuse the request without running git when it has %s', async (_label, payload) => {
    const { call, diffRequests, warnings } = setup()

    const result = await call(hostChannels.reviewDiff, payload)

    expect(result).toMatchObject({ ok: false, error: { data: { code: 'DCK-IPC-003' } } })
    expect(diffRequests).toEqual([])
    expect(warnings).toEqual([{ message: 'review request refused', context: { kind: 'diff' } }])
  })

  it('should read a file only from a root a diff answered with', async () => {
    const { call, fileReads } = setup()

    const before = await call(hostChannels.reviewFile, { root: '/srv/acme/backend', path: 'a.ts' })
    await call(hostChannels.reviewDiff, request('/srv/acme/backend'))
    const after = await call(hostChannels.reviewFile, { root: '/srv/acme/backend', path: 'a.ts' })

    expect(before).toMatchObject({ ok: false })
    expect(after).toEqual({ ok: true, value: ['one'] })
    expect(fileReads).toEqual(['/srv/acme/backend|a.ts'])
  })

  it('should read an untracked file only from a root a diff answered with and a relative path', async () => {
    // Arrange
    const { call, fileReads, warnings } = setup()
    const file = { root: '/srv/acme/backend', path: 'libs/lib/new.txt', ignoreWhitespace: true }

    // Act
    const before = await call(hostChannels.reviewUntracked, file)
    await call(hostChannels.reviewDiff, request('/srv/acme/backend'))
    const absolute = await call(hostChannels.reviewUntracked, { ...file, path: '/etc/passwd' })
    await call(hostChannels.reviewUntracked, file)

    // Assert
    expect(before).toMatchObject({ ok: false, error: { data: { code: 'DCK-IPC-003' } } })
    expect(absolute).toMatchObject({ ok: false, error: { data: { code: 'DCK-IPC-003' } } })
    expect(fileReads).toEqual(['/srv/acme/backend|libs/lib/new.txt|w'])
    expect(warnings).toHaveLength(2)
  })

  it('should refuse an absolute file path even inside a known root', async () => {
    const { call, fileReads } = setup()
    await call(hostChannels.reviewDiff, request('/srv/acme/backend'))

    const result = await call(hostChannels.reviewFile, {
      root: '/srv/acme/backend',
      path: '/etc/passwd',
    })

    expect(result).toMatchObject({ ok: false })
    expect(fileReads).toEqual([])
  })

  it('should save the comments only beside a root a diff answered with', async () => {
    // Arrange
    const { call, savedNotes, warnings } = setup()
    const notes = { root: '/srv/acme/backend', markdown: '# Review comments\n' }

    // Act
    const before = await call(hostChannels.reviewNotes, notes)
    await call(hostChannels.reviewDiff, request('/srv/acme/backend'))
    const after = await call(hostChannels.reviewNotes, notes)

    // Assert
    expect(before).toMatchObject({ ok: false, error: { data: { code: 'DCK-IPC-003' } } })
    expect(after).toEqual({
      ok: true,
      value: '/srv/acme/backend/.git/dck/review-20261117-143000.md',
    })
    expect(savedNotes).toEqual(['/srv/acme/backend|# Review comments\n'])
    expect(warnings).toEqual([{ message: 'review request refused', context: { kind: 'notes' } }])
  })

  it.each([
    ['a relative root', { root: 'srv/acme/backend', markdown: 'x' }],
    ['no text', { root: '/srv/acme/backend' }],
    [
      'a text over a megabyte',
      { root: '/srv/acme/backend', markdown: 'x'.repeat(1024 * 1024 + 1) },
    ],
    ['a payload that is not an object', '/srv/acme/backend'],
  ])('should refuse to save the comments when the request has %s', async (_label, payload) => {
    const { call, savedNotes } = setup()
    await call(hostChannels.reviewDiff, request('/srv/acme/backend'))

    const result = await call(hostChannels.reviewNotes, payload)

    expect(result).toMatchObject({ ok: false, error: { data: { code: 'DCK-IPC-003' } } })
    expect(savedNotes).toEqual([])
  })

  it('should give the fingerprint of an existing folder and nothing for a path it refuses', async () => {
    // Arrange
    const { call } = setup()

    // Act
    const answers = [
      await call(hostChannels.reviewFingerprint, '/srv/acme/backend'),
      await call(hostChannels.reviewFingerprint, 'srv/acme'),
      await call(hostChannels.reviewFingerprint, 42),
    ]

    // Assert
    expect(answers).toEqual(['print of /srv/acme/backend', undefined, undefined])
  })

  it('should give the repository root of an existing folder and nothing for a path it refuses', async () => {
    // Arrange
    const { call } = setup()

    // Act
    const answers = [
      await call(hostChannels.reviewRoot, '/srv/acme/backend'),
      await call(hostChannels.reviewRoot, '/srv/acme/missing'),
      await call(hostChannels.reviewRoot, 'srv/acme'),
    ]

    // Assert
    expect(answers).toEqual(['root of /srv/acme/backend', undefined, undefined])
  })
})

describe('registerHostBridge saved tabs', () => {
  it('should give back the tabs it was asked to keep', async () => {
    // Arrange
    const { call } = setup()
    const tabs = { tabs: [{ cwd: '/srv/acme/backend', name: 'api' }, {}], active: 1 }

    // Act
    call(hostChannels.tabsSave, tabs)

    // Assert
    expect(await call(hostChannels.tabsSaved)).toEqual(tabs)
  })

  it('should refuse tabs that do not match the shape and keep what it had', async () => {
    const { call, warnings } = setup()
    call(hostChannels.tabsSave, { tabs: [{ name: 'api' }], active: 0 })

    call(hostChannels.tabsSave, { tabs: [{ name: '' }], active: -1 })

    expect(await call(hostChannels.tabsSaved)).toEqual({ tabs: [{ name: 'api' }], active: 0 })
    expect(warnings.map((warning) => warning.message)).toContain('tabs to save refused')
  })
})

describe('registerHostBridge window resize', () => {
  it('should resize to a whole height in pixels and answer the fraction it takes', () => {
    // Arrange
    const { call, resizes } = setup()

    // Act
    const ratio = call(hostChannels.windowResize, 600)

    // Assert
    expect(ratio).toBe(0.6)
    expect(resizes).toEqual([600])
  })

  it.each([['600'], [-5], [0.5], [1e9]])(
    'should refuse the height %s when it is not a window height',
    (height) => {
      // Arrange
      const { call, resizes } = setup()

      // Act
      const ratio = call(hostChannels.windowResize, height)

      // Assert
      expect(ratio).toBeUndefined()
      expect(resizes).toEqual([])
    },
  )

  it('should keep the drag only when the window says true', () => {
    // Arrange
    const { call, resizeEnds } = setup()

    // Act
    call(hostChannels.windowResizeEnd, true)
    call(hostChannels.windowResizeEnd, 'yes')

    // Assert
    expect(resizeEnds).toEqual([true, false])
  })
})
