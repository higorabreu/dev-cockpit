import {
  AGENT_COMMANDS,
  type AgentEvent,
  absolutePath,
  activateTab,
  activateTabAt,
  type ComposeStatus,
  closeOtherTabs,
  closeTab,
  conversationAfter,
  createAttentionTracker,
  createLiveTranslator,
  createSoundGate,
  defaultSettings,
  duplicateLabel,
  emptyTabs,
  errorBody,
  fail,
  folderName,
  type HelmetColor,
  type HostApi,
  helmetColors,
  holdsMiddleButton,
  isHelmetColor,
  localeFor,
  type MenuCategory,
  mascotState,
  nextHelmet,
  noSystemFonts,
  notificationText,
  openTab,
  type PastConversation,
  type ProgramStatus,
  type Project,
  paintTab,
  preferredAgent,
  projectTabLabel,
  recentEntries,
  relativePath,
  renameTab,
  reorderTabs,
  resumeCommand,
  reviewBaseFor,
  reviewBasePatch,
  type SavedConversation,
  type SavedTabs,
  type SessionSnapshot,
  type SystemFontsInfo,
  sameSavedTabs,
  shortPath,
  stepFontSize,
  stepOpacity,
  stepTab,
  storedAccount,
  type TabResume,
  type TabsState,
  tabsToSave,
  ticketLink,
  wantsNotification,
  wornHelmets,
} from '@dck/core'
import { tokens } from '@dck/design'
import { createFileRanker, startRankWorker } from './file-search/file-ranker.ts'
import { createFileSearch } from './file-search/file-search.ts'
import { fileMenu } from './files/file-menu.ts'
import { createFileTabs, type LeaveAnswer } from './files/file-tabs.ts'
import { createHoldMenuController } from './hold-menu/hold-menu-controller.ts'
import { setFullHeight } from './kit/layout-mode.ts'
import { showRailDot } from './kit/rail-dot.ts'
import { translateStatic } from './kit/static-text.ts'
import { setTipRegion } from './kit/tooltip.ts'
import { createMascotIcons, drawPng } from './mascot/mascot-icon.ts'
import { createEnvironmentSection } from './panel/environment-section.ts'
import { displayPath } from './panel/format.ts'
import { createGitSection } from './panel/git-section.ts'
import { createHistorySection } from './panel/history-section.ts'
import { createPanel } from './panel/panel.ts'
import { createSessionsSection } from './panel/sessions-section.ts'
import { createSplitPreferences } from './panes/split-preferences.ts'
import { createTabView, type TabView } from './panes/tab-view.ts'
import { createPeek } from './peek/peek.ts'
import { createRecentNotice } from './peek/recent-notice.ts'
import { applyAppearance, loadFont, terminalLook } from './platform/appearance.ts'
import { inputGate } from './platform/input-gate.ts'
import type { Keymap, TabTarget } from './platform/keymap.ts'
import { bindShortcuts } from './platform/shortcuts.ts'
import { applyTheme, terminalTheme, themeFor, watchSystemTheme } from './platform/theme.ts'
import { createProjectSearch } from './projects/project-search.ts'
import { createRootChooser } from './projects/root-chooser.ts'
import { createQuitCard } from './quit/quit-card.ts'
import { createReviewTabs } from './review/review-tabs.ts'
import { applyOpacity } from './settings/preferences.ts'
import type { SettingsClient } from './settings/settings-client.ts'
import { autoSaveOf, createSettingsFileTab } from './settings/settings-file-tab.ts'
import { createSettingsView } from './settings/settings-view.ts'
import { createChimePlayer } from './sound/chime.ts'
import { createSubagentTabs } from './subagents/subagent-tabs.ts'
import { createSubagentView } from './subagents/subagent-view.ts'
import { createNotice } from './tabs/notice.ts'
import { createSessionWatcher } from './tabs/sessions-watcher.ts'
import { createTabBar } from './tabs/tab-bar.ts'
import { createTabList } from './tabs/tab-list.ts'
import { createTabMenu, type MenuAction, type MenuSwatches } from './tabs/tab-menu.ts'
import { type FilePlace, filePathHint, folderPathHint, pathRoute } from './terminal/path-open.ts'
import { createTerminalSession, type TerminalSession } from './terminal/terminal-session.ts'
import { findTexts } from './terminal-search/find-texts.ts'
import { activeTheme } from './themes/theme-catalog.ts'
import type { ThemesClient } from './themes/themes-client.ts'
import { createUpdateNotice } from './updates/update-notice.ts'
import { createSeenMarks } from './views/seen-marks.ts'
import { createViewsView } from './views/views-view.ts'
import { createResizeEdge } from './window/resize-edge.ts'

export interface AppElements {
  readonly app: HTMLElement
  readonly bar: HTMLElement
  readonly tabs: HTMLElement
  readonly tabsNew: HTMLElement
  readonly tabsAll: HTMLElement
  readonly tabList: HTMLElement
  readonly panelToggle: HTMLElement
  readonly host: HTMLElement
  readonly main: HTMLElement
  readonly dock: HTMLElement
  readonly panel: HTMLElement
  readonly rail: HTMLElement
  readonly settingsButton: HTMLElement
  readonly viewsButton: HTMLElement
  readonly split: HTMLElement
  // The window's bottom edge, dragged to change its height, and the percent it shows meanwhile
  readonly edge: HTMLElement
  readonly edgeSize: HTMLElement
  readonly notice: HTMLElement
  readonly menu: HTMLElement
  readonly quit: HTMLElement
  readonly scrim: HTMLElement
  readonly card: HTMLElement
  readonly hint: HTMLElement
  readonly search: HTMLElement
  readonly searchInput: HTMLInputElement
  readonly searchResults: HTMLElement
  readonly searchHint: HTMLElement
  readonly files: HTMLElement
  readonly filesInput: HTMLInputElement
  readonly filesResults: HTMLElement
  readonly filesHint: HTMLElement
  readonly views: HTMLElement
  readonly settings: HTMLElement
  readonly settingsBody: HTMLElement
}

// A burst of changes, such as several tabs opening, is written once
const SAVE_TABS_MS = 600

interface OpenOptions {
  readonly cwd?: string
  readonly label?: string
  readonly project?: string
  readonly helmet?: HelmetColor
}

const PROJECT_PREFIX = 'open-project:'

export async function startApp(
  elements: AppElements,
  api: HostApi,
  settings: SettingsClient,
  keymap: Keymap,
  themes: ThemesClient,
) {
  const { bar, host } = elements
  const sessions = new Map<string, TerminalSession>()
  // Each tab's panes: its terminal and, when open, the review beside or below it
  const tabViews = new Map<string, TabView>()
  const split = createSplitPreferences({
    current: () => settings.current(),
    update: (patch) => void settings.update(patch),
    after(milliseconds, task) {
      const timer = setTimeout(task, milliseconds)
      return () => clearTimeout(timer)
    },
  })
  // The project each tab opened for, by tab: a project can be open in several tabs
  const projectTabs = new Map<string, string>()
  const i18n = createLiveTranslator(localeFor(settings.current().language, navigator.languages))
  translateStatic(i18n)
  const nativeMiddlePaste = navigator.platform.startsWith('Linux')
  // The hold menu's key or mouse button, read at each use: Settings can change it while the window is open
  const holdTrigger = () => settings.current().shortcuts.holdTrigger ?? keymap.holdTrigger
  const notice = createNotice(elements.notice, i18n, elements.tabs)
  const updateNotice = createUpdateNotice({
    notice,
    i18n,
    updates: api.updates,
    agentTabs: () => state.tabs.filter((tab) => watcher.get(tab.id)?.activity === 'agent').length,
    saveTabs: () => saveTabsNow(),
    // The window shows already: the user pressed Restart in it
    beforeRestart: () =>
      fileTabs.beforeQuit({
        asking: () => undefined,
        reveal: (tabId) => update(activateTab(state, tabId)),
      }),
    done: () => focusActive(),
    openMenu(actions, anchor, caption) {
      // Off the bar on the terminal's side, its right edge on the icon's
      const right = anchor.getBoundingClientRect().right
      const box = bar.getBoundingClientRect()
      const above = !document.body.classList.contains('full')
      return menu.open(
        actions,
        right,
        above ? box.top : box.bottom,
        above,
        // Closed with Esc or a click elsewhere, the focus goes back to the icon as it is drawn now
        () => elements.notice.querySelector<HTMLElement>('.notice-icon')?.focus(),
        caption === undefined ? { align: 'end' } : { align: 'end', caption },
      )
    },
  })
  const menu = createTabMenu(elements.menu)
  // Before the cockpit's keys are bound: while it asks, they stay quiet
  const quitCard = createQuitCard(elements.quit, {
    i18n,
    quitKey: keymap.commandLabel('q'),
    answer: (quit) => api.quit.answer(quit),
    closeOthers: () => menu.close(),
    done: () => focusActive(),
  })
  let state: TabsState = emptyTabs
  // The mode (dark or light, by the setting or the desktop) and the theme the settings give it
  let mode = themeFor(settings.current().theme)
  let theme = activeTheme(themes.catalog(), settings.current(), mode)
  let counter = 0
  applyTheme(theme.type, theme.tokens)
  applyOpacity(settings.current().opacity)
  let projects: readonly Project[] = []

  const refreshProjects = () =>
    api.projects.list().then((found) => {
      projects = found
    })

  const rootChooser = createRootChooser({ pick: () => api.projects.chooseRoot(), settings })
  const search = createProjectSearch(
    {
      overlay: elements.search,
      input: elements.searchInput,
      results: elements.searchResults,
      hint: elements.searchHint,
    },
    {
      onPick: (path) => openProject(path),
      onClose: () => focusActive(),
      onToggleFavorite: (path) => void toggleFavorite(path),
      onChooseRoot: () => void chooseProjectsRoot(),
      t: i18n.t,
      keymap,
    },
  )

  const searchEntries = () =>
    projects.map((project) => ({
      path: project.path,
      label: projectLabel(project),
      location: displayPath(project.path),
      favorite: project.favorite === true,
    }))

  // A picked file opens over the active tab, which keeps it in its recent list
  function openPickedFile(root: string, path: string) {
    const id = state.activeId
    if (id !== undefined) void fileTabs.openFile(id, absolutePath(root, path))
  }

  const fileSearch = createFileSearch(
    {
      overlay: elements.files,
      input: elements.filesInput,
      results: elements.filesResults,
      hint: elements.filesHint,
    },
    {
      list: (cwd) => api.fileSearch.list(cwd),
      others: (root) => api.fileSearch.others(root),
      expand: (root, folder) => api.fileSearch.expand(root, folder),
      ranker: createFileRanker(startRankWorker),
      onPick: openPickedFile,
      onClose: () => focusActive(),
      i18n,
      keymap,
    },
  )

  // The tab's folder as the shell has it now: the user may have just run cd
  async function tabFolder(): Promise<string | undefined> {
    const id = state.activeId
    if (id === undefined) return undefined
    const ptyId = sessions.get(id)?.ptyId
    const fresh = ptyId === undefined ? undefined : await api.session.activity(ptyId)
    return fresh?.cwd ?? watcher.get(id)?.cwd
  }

  // The same key again, with the search open, widens it to the files git ignores
  function searchFiles() {
    if (fileSearch.isOpen()) return fileSearch.toggleWiden()
    if (search.isOpen()) search.close()
    const recent = state.activeId === undefined ? [] : fileTabs.recent(state.activeId)
    void fileSearch.open(tabFolder(), (root) =>
      recent.flatMap((file) => relativePath(root, file) ?? []),
    )
  }

  function searchProjects() {
    fileSearch.close()
    if (rootChooser.needed()) search.askForRoot()
    else void refreshProjects().then(() => search.open(searchEntries()))
  }

  // Saved, the search goes on with the new folder; cancelled, it keeps asking
  async function chooseProjectsRoot() {
    if (await rootChooser.choose()) searchProjects()
    else search.askForRoot()
  }

  async function toggleFavorite(path: string) {
    await api.projects.toggleFavorite(path)
    await refreshProjects()
    search.update(searchEntries())
  }

  // The engine is built only while a tone plays: a window with no audio plays none
  const chimes = createChimePlayer(() =>
    typeof AudioContext === 'undefined' ? undefined : new AudioContext(),
  )
  const settingsView = createSettingsView(
    { overlay: elements.settings, body: elements.settingsBody },
    {
      settings,
      api,
      i18n,
      onClose: () => focusActive(),
      openFile: () => settingsFile.open(),
      themes,
      openThemeFile: (location, name) => settingsFile.openAt(location, name),
      previewOpacity: applyOpacity,
      previewChime: (chime) => chimes.play(chime),
      keymap,
      previewKey: () => previewHeld,
    },
  )

  const viewsView = createViewsView(elements.views, {
    api,
    i18n,
    onClose: () => focusActive(),
    openSettings: () => settingsView.open('connections'),
    onWaiting: showWorkWaiting,
    seen: createSeenMarks(localStorage),
    // The ticket link in the Git section follows the tasks as they arrive
    onItems: () => panel.render(),
    keymap,
  })

  let workWaiting = 0
  function showWorkWaiting(count: number) {
    workWaiting = count
    showRailDot(elements.viewsButton, i18n, i18n.t('views.title'), count)
  }

  const activeSession = () => (state.activeId ? sessions.get(state.activeId) : undefined)
  // The file over the active tab when it shows, else the pane that last had the keys: its terminal or
  // its review
  const focusActive = () => {
    const id = state.activeId
    if (id === undefined || subagents.focus(id)) return
    if (!fileTabs.focus(id)) tabViews.get(id)?.focusCurrent()
  }

  // With auto save off, a file with edits about to close or be replaced asks, from its tab, as a menu with
  // a caption; Esc or a click elsewhere cancels
  function askLeave(tabId: string, name: string): Promise<LeaveAnswer> {
    return new Promise((resolve) => {
      let answer: LeaveAnswer = 'cancel'
      const tab = [...elements.tabs.querySelectorAll<HTMLElement>('.tab')].find(
        (element) => element.dataset.id === tabId,
      )
      const box = (tab ?? bar).getBoundingClientRect()
      const above = !document.body.classList.contains('full')
      const choose = (value: LeaveAnswer) => () => {
        answer = value
      }
      menu.open(
        [
          { label: i18n.t('files.save'), enabled: true, run: choose('save') },
          { label: i18n.t('files.discard'), enabled: true, run: choose('discard') },
          { label: i18n.t('files.cancel'), enabled: true, run: choose('cancel') },
        ],
        box.left,
        above ? box.top : box.bottom,
        above,
        // The menu closes before the chosen item runs, so the answer is read a moment later
        () => setTimeout(() => resolve(answer)),
        { caption: i18n.t('files.ask', { name }) },
      )
    })
  }

  const fileTabs = createFileTabs({
    api,
    i18n,
    mac: keymap.keyboard === 'mac',
    editorKeys: {
      find: keymap.commandLabel('f'),
      goToLine: keymap.chordLabel({ ctrl: true, key: 'g' }),
      done: keymap.commandLabel('Enter'),
    },
    host: (tabId) => tabViews.get(tabId)?.element,
    // The header writes the path from the project, as the tab's tooltip and the recent list do
    cwd: (tabId) => rootOf(tabId) ?? watcher.get(tabId)?.cwd,
    autoSave: autoSaveOf(settings, () => themes.catalog().folder),
    autoMerge: () => settings.current().files.autoMerge,
    ask: askLeave,
    onChange() {
      renderTabs()
      saveTabsSoon()
    },
    focusTerminal: (tabId) => tabViews.get(tabId)?.focusCurrent(),
    loadEditor: () => import('./editor/code-editor.ts'),
    after(milliseconds, task) {
      const timer = setTimeout(task, milliseconds)
      return () => clearTimeout(timer)
    },
  })

  const settingsFile = createSettingsFileTab({
    locate: () => settings.openFile(),
    tabs: () => state,
    update,
    openTab: (cwd) => open({ cwd }),
    files: fileTabs,
    tabName: () => i18n.t('settings.title'),
    closeSettings() {
      if (settingsView.isOpen()) settingsView.close()
    },
  })

  // The outermost repository of each tab's folder, asked once per folder, so a file's path is written
  // from the project (`shortPath`); a cd to a new folder asks again and draws the tabs when it answers
  const roots = new Map<string, string | undefined>()
  function rootOf(tabId: string): string | undefined {
    const cwd = watcher.get(tabId)?.cwd
    if (cwd === undefined) return undefined
    if (!roots.has(cwd)) {
      if (roots.size > 64) roots.clear()
      roots.set(cwd, undefined)
      void api.review.root(cwd).then((root) => {
        roots.set(cwd, root)
        if (root !== undefined) renderTabs()
      })
    }
    return roots.get(cwd)
  }

  // The file segment's right click: the tab's recent files to switch to, then Save and Close file under a
  // divider, which stay in view when a short window scrolls the list
  function openFileMenu(tabId: string, x: number, y: number) {
    const current = fileTabs.appendix(tabId)?.path
    const recent = fileTabs.recent(tabId).filter((path) => path !== current)
    const files = recentEntries(recent, rootOf(tabId)).map((entry) => ({
      label: entry.name,
      ...(entry.folder === undefined ? {} : { detail: entry.folder }),
      enabled: true,
      run: () => void fileTabs.openFile(tabId, entry.path),
    }))
    const save = {
      label: i18n.t('files.save'),
      enabled: fileTabs.appendix(tabId)?.mark === 'unsaved',
      key: keymap.commandLabel('s'),
      run: () => fileTabs.save(tabId),
    }
    const close = {
      label: i18n.t('files.close'),
      enabled: true,
      run: () => void fileTabs.closeFile(tabId),
    }
    const { actions, options } = fileMenu(files, i18n.t('files.recent'), [save, close])
    const above = !document.body.classList.contains('full')
    menu.open(actions, x, y, above, () => focusActive(), options)
  }

  // The toggle key, the hold menu and the tab's menu: between the terminal (with its review) and the file
  function toggleFile(tabId: string) {
    update(activateTab(state, tabId))
    fileTabs.toggle(tabId)
  }

  // The review opens under a file that shows: the file steps aside, so the keys reach what is on screen
  function showPanes(tabId: string): string {
    if (fileTabs.isShown(tabId)) fileTabs.show(tabId, false)
    return tabId
  }

  const fileLabel = (tabId: string) =>
    i18n.t(fileTabs.isShown(tabId) ? 'files.showTerminal' : 'files.show')

  // The editor writes in the terminal's font family and size
  function applyEditorFont() {
    const root = document.documentElement.style
    root.setProperty(
      '--editor-font-family',
      terminalLook(settings.current(), systemFonts).fontFamily,
    )
    root.setProperty('--editor-font-size', `${settings.current().fontSize}px`)
  }

  const reviews = createReviewTabs({
    api,
    i18n,
    keymap,
    view: (tabId) => tabViews.get(tabId),
    // Fresh read: the watcher lags up to one cycle and the user may have just run cd
    async cwd(tabId) {
      const ptyId = sessions.get(tabId)?.ptyId
      const fresh = ptyId === undefined ? undefined : await api.session.activity(ptyId)
      return fresh?.cwd ?? watcher.get(tabId)?.cwd
    },
    agent: (tabId) => attention.agent(tabId),
    chooseLayout: (orientation) => split.setPreference(orientation),
    baseFor: (cwd) => reviewBaseFor(settings.current(), cwd),
    chooseBase: (root, name) => settings.update(reviewBasePatch(root, name)).then(() => undefined),
    paste: (tabId, text) => sessions.get(tabId)?.paste(text) ?? false,
    watched: (tabId) => watcher.get(tabId),
    async activity(tabId) {
      const ptyId = sessions.get(tabId)?.ptyId
      return ptyId === undefined ? undefined : api.session.activity(ptyId)
    },
    openFile(tabId, path, line) {
      update(activateTab(state, tabId))
      void fileTabs.openFile(tabId, path, line)
    },
    openPath: (tabId, path, line, alternate) =>
      openPath(tabId, path, line === undefined ? {} : { line }, alternate),
    pathHint: () => filePathHint(keymap.click, i18n.t, settings.current().files.openPathsInCockpit),
  })

  let activeSnapshot: SessionSnapshot | undefined
  let environment: ComposeStatus | undefined
  let autoOpened = false

  const mascotIcons = createMascotIcons(drawPng)
  const attention = createAttentionTracker({
    clock: { now: () => Date.now() },
    notifyAfterMs: () => settings.current().system.notifyAfterSeconds * 1000,
  })
  const soundGate = createSoundGate({ now: () => Date.now() })
  const recentNotice = createRecentNotice(() => Date.now())

  // The preview's key as the system holds it: a refused one is promised nowhere
  let previewHeld: string | undefined
  async function readPreviewKey() {
    previewHeld = await api.window.previewKey()
    if (settingsView.isOpen()) settingsView.rerender()
  }

  // Seen means the active tab in a focused window; otherwise the notice stays pending
  const isSeen = (tabId: string) => tabId === state.activeId && document.hasFocus()

  async function announce(event: AgentEvent) {
    const tab = state.tabs.find((candidate) => candidate.id === event.tabId)
    const { system } = settings.current()
    const choice = { needsYou: system.notifyNeedsYou, finished: system.notifyFinished }
    if (!event.notify || !tab || !wantsNotification(event, choice)) return
    const sound = soundGate.plan(event, system.notificationSound)
    // The tab's mascot with the face of what happened; without it the system shows the app's icon
    const icon = await mascotIcons.icon(
      event.kind === 'needs-you' ? 'needs-you' : 'done',
      tab.helmet ?? helmetColors[0],
    )
    const hint = previewHeld
      ? i18n.t('peek.hint', { key: keymap.accelerator(previewHeld) })
      : undefined
    recentNotice.shown(tab.id)
    api.notifications.show({
      ...notificationText(event, tab.label, i18n.t, hint),
      tabId: tab.id,
      ...(icon ? { icon } : {}),
      ...(sound.silent ? { silent: true } : {}),
    })
    if (sound.chime) chimes.play(sound.chime)
  }

  // A tab whose review is open but hidden behind its terminal (narrow) says so in the bar
  function hiddenReviews(): ReadonlySet<string> {
    const hidden = new Set<string>()
    for (const [id, view] of tabViews) {
      if (reviews.isOpen(id) && !view.isShown(`${id}:review`)) hidden.add(id)
    }
    return hidden
  }

  function renderTabs() {
    const files = new Map(
      state.tabs.flatMap((tab) => {
        // Asked for every tab, so a path hovered in its terminal is already written from the project
        const root = rootOf(tab.id)
        const appendix = fileTabs.appendix(tab.id)
        if (!appendix) return []
        return [[tab.id, { ...appendix, path: shortPath(appendix.path, root) }] as const]
      }),
    )
    tabBar.render(state, attention.marks(), hiddenReviews(), files)
  }

  function showAttention() {
    renderTabs()
    panel.render()
  }

  // Esc fires no agent signal, so a working agent's terminal is checked for silence while one works
  let quietTimer: ReturnType<typeof setInterval> | undefined
  function watchQuiet() {
    if (quietTimer || !attention.hasWorkingAgent()) return
    quietTimer = setInterval(() => {
      attention.settle((id) => sessions.get(id)?.lastOutputAt())
      peek.settled()
      reviews.syncAgents()
      if (attention.hasWorkingAgent()) return
      clearInterval(quietTimer)
      quietTimer = undefined
    }, 1000)
  }

  function tabOfPty(ptyId: number) {
    for (const [id, session] of sessions) if (session.ptyId === ptyId) return id
    return undefined
  }

  // An agent's state reaches its tab from `dck agent signal` or from its own terminal (OSC 7501)
  function applyAgentStatus(tabId: string, status: ProgramStatus) {
    // The agent left: whatever it ran is gone with it
    if (status === 'ended') subagents.apply(tabId, { kind: 'clear' })
    if (status === 'idle') {
      attention.rest(tabId)
    } else {
      const event = attention.signal(tabId, status, isSeen(tabId))
      if (event) void announce(event)
    }
    peek.agentMoved(tabId, status)
    reviews.syncAgents()
    watchQuiet()
    showAttention()
  }

  // The card that answers one agent without the whole window
  const peek = createPeek({
    t: i18n.t,
    app: elements.app,
    now: () => Date.now(),
    keys() {
      return {
        open: keymap.accelerator(settings.current().shortcuts.toggleWindow),
        ...(previewHeld ? { close: keymap.accelerator(previewHeld) } : {}),
      }
    },
    end: (expand) => api.window.endPeek(expand),
    activeTab: () => state.activeId,
    label: (tabId) => state.tabs.find((tab) => tab.id === tabId)?.label ?? '',
    helmet: (tabId) => state.tabs.find((tab) => tab.id === tabId)?.helmet ?? helmetColors[0],
    face(tabId) {
      const activity = watcher.get(tabId)?.activity
      const agent = attention.agent(tabId)
      return mascotState({ ...(activity ? { activity } : {}), ...(agent ? { agent } : {}) })
    },
    activate(tabId) {
      update(activateTab(state, tabId))
      showPanes(tabId)
      tabViews.get(tabId)?.focus(tabId)
    },
    show(tabId) {
      update(activateTab(state, tabId))
      tabViews.get(tabId)?.showAlone(true)
      sessions.get(tabId)?.focus()
    },
    release: (tabId) => tabViews.get(tabId)?.showAlone(false),
    giveBack(tabId) {
      update(activateTab(state, tabId))
      focusActive()
    },
    terminal: (tabId) => sessions.get(tabId),
    attention: (tabId) => attention.attention(tabId),
    agent: (tabId) => attention.agent(tabId),
    nextUnseen: (currentId) => attention.nextUnseen(currentId),
    noticed() {
      const tabId = recentNotice.tab()
      return tabId && attention.attention(tabId) ? tabId : undefined
    },
    needing: () =>
      [...attention.marks()].flatMap(([tabId, kind]) => (kind === 'needs-you' ? [tabId] : [])),
    holdKeys: (held) => {
      inputGate.blocked = held
    },
  })

  // A subagent's view over its tab, read only; going back gives the keys to the tab again
  const subagentView = createSubagentView({
    i18n,
    now: () => Date.now(),
    back() {
      subagents.close()
      focusActive()
    },
  })
  const subagents = createSubagentTabs({
    api,
    view: subagentView,
    host: (tabId) => tabViews.get(tabId)?.element,
    label: (tabId) => state.tabs.find((tab) => tab.id === tabId)?.label ?? '',
    now: () => Date.now(),
    onChange: () => panel.render(),
  })

  api.agent.onSubagent((signal) => {
    const tabId = tabOfPty(signal.ptyId)
    if (!tabId) return
    subagents.apply(
      tabId,
      signal.running
        ? {
            kind: 'start',
            id: signal.id,
            ...(signal.type ? { type: signal.type } : {}),
            ...(signal.task ? { task: signal.task } : {}),
            ...(signal.transcript ? { transcript: signal.transcript } : {}),
            at: Date.now(),
          }
        : { kind: 'stop', id: signal.id },
    )
  })

  // The subagent opens over its tab, which comes to the front; a file over the tab steps aside
  async function openSubagent(tabId: string, key: string) {
    update(activateTab(state, tabId))
    showPanes(tabId)
    if (await subagents.open(tabId, key)) focusActive()
  }

  // The agent conversation each tab has open, from an agent's hooks or from its own report to the terminal
  const conversations = new Map<string, SavedConversation>()

  function keepConversation(tabId: string, next: SavedConversation | undefined) {
    const current = conversations.get(tabId)
    if (next?.agent === current?.agent && next?.id === current?.id) return
    if (next) conversations.set(tabId, next)
    else conversations.delete(tabId)
    saveTabsSoon()
  }

  // The report comes back from the host after the tab may have closed
  function applyProgramResume(tabId: string, resume: TabResume) {
    if (!sessions.has(tabId)) return
    keepConversation(tabId, resume.kind === 'conversation' ? resume.conversation : undefined)
  }

  api.agent.onSignal((signal) => {
    const tabId = tabOfPty(signal.ptyId)
    if (!tabId) return
    keepConversation(tabId, conversationAfter(conversations.get(tabId), signal))
    if (attention.heedsHook(tabId, signal.state)) applyAgentStatus(tabId, signal.state)
  })

  function markActiveSeen() {
    if (state.activeId && document.hasFocus() && attention.unseenIds().includes(state.activeId)) {
      attention.markSeen(state.activeId)
      showAttention()
    }
  }

  const watcher = createSessionWatcher({
    tabs: () => [...sessions].map(([id, session]) => ({ id, ptyId: session.ptyId })),
    activity: (ptyId) => api.session.activity(ptyId),
    onChange() {
      for (const tab of state.tabs) {
        const info = watcher.get(tab.id)
        if (!info) continue
        // Back at the shell's prompt: an agent that quit without a word ran no subagent anymore
        if (info.activity === 'idle') subagents.apply(tab.id, { kind: 'clear' })
        const finished = attention.update(tab.id, info, isSeen(tab.id))
        if (finished) void announce({ kind: 'finished', ...finished })
      }
      reviews.syncAgents()
      showAttention()
      // A cd moved a tab's folder
      saveTabsSoon()
    },
  })

  // The project folder of a tab's folder, asked once per folder, to offer that folder's conversations
  const historyRoots = new Map<string, Promise<string>>()
  function historyFolder(): Promise<string | undefined> {
    const cwd = state.activeId ? watcher.get(state.activeId)?.cwd : undefined
    if (cwd === undefined) return Promise.resolve(undefined)
    let root = historyRoots.get(cwd)
    if (!root) {
      if (historyRoots.size > 64) historyRoots.clear()
      root = api.review.root(cwd).then((found) => found ?? cwd)
      historyRoots.set(cwd, root)
    }
    return root
  }

  // A new tab in the conversation's folder runs the agent's own resume; a folder removed since opens in
  // the home folder, where the agent still finds the conversation by its id
  async function resumeConversation(conversation: PastConversation) {
    const command = resumeCommand(conversation)
    if (!command) return
    const [found] = conversation.cwd ? await api.paths.resolve(undefined, [conversation.cwd]) : []
    const cwd = found?.kind === 'dir' ? found.path : undefined
    const id = await open(cwd ? { cwd, label: folderName(cwd) } : {})
    sessions.get(id)?.writeAtPrompt(`${command}\r`)
  }

  const history = createHistorySection(
    {
      list: (query) => api.history.list(query),
      folder: historyFolder,
      resume: (conversation) => void resumeConversation(conversation),
      afterPointer: () => focusActive(),
      now: () => Date.now(),
    },
    i18n,
  )

  // The agent the user ran last, as their own conversations show, so the menu names no agent of its own
  async function startAgent() {
    const session = activeSession()
    if (!session) return
    const folder = await historyFolder()
    const latest = async (within?: string) =>
      (await api.history.list({ search: '', limit: 1, ...(within ? { within } : {}) })).items[0]
    const inFolder = folder ? await latest(folder) : undefined
    const agent = preferredAgent(inFolder, inFolder ? undefined : await latest())
    session.write(`${AGENT_COMMANDS[agent]}\r`)
  }

  // The tab's helmet color, picked from its menu and kept with the saved tabs
  function helmetSwatches(id: string): MenuSwatches {
    const worn = state.tabs.find((tab) => tab.id === id)?.helmet ?? helmetColors[0]
    return {
      label: i18n.t('tabs.helmet'),
      colors: helmetColors.map((color) => ({
        id: color,
        name: i18n.t(`helmet.${color}`),
        color: tokens.mascot.helmet[color],
      })),
      selected: worn,
      pick: (color) => {
        if (isHelmetColor(color)) update(paintTab(state, id, color))
      },
    }
  }

  function openHistory() {
    panel.reveal('history')
    history.focusSearch()
  }

  const sessionsSection = createSessionsSection(
    {
      tabs: () => state.tabs,
      activeId: () => state.activeId,
      info: (id) => watcher.get(id),
      agent: (id) => attention.agent(id),
      finished: (id) => attention.finished(id),
      needsYou: (id) => attention.attention(id) === 'needs-you',
      finishedCount: () => attention.unseenIds().length,
      select: (id) => update(activateTab(state, id)),
      subagents: (id) => subagents.list(id),
      openSubagent: (tabId, key) => void openSubagent(tabId, key),
      now: () => Date.now(),
      render: () => panel.render(),
    },
    i18n,
  )

  const panel = createPanel({
    elements: {
      dock: elements.dock,
      panel: elements.panel,
      rail: elements.rail,
      toggle: elements.panelToggle,
      split: elements.split,
    },
    sections: [
      sessionsSection,
      history,
      createGitSection(
        {
          snapshot: () => activeSnapshot,
          requestRender: () => panel.render(),
          ticket: (branch) =>
            ticketLink(viewsView.connectors(), branch, {
              site: (id) => storedAccount(settings.current(), id)?.url,
              projects: (id) => viewsView.issueProjects(id),
            }),
          openTicket: (url) => api.external.open(url),
          openModule(path) {
            if (state.activeId) reviews.showModule(showPanes(state.activeId), path)
          },
          openFile(path) {
            if (state.activeId) reviews.showFile(showPanes(state.activeId), path)
          },
          openReview() {
            if (state.activeId) reviews.show(showPanes(state.activeId))
          },
        },
        i18n,
      ),
      createEnvironmentSection(
        {
          status: () => environment,
          async act(request) {
            const id = activeSession()?.ptyId
            if (id === undefined) return fail(errorBody('DCK-DKR-003', 'no session'))
            const result = await api.environment.act(id, request)
            // The answer is for the tab that asked; another one may be active by now
            if (result.ok && activeSession()?.ptyId === id) environment = result.value
            if (!result.ok) panel.refresh()
            return result
          },
          openMenu(actions, x, y, pointer, back) {
            menu.open(actions, x, y, false, back, pointer ? { pointer } : {})
          },
          render: () => panel.render(),
        },
        i18n,
        {
          open: (url) => api.external.openLink(url),
          copy: (text) => void api.clipboard.writeText(text).then(() => notice.copied(text)),
          menu: openPortMenu,
        },
      ),
    ],
    afterPointer: () => focusActive(),
    i18n,
    title: () => {
      const cwd = state.activeId ? watcher.get(state.activeId)?.cwd : undefined
      return cwd ? displayPath(cwd) : ''
    },
    refresh: async (expanded) => {
      const id = activeSession()?.ptyId
      // Docker is only queried with the section open: it is the heaviest read in the panel
      const [snapshot, containers] = await Promise.all([
        id === undefined ? undefined : api.session.inspect(id),
        id !== undefined && expanded.includes('env') ? api.environment.inspect(id) : undefined,
      ])
      activeSnapshot = snapshot
      if (containers) environment = containers
      if (expanded.includes('history')) history.wake()
      await watcher.poll()
      sessionsSection.tick()
    },
  })

  function togglePanel() {
    autoOpened = false
    panel.toggle()
  }

  function render() {
    renderTabs()
    for (const [id, view] of tabViews) view.setActive(id === state.activeId)
    activeSession()?.fit()
    focusActive()
    markActiveSeen()
    panel.refresh()
    saveTabsSoon()
  }

  // The fonts the system offers, read once on start and again when the settings open
  let systemFonts: SystemFontsInfo = noSystemFonts

  // A new font is loaded before any terminal measures it; every tab takes the font and the cursor at once
  async function applyTerminalLook() {
    const look = terminalLook(settings.current(), systemFonts)
    await loadFont(settings.current().fontSize, look.fontFamily)
    for (const session of sessions.values()) {
      session.setFontFamily(look.fontFamily)
      session.setCursor(look.cursorStyle, look.cursorBlink)
    }
    for (const view of tabViews.values()) view.relayout()
    applyEditorFont()
  }

  // Tabs that opened with a name of their own (a project's), which the next start gives them again
  const namedTabs = new Set<string>()
  // While the last run's tabs open one by one, there is nothing to save yet
  let restoring = false
  let lastSaved: SavedTabs | undefined
  let saveTimer: ReturnType<typeof setTimeout> | undefined

  const projectOf = (id: string) => projectTabs.get(id)

  // After every change of the tabs and every cd the watcher sees; written only when something changed
  function saveTabsSoon() {
    if (restoring || !settings.current().window.restoreTabs) return
    clearTimeout(saveTimer)
    saveTimer = setTimeout(writeTabs, SAVE_TABS_MS)
  }

  function writeTabs() {
    const next = tabsToSave(state, (id) => {
      const cwd = watcher.get(id)?.cwd
      const project = projectOf(id)
      const { file, recent } = fileTabs.saved(id)
      const conversation = settings.current().window.resumeAgents
        ? conversations.get(id)
        : undefined
      return {
        ...(cwd ? { cwd } : {}),
        ...(conversation ? { conversation } : {}),
        ...(project ? { project } : {}),
        ...(file ? { file } : {}),
        recent,
        named: namedTabs.has(id),
      }
    })
    if (sameSavedTabs(lastSaved, next)) return
    lastSaved = next
    api.tabs.save(next)
  }

  // Before a restart: what is waiting for the debounce is written now
  function saveTabsNow() {
    if (restoring || !settings.current().window.restoreTabs) return
    clearTimeout(saveTimer)
    writeTabs()
  }

  // The last run's tabs, in their order, folders and names, with the one that was active; else one tab
  async function restoreTabs() {
    const saved = settings.current().window.restoreTabs ? await api.tabs.saved() : undefined
    if (!saved || saved.tabs.length === 0) {
      await open()
      return
    }
    restoring = true
    for (const tab of saved.tabs) {
      const id = await open({
        ...(tab.cwd ? { cwd: tab.cwd } : {}),
        ...(tab.label ? { label: tab.label } : {}),
        ...(tab.project ? { project: tab.project } : {}),
        ...(tab.helmet ? { helmet: tab.helmet } : {}),
      })
      if (tab.name) state = renameTab(state, id, tab.name)
      void fileTabs.restore(id, tab.file, tab.recent ?? [])
      resumeAgent(id, tab.conversation)
    }
    restoring = false
    lastSaved = saved
    update(activateTabAt(state, Math.min(saved.active, state.tabs.length - 1)))
  }

  // The agent goes back to its conversation as soon as the shell is ready. The tab keeps it again only once
  // the agent reports it, so a conversation the agent no longer finds is not tried on every start
  function resumeAgent(id: string, conversation: SavedConversation | undefined) {
    const command =
      conversation && settings.current().window.resumeAgents
        ? resumeCommand(conversation)
        : undefined
    if (command) sessions.get(id)?.writeAtPrompt(`${command}\r`)
  }

  function update(next: TabsState) {
    if (next === state) return
    // Leaving a tab leaves its file, which auto save writes, and its subagent's view, which stops following
    if (state.activeId !== undefined && state.activeId !== next.activeId) {
      fileTabs.flush(state.activeId)
      if (subagents.shownOn(state.activeId)) subagents.close()
    }
    state = next
    render()
  }

  function discard(id: string) {
    reviews.forget(id)
    sessions.get(id)?.dispose()
    sessions.delete(id)
    tabViews.get(id)?.dispose()
    tabViews.delete(id)
    attention.forget(id)
    projectTabs.delete(id)
    namedTabs.delete(id)
    conversations.delete(id)
    subagents.forget(id)
    fileTabs.forget(id)
  }

  // A file with edits is saved first, or the user is asked; a cancel keeps the tab
  async function close(id: string) {
    if (closeTab(state, id) === state || !(await fileTabs.confirmClose(id))) return
    const next = closeTab(state, id)
    if (next === state) return
    discard(id)
    update(next)
  }

  async function closeOthers(id: string) {
    for (const tab of state.tabs)
      if (tab.id !== id && !(await fileTabs.confirmClose(tab.id))) return
    for (const tab of state.tabs) if (tab.id !== id) discard(tab.id)
    update(closeOtherTabs(state, id))
  }

  async function open(options: OpenOptions = {}): Promise<string> {
    counter += 1
    const id = `tab-${counter}`
    if (options.label) namedTabs.add(id)
    const view = createTabView(host, {
      t: i18n.t,
      preferences: () => split.current(),
      onRatio: (orientation, ratio) => split.saveRatio(orientation, ratio),
      onArrange: (orientation, narrow) => reviews.arranged(id, orientation, narrow),
      onShownChange: () => renderTabs(),
      animate: () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      onMoved: () => sessions.get(id)?.fit(),
    })
    tabViews.set(id, view)
    const session = await createTerminalSession({
      host: view.element,
      api,
      theme: terminalTheme(theme.type, theme.tokens),
      fontSize: settings.current().fontSize,
      // The edge being dragged or a pane sliding: the grid waits and fits once at the end
      holdFit: () => heldFit || view.isMoving(),
      ...terminalLook(settings.current(), systemFonts),
      macOptionAsMeta: settings.current().terminal.macOptionAsMeta,
      ...(options.cwd ? { cwd: options.cwd } : {}),
      exitedText: i18n.t('terminal.exited'),
      findTexts: () => findTexts(i18n),
      nativeMiddlePaste,
      keymap,
      links: {
        modifier: keymap.click.modifier,
        hint: () => ({
          key: keymap.click.label,
          gesture: { click: i18n.t('terminal.leftClick'), action: i18n.t('terminal.openLink') },
        }),
        tip: setTipRegion,
      },
      paths: {
        modifier: keymap.click.modifier,
        hint: (kind) =>
          kind === 'dir'
            ? folderPathHint(keymap.click, i18n.t)
            : filePathHint(keymap.click, i18n.t, settings.current().files.openPathsInCockpit),
        shown: (path) => shortPath(path, rootOf(id)),
        cwd: () => watcher.get(id)?.cwd,
        openFile: (path, place, alternate) => openPath(id, path, place, alternate),
        openFolder: (path, x, y) => openFolderMenu(id, path, x, y),
        tip: setTipRegion,
      },
      openMenu: (x, y) => openTerminalMenu(id, x, y),
      onCopied: (text) => notice.copied(text),
      onExit: () => void close(id),
      onInput(enter) {
        peek.key(id, enter)
        // Only the key that answers a waiting agent redraws: the rest echo with no extra work
        if (attention.input(id)) showAttention()
        watchQuiet()
      },
      onProgramStatus: (status) => {
        attention.report(id, status)
        applyAgentStatus(id, status)
      },
      onProgramResume: (resume) => applyProgramResume(id, resume),
      onProgramChild: (child) => subagents.apply(id, { kind: 'report', child, at: Date.now() }),
    })
    sessions.set(id, session)
    view.setTerminal({
      id,
      kind: 'terminal',
      element: session.element,
      focus: () => session.focus(),
      grid: () => session.grid(),
    })
    if (options.project) projectTabs.set(id, options.project)
    update(
      openTab(state, {
        id,
        label: options.label ?? i18n.t('tabs.default', { n: counter }),
        helmet: options.helmet ?? nextHelmet(wornHelmets(state)),
      }),
    )
    return id
  }

  // A file Ctrl+clicked in a terminal or on the review's path: over its tab at the place the line named,
  // or in the system's app, as the setting and Shift say (D84)
  function openPath(tabId: string, path: string, place: FilePlace, alternate: boolean) {
    if (pathRoute(settings.current().files.openPathsInCockpit, alternate) === 'system') {
      api.paths.openFile(path)
      return
    }
    update(activateTab(state, tabId))
    void fileTabs.openFile(tabId, path, place.line, place.column)
  }

  // Under a port in the Docker section; a refresh may have redrawn the button, so focus finds it by its key
  function openPortMenu(actions: readonly MenuAction[], anchor: HTMLElement, pointer: boolean) {
    const box = anchor.getBoundingClientRect()
    const key = anchor.dataset.focus
    menu.open(
      actions,
      box.left,
      box.bottom,
      false,
      () => document.querySelector<HTMLElement>(`[data-focus="${key}"]`)?.focus(),
      { pointer },
    )
  }

  // A folder Ctrl+clicked in a terminal: a tab there or the file manager; the focus returns to that terminal
  function openFolderMenu(tabId: string, path: string, x: number, y: number) {
    menu.open(
      [
        {
          label: i18n.t('terminal.openInNewTab'),
          enabled: true,
          run: () => void open({ cwd: path }),
        },
        {
          label: i18n.t('terminal.openInFileManager'),
          enabled: true,
          run: () => api.paths.openFolder(path),
        },
      ],
      x,
      y,
      false,
      () => sessions.get(tabId)?.focus(),
      { pointer: true },
    )
  }

  // A Mac's secondary click in a terminal; each item shows the key the Edit menu and xterm give it
  function openTerminalMenu(tabId: string, x: number, y: number) {
    const session = sessions.get(tabId)
    if (!session) return
    menu.open(
      [
        {
          label: i18n.t('terminal.copy'),
          enabled: session.hasSelection(),
          key: keymap.commandLabel('c'),
          run: () => session.copySelection(),
        },
        {
          label: i18n.t('terminal.paste'),
          enabled: true,
          key: keymap.commandLabel('v'),
          run: () => session.pasteClipboard(),
        },
        {
          label: i18n.t('terminal.selectAll'),
          enabled: true,
          key: keymap.commandLabel('a'),
          run: () => session.selectAll(),
        },
        {
          label: i18n.t('terminal.find'),
          enabled: true,
          key: keymap.label('findInTerminal'),
          run: () => session.find(),
        },
      ],
      x,
      y,
      false,
      () => session.focus(),
      { pointer: true },
    )
  }

  async function duplicate(id: string) {
    const ptyId = sessions.get(id)?.ptyId
    // Fresh read: the watcher lags up to one cycle and the user may have just run cd
    const fresh = ptyId === undefined ? undefined : await api.session.activity(ptyId)
    const cwd = fresh?.cwd ?? watcher.get(id)?.cwd
    const label = state.tabs.find((tab) => tab.id === id)?.label
    await open({
      ...(cwd ? { cwd } : {}),
      ...(label
        ? {
            label: duplicateLabel(
              state.tabs.map((tab) => tab.label),
              label,
            ),
          }
        : {}),
    })
  }

  function openProject(path: string) {
    api.projects.touch(path)
    // The host persists the order; here the project moves up right away, without waiting for the next read
    const used = projects.find((project) => project.path === path)
    if (used) projects = [used, ...projects.filter((project) => project !== used)]
    const name = projects.find((project) => project.path === path)?.name
    const openAlready = [...projectTabs.values()].includes(path)
    const label =
      name &&
      projectTabLabel(
        state.tabs.map((tab) => tab.label),
        name,
        openAlready,
      )
    void open({ cwd: path, project: path, ...(label ? { label } : {}) })
  }

  // The shortcut and the menu toggle between light and dark: they become an explicit choice, no longer "system"
  function toggleTheme() {
    void settings.update({ theme: mode === 'dark' ? 'light' : 'dark' })
  }

  // The interface and the editor follow the root's variables; each terminal takes its colors again
  function showTheme() {
    mode = themeFor(settings.current().theme)
    theme = activeTheme(themes.catalog(), settings.current(), mode)
    applyTheme(theme.type, theme.tokens)
    const colors = terminalTheme(theme.type, theme.tokens)
    for (const session of sessions.values()) session.setTheme(colors)
    if (settingsView.isOpen()) settingsView.rerender()
  }
  void readPreviewKey()

  // A theme file saved, added or removed
  themes.onChange(() => showTheme())

  settings.onChange((next, changed) => {
    const colors = ['theme', 'colorTheme', 'colorCustomizations']
    if (changed.some((key) => colors.some((name) => key === name || key.startsWith(`${name}.`))))
      showTheme()
    if (changed.includes('language')) {
      i18n.setLocale(localeFor(next.language, navigator.languages))
      translateStatic(i18n)
      history.retranslate()
      panel.retranslate()
      search.retranslate()
      fileSearch.retranslate()
      viewsView.retranslate()
      reviews.retranslate()
      for (const view of tabViews.values()) view.retranslate()
      fileTabs.retranslate()
      subagentView.retranslate()
      showWorkWaiting(workWaiting)
      updateNotice.retranslate()
      quitCard.retranslate()
      settingsView.rerender()
      renderTabs()
    }
    // The folder and depth are only read when listing: reload for the menu and the search
    if (changed.some((key) => key.startsWith('projects.'))) void refreshProjects()
    if (changed.includes('opacity')) applyOpacity(next.opacity)
    // Turned off, the saved tabs lose their conversations at once; turned on, they get them back
    if (changed.includes('window.resumeAgents')) saveTabsSoon()
    if (changed.some((key) => key === 'shortcuts.toggleWindow' || key === 'shortcuts.preview'))
      void readPreviewKey()
    // The keymap reads the keys by itself; what drew a key's label draws it again
    if (changed.some((key) => key.startsWith('shortcuts.keys'))) reviews.keysChanged()
    // A connector was enabled or disabled: its tabs and the Work dot follow
    if (changed.includes('extensions.disabled')) void viewsView.warm()
    if (changed.includes('fontSize')) {
      applyEditorFont()
      for (const session of sessions.values()) session.setFontSize(next.fontSize)
    }
    if (changed.some((key) => key.startsWith('appearance.')))
      applyAppearance(document.documentElement, next.appearance)
    if (changed.includes('terminal.macOptionAsMeta')) {
      for (const session of sessions.values())
        session.setOptionAsMeta(next.terminal.macOptionAsMeta)
    }
    const look = changed.filter((key) => key !== 'terminal.macOptionAsMeta')
    if (look.some((key) => key.startsWith('terminal.'))) void applyTerminalLook()
    // The layout or a kept share changed, here or in another window; a new font changes the columns
    if (changed.includes('fontSize') || changed.some((key) => key.startsWith('review.'))) {
      for (const view of tabViews.values()) view.relayout()
    }
  })
  // In "system" mode the desktop may switch themes while the cockpit is open
  watchSystemTheme(() => {
    if (settings.current().theme === 'system') showTheme()
  })

  const tabBar = createTabBar(
    elements.tabs,
    {
      activate: (id) => update(activateTab(state, id)),
      close,
      middleClickCloses: () => !holdsMiddleButton(holdTrigger()),
      reorder: (ids) => {
        state = reorderTabs(state, ids)
        render()
      },
      rename(id, name) {
        if (name !== undefined) state = renameTab(state, id, name)
        render()
      },
      showFile(id, shown) {
        update(activateTab(state, id))
        fileTabs.show(id, shown)
      },
      fileMenu: openFileMenu,
      contextMenu(id, x, y) {
        const several = state.tabs.length > 1
        menu.open(
          [
            { label: i18n.t('tabs.close'), enabled: several, run: () => close(id) },
            { label: i18n.t('tabs.closeOthers'), enabled: several, run: () => closeOthers(id) },
            { label: i18n.t('tabs.rename'), enabled: true, run: () => tabBar.rename(id) },
            { label: i18n.t('tabs.duplicate'), enabled: true, run: () => void duplicate(id) },
            {
              label: i18n.t(reviews.isOpen(id) ? 'review.close' : 'review.toggle'),
              enabled: true,
              run: () => (reviews.isOpen(id) ? reviews.close(id) : toggleReview(id)),
            },
            {
              label: i18n.t('terminal.find'),
              enabled: true,
              key: keymap.label('findInTerminal'),
              run: () => findInTerminal(id),
            },
            ...(fileTabs.has(id)
              ? [
                  {
                    label: fileLabel(id),
                    enabled: true,
                    key: keymap.label('toggleFile'),
                    run: () => toggleFile(id),
                  },
                ]
              : []),
          ],
          x,
          y,
          !document.body.classList.contains('full'),
          // Closed with Esc or a click elsewhere, the keys go back to the terminal
          () => focusActive(),
          { swatches: helmetSwatches(id) },
        )
      },
    },
    i18n.t,
  )

  elements.tabsNew.addEventListener('click', () => void open())

  createTabList(elements.tabList, elements.tabsAll, {
    // Only names: the state of each tab lives in the Sessions section
    entries: () =>
      state.tabs.map((tab) => ({
        id: tab.id,
        label: tab.label,
        current: tab.id === state.activeId,
      })),
    onPick: (id) => update(activateTab(state, id)),
    onClose: () => focusActive(),
    barOnTop: () => document.body.classList.contains('full'),
    t: i18n.t,
  })

  // From a menu the tab comes to the front with its terminal, over a file or a subagent's view
  function findInTerminal(id: string) {
    update(activateTab(state, id))
    if (subagents.shownOn(id)) subagents.close()
    if (fileTabs.isShown(id)) fileTabs.show(id, false)
    sessions.get(id)?.find()
  }

  // The review belongs to a tab: it opens on that tab, which comes to the front
  function toggleReview(id: string) {
    update(activateTab(state, id))
    showPanes(id)
    reviews.toggle(id)
  }

  const actions = {
    newTab: () => void open(),
    toggleReview: () => state.activeId && toggleReview(state.activeId),
    toggleReviewLayout: () => state.activeId && reviews.toggleLayout(state.activeId),
    sendReview: () => void (state.activeId && reviews.send(state.activeId)),
    closeTab: () => state.activeId && close(state.activeId),
    renameTab: () => state.activeId && tabBar.rename(state.activeId),
    nextTab: () => update(stepTab(state, 1)),
    previousTab: () => update(stepTab(state, -1)),
    goToTab: (target: TabTarget) =>
      update(activateTabAt(state, target === 'last' ? state.tabs.length - 1 : target)),
    toggleTheme,
    openSettings: () => settingsView.open(),
    openViews: () => void viewsView.open(),
    openHistory,
    searchProjects,
    searchFiles,
    togglePanel,
    toggleFullHeight: () => api.window.toggleFullHeight(),
    clearTerminal: () => activeSession()?.clear(),
    findInTerminal() {
      const id = state.activeId
      if (id === undefined || fileTabs.isShown(id) || subagents.shownOn(id)) return false
      sessions.get(id)?.find()
      return true
    },
    toggleFile: () => state.activeId && toggleFile(state.activeId),
    togglePreview: () => state.activeId && fileTabs.togglePreview(state.activeId),
    nextFinished() {
      const id = attention.nextUnseen(state.activeId)
      if (id) update(activateTab(state, id))
    },
    changeOpacity(direction: 1 | -1) {
      void settings.update({ opacity: stepOpacity(settings.current().opacity, direction) })
    },
    changeFontSize(delta: number | 'reset') {
      // Over an image the font keys zoom it, as an image viewer's Ctrl and + − 0
      const step = delta === 'reset' ? 'fit' : delta > 0 ? 1 : -1
      if (state.activeId !== undefined && fileTabs.zoom(state.activeId, step)) return
      const size =
        delta === 'reset'
          ? defaultSettings.fontSize
          : stepFontSize(settings.current().fontSize, delta)
      void settings.update({ fontSize: size })
    },
  }
  bindShortcuts(actions, keymap)

  const commands: Record<string, () => void> = {
    'tab:new': actions.newTab,
    'tab:close': actions.closeTab,
    'tab:rename': actions.renameTab,
    'tab:next': actions.nextTab,
    'tab:previous': actions.previousTab,
    'tab:finished': actions.nextFinished,
    'tab:review': actions.toggleReview,
    'tab:review-layout': actions.toggleReviewLayout,
    'tab:clear': actions.clearTerminal,
    'tab:find': () => state.activeId && findInTerminal(state.activeId),
    'tab:file': actions.toggleFile,
    'agent:start': () => void startAgent(),
    'agent:resume': openHistory,
    'system:full-height': () => api.window.toggleFullHeight(),
    'system:theme': toggleTheme,
    'system:settings': () => settingsView.open(),
    'system:settings-file': () => void settingsFile.open(),
    'system:panel': togglePanel,
    // The hold menu offers it only while a newer release can be taken
    'system:update': () =>
      updateNotice.current()?.canInstall ? api.updates.install() : api.updates.openRelease(),
    'project:search': searchProjects,
    'file:search': searchFiles,
    'views:open': () => void viewsView.open(),
  }

  // Repeated names get their parent folder to tell them apart in the list
  function projectLabel(project: Project) {
    const repeated = projects.filter((other) => other.name === project.name).length > 1
    if (!repeated) return project.name
    const parent = project.path.split('/').at(-2)
    return parent ? `${parent}/${project.name}` : project.name
  }

  function categories(): readonly MenuCategory[] {
    return [
      {
        id: 'tabs',
        label: i18n.t('menu.cat.tabs'),
        icon: 'window',
        items: [
          { id: 'tab:new', label: i18n.t('tabs.new'), shortcut: keymap.label('newTab') },
          { id: 'tab:close', label: i18n.t('tabs.close'), shortcut: keymap.label('closeTab') },
          { id: 'tab:rename', label: i18n.t('tabs.rename'), shortcut: keymap.label('renameTab') },
          { id: 'tab:next', label: i18n.t('tabs.next'), shortcut: keymap.label('nextTab') },
          {
            id: 'tab:previous',
            label: i18n.t('tabs.previous'),
            shortcut: keymap.label('previousTab'),
          },
          { id: 'tab:finished', label: i18n.t('tabs.nextFinished') },
          { id: 'tab:review', label: i18n.t('review.toggle'), shortcut: keymap.label('review') },
          {
            id: 'tab:review-layout',
            label: i18n.t('review.layout.toggle'),
            shortcut: keymap.label('reviewLayout'),
          },
          {
            id: 'tab:clear',
            label: i18n.t('terminal.clear'),
            shortcut: keymap.label('clearTerminal'),
          },
          {
            id: 'tab:find',
            label: i18n.t('terminal.find'),
            shortcut: keymap.label('findInTerminal'),
          },
          ...(state.activeId !== undefined && fileTabs.has(state.activeId)
            ? [
                {
                  id: 'tab:file',
                  label: fileLabel(state.activeId),
                  shortcut: keymap.label('toggleFile'),
                },
              ]
            : []),
        ],
      },
      {
        id: 'projects',
        label: i18n.t('menu.cat.projects'),
        icon: 'folder',
        items: [
          {
            id: 'project:search',
            label: `${i18n.t('projects.search')}…`,
            shortcut: keymap.label('projects'),
          },
          {
            id: 'file:search',
            label: `${i18n.t('fileSearch.search')}…`,
            shortcut: keymap.label('fileSearch'),
          },
          { id: 'views:open', label: i18n.t('views.open'), shortcut: keymap.label('views') },
          ...projects.map((project) => ({
            id: `${PROJECT_PREFIX}${project.path}`,
            label: projectLabel(project),
          })),
        ],
      },
      {
        id: 'agent',
        label: i18n.t('menu.cat.agent'),
        icon: 'terminal',
        items: [
          { id: 'agent:start', label: i18n.t('menu.agent.start') },
          {
            id: 'agent:resume',
            label: i18n.t('menu.agent.resume'),
            shortcut: keymap.label('history'),
          },
        ],
      },
      {
        id: 'system',
        label: i18n.t('menu.cat.system'),
        icon: 'sliders',
        items: [
          {
            id: 'system:full-height',
            label: i18n.t('menu.system.fullHeight'),
            shortcut: keymap.label('fullHeight'),
          },
          {
            id: 'system:settings',
            label: i18n.t('menu.system.settings'),
            shortcut: keymap.label('settings'),
          },
          { id: 'system:settings-file', label: i18n.t('menu.system.settingsFile') },
          {
            id: 'system:panel',
            label: i18n.t('menu.system.panel'),
            shortcut: keymap.label('panel'),
          },
          {
            id: 'system:theme',
            label: i18n.t('menu.system.theme'),
            shortcut: keymap.label('theme'),
          },
          ...updateItems(),
        ],
      },
    ]
  }

  // While a newer release can be taken, dismissed or not: install it here, or read about it where it cannot
  function updateItems() {
    const update = updateNotice.current()
    if (!update?.offer) return []
    const label = update.canInstall ? 'updates.menu.install' : 'updates.menu.page'
    return [{ id: 'system:update', label: i18n.t(label, { version: update.offer }) }]
  }

  createHoldMenuController(
    { scrim: elements.scrim, card: elements.card, hint: elements.hint, bar },
    {
      categories: () => {
        void refreshProjects()
        return categories()
      },
      run(_categoryId, item) {
        if (item.id.startsWith(PROJECT_PREFIX)) openProject(item.id.slice(PROJECT_PREFIX.length))
        else commands[item.id]?.()
      },
      triggerCode: holdTrigger,
    },
    {
      after(milliseconds, task) {
        const timer = setTimeout(task, milliseconds)
        return () => clearTimeout(timer)
      },
    },
    i18n.t,
  )

  // While the edge is dragged the terminals keep their grid: a shell or a TUI redraws once, not every frame
  let heldFit = false
  const resizeEdge = createResizeEdge({
    edge: elements.edge,
    label: elements.edgeSize,
    bar,
    resize: (height) => api.window.resize(height),
    end: (keep) => api.window.endResize(keep),
    toggleFullHeight: () => api.window.toggleFullHeight(),
    hold: (held) => {
      heldFit = held
    },
    settle: () => {
      for (const session of sessions.values()) session.fit()
    },
  })
  // DCK_HEIGHT pins the height for the whole run, so the edge is offered or not once
  resizeEdge.setEnabled(!settings.locked().includes('window.heightRatio'))

  api.window.onFullHeightChange((full) => {
    setFullHeight(full, [bar, elements.main])
    // At full height there is spare room: the panel opens by itself and returns to what it was on exit
    if (full && settings.current().window.panelOnFullHeight && !panel.isOpen()) {
      panel.open()
      autoOpened = true
    } else if (!full && autoOpened) {
      panel.close()
      autoOpened = false
    }
  })
  api.window.onPeek((change) => peek.apply(change))
  window.addEventListener('focus', markActiveSeen)
  // Hiding the window leaves the files: auto save writes them
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) fileTabs.flushAll()
  })
  api.notifications.onClick((tabId) => {
    if (state.tabs.some((tab) => tab.id === tabId)) update(activateTab(state, tabId))
  })
  elements.settingsButton.addEventListener('click', () => settingsView.toggle())
  elements.viewsButton.addEventListener('click', () => viewsView.toggle())
  showWorkWaiting(0)
  void viewsView.warm()
  api.window.onShown(() => void viewsView.warm())
  // An installed connector came or went: its tabs and the Work dot follow
  api.connections.onChange(() => void viewsView.warm())
  api.window.onOpenSettings(() => settingsView.open())
  api.updates.onChange((update) => updateNotice.show(update))
  api.quit.onAsk((running) => quitCard.ask(running))
  // Before any quit the files are saved, or the user decides about the ones that cannot be
  api.quit.onSettleFiles(async () => {
    const quit = await fileTabs.beforeQuit({
      asking: () => api.quit.filesSettled('asking'),
      reveal: (tabId) => update(activateTab(state, tabId)),
    })
    api.quit.filesSettled(quit ? 'quit' : 'stay')
  })
  // A change that arrived first is newer than this answer
  void api.updates.state().then((update) => {
    if (!updateNotice.current()) updateNotice.show(update)
  })
  api.window.onShown(() => {
    setTimeout(markActiveSeen, 150)
  })

  const [, readFonts] = await Promise.all([refreshProjects(), api.fonts.system()])
  systemFonts = readFonts
  applyAppearance(document.documentElement, settings.current().appearance)
  applyEditorFont()
  await loadFont(
    settings.current().fontSize,
    terminalLook(settings.current(), systemFonts).fontFamily,
  )
  await restoreTabs()
}
