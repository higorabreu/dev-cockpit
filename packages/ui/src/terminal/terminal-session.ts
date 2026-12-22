import type {
  CursorStyle,
  HostApi,
  MacOptionAsMeta,
  PaneGrid,
  ProgramChild,
  ProgramStatus,
  TabResume,
} from '@dck/core'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import type { Keymap } from '../platform/keymap.ts'
import type { TerminalColors } from '../platform/theme.ts'
import { createFindBar, type FindTexts, HIGHLIGHT_LIMIT } from '../terminal-search/find-bar.ts'
import { visibleText } from '../terminal-search/visible-text.ts'
import { attachClipboard } from './clipboard-behavior.ts'
import { attachCursorBlink } from './cursor-blink.ts'
import { attachLineEditing } from './line-editing.ts'
import { attachOptionKeys } from './option-key.ts'
import { attachProgramResume } from './program-resume.ts'
import { attachProgramStatus } from './program-status.ts'
import { attachDrop } from './terminal-drop.ts'
import { attachLinks, keepLinkClicks, type LinkOptions } from './terminal-links.ts'
import { attachPaths, type PathLinkOptions } from './terminal-paths.ts'

// The shell's prompt is out once its output pauses this long; a slow start is not waited for past the cap
const PROMPT_QUIET_MS = 120
const PROMPT_WAIT_MS = 3000
const MOVES = /^(Arrow(Up|Down|Left|Right)|Page(Up|Down)|Home|End)$/

export interface TerminalSession {
  readonly element: HTMLElement
  readonly ptyId: number
  // When the terminal last wrote anything, in milliseconds since 1970
  lastOutputAt(): number
  focus(): void
  write(data: string): void
  // Writes once the shell has shown its prompt (it wrote and went quiet), or after a few seconds at most:
  // text typed earlier is echoed twice, once by the terminal and again by the shell
  writeAtPrompt(data: string): void
  // Types text as a paste; false when it has several lines and the program did not ask for bracketed
  // paste, where each line break would press Enter, so nothing is typed
  paste(text: string): boolean
  fit(): void
  // The real cell size of the font and the padding around the cells, while the terminal is on screen
  grid(): PaneGrid | undefined
  setTheme(colors: TerminalColors): void
  setFontSize(size: number): void
  // A CSS font-family list, the chosen family first
  setFontFamily(family: string): void
  setCursor(style: CursorStyle, blink: boolean): void
  // Which Option key is Meta; xterm reads it only on a Mac
  setOptionAsMeta(mode: MacOptionAsMeta): void
  // Empties the screen and the scrollback, keeping the prompt's line, as VS Code's clear does
  clear(): void
  // What the Mac's context menu does: copy the selection, paste the clipboard, select everything
  hasSelection(): boolean
  copySelection(): void
  pasteClipboard(): void
  selectAll(): void
  // For each row in view, whether something is written on it; the cursor's row counts
  writtenRows(): readonly boolean[]
  rowTexts(): readonly string[]
  // Runs after each batch of output is on the grid
  onDrawn(listener: () => void): () => void
  // The find bar over the pane; open already, its field takes the keys again
  find(): void
  dispose(): void
}

export interface SessionOptions {
  readonly host: HTMLElement
  readonly api: HostApi
  readonly theme: TerminalColors
  readonly fontSize: number
  // True while the window's edge is dragged: the grid waits, and the caller fits when it settles
  holdFit?(): boolean
  readonly fontFamily: string
  readonly cursorStyle: CursorStyle
  readonly cursorBlink: boolean
  readonly macOptionAsMeta: MacOptionAsMeta
  readonly cwd?: string
  readonly exitedText: string
  findTexts(): FindTexts
  // How a file or folder path printed in the terminal opens; the host checks it on disk
  readonly paths: Omit<PathLinkOptions, 'resolve'>
  // How a link printed in the terminal opens and shows its tooltip
  readonly links: Omit<LinkOptions, 'open'>
  readonly nativeMiddlePaste: boolean
  readonly keymap: Keymap
  // A Mac's secondary click in the terminal, at the pointer; elsewhere it pastes
  openMenu(x: number, y: number): void
  onCopied(text: string): void
  onExit(): void
  // A key the user typed, not the replies xterm sends by itself (focus and cursor reports), nor one that
  // only moves, which answers nothing
  onInput?(enter: boolean): void
  // What the program in the terminal reports about itself (OSC 7501)
  onProgramStatus?(status: ProgramStatus): void
  // The agent conversation a program in the terminal reported, once the host checked its signature (OSC 7577)
  onProgramResume?(resume: TabResume): void
  // One of its child records (a subagent, a task), reported the same way
  onProgramChild?(child: ProgramChild): void
}

export async function createTerminalSession(options: SessionOptions): Promise<TerminalSession> {
  const { api } = options
  const element = document.createElement('div')
  element.className = 'session'
  const screenHost = document.createElement('div')
  screenHost.className = 'session-terminal'
  element.appendChild(screenHost)
  options.host.appendChild(element)

  const terminal = new Terminal({
    fontFamily: options.fontFamily,
    fontSize: options.fontSize,
    cursorStyle: options.cursorStyle,
    cursorBlink: options.cursorBlink,
    allowTransparency: true,
    // Option+B and Option+F move by word as in the shell; on a Mac option-key.ts sets it for each key
    macOptionIsMeta: true,
    // Option+drag selects text even in a program that takes the mouse (vim, htop), as in Terminal.app
    macOptionClickForcesSelection: true,
    // xterm selects the word under a Mac's right click; here selecting copies, so it would replace the
    // clipboard before Paste
    rightClickSelectsWord: false,
    // The find bar's match outlines are decorations, still a proposed API in xterm 6
    allowProposedApi: true,
    theme: options.theme,
  })
  const fit = new FitAddon()
  terminal.loadAddon(fit)
  terminal.open(screenHost)
  const blink = terminal.textarea
    ? attachCursorBlink({
        element,
        textarea: terminal.textarea,
        document,
        after(milliseconds, task) {
          const timer = setTimeout(task, milliseconds)
          return () => clearTimeout(timer)
        },
      })
    : undefined
  terminal.onCursorMove(() => blink?.restart())
  const linkPresence = keepLinkClicks(terminal, options.links.modifier)
  attachPaths(
    terminal,
    { ...options.paths, resolve: (base, paths) => api.paths.resolve(base, paths) },
    linkPresence,
  )
  attachLinks(
    terminal,
    { ...options.links, open: (url) => api.external.openLink(url) },
    linkPresence,
  )
  const clipboard = attachClipboard(terminal, element, api.clipboard, options.onCopied, {
    nativeMiddlePaste: options.nativeMiddlePaste,
    keymap: options.keymap,
    openMenu: options.openMenu,
  })
  const mac = options.keymap.keyboard === 'mac'
  const optionKeys = mac ? attachOptionKeys(terminal, options.macOptionAsMeta) : undefined
  if (optionKeys) terminal.textarea?.addEventListener('blur', optionKeys.reset)
  // Each handler sees the key until one keeps it from xterm; the Option switch comes first, for every key
  const keyHandlers = [clipboard.onKey]
  if (optionKeys) keyHandlers.unshift(optionKeys.onKey)
  if (mac) keyHandlers.push(attachLineEditing(terminal, () => options.onInput?.(false)))
  terminal.attachCustomKeyEventHandler((event) => keyHandlers.every((handler) => handler(event)))
  const findBar = createFindBar({
    host: element,
    texts: options.findTexts,
    selection: () => (terminal.hasSelection() ? terminal.getSelection() : ''),
    focusTerminal: () => terminal.focus(),
    async load() {
      const { SearchAddon } = await import('@xterm/addon-search')
      const addon = new SearchAddon({ highlightLimit: HIGHLIGHT_LIMIT })
      terminal.loadAddon({
        activate: () => addon.activate(visibleText(terminal)),
        dispose: () => addon.dispose(),
      })
      return addon
    },
    onShownChange: (shown) => clipboard.holdCopy(shown),
  })
  const drop = attachDrop(element, {
    pathOf: (file) => api.files.pathOf(file),
    paste: (text) => terminal.paste(text),
    focus: () => terminal.focus(),
  })

  // The tab must be visible for xterm to measure the columns; the caller shows it before creating
  fit.fit()
  const id = await api.pty.create({
    cols: terminal.cols,
    rows: terminal.rows,
    ...(options.cwd ? { cwd: options.cwd } : {}),
  })
  terminal.onData((data) => {
    blink?.restart()
    api.pty.write(id, data)
  })
  const programStatus = attachProgramStatus(terminal.parser, {
    reply: (data) => api.pty.write(id, data),
    report: (status) => options.onProgramStatus?.(status),
    child: (child) => options.onProgramChild?.(child),
  })
  const programResume = attachProgramResume(terminal.parser, (report) => {
    void api.pty.resume(id, report).then((resume) => {
      if (resume) options.onProgramResume?.(resume)
    })
  })
  terminal.onKey(({ domEvent: { key } }) => {
    if (!MOVES.test(key)) options.onInput?.(key === 'Enter')
  })
  terminal.onResize(({ cols, rows }) => api.pty.resize(id, cols, rows))
  let lastOutputAt = Date.now()
  let heard = false
  const stopData = api.pty.onData(id, (data) => {
    heard = true
    lastOutputAt = Date.now()
    terminal.write(data)
  })
  const stopExit = api.pty.onExit(id, () => {
    terminal.write(`\r\n${options.exitedText}\r\n`)
    options.onExit()
  })

  // Fits on the next frame: waiting longer lets the content overflow and the scrollbar flickers
  let fitFrame = 0
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(fitFrame)
    fitFrame = requestAnimationFrame(() => {
      if (element.offsetParent !== null && !options.holdFit?.()) fit.fit()
    })
  })
  // The pane, not the tab: a split changes the terminal's width while the tab keeps its own
  observer.observe(element)

  // The fit leaves this strip for xterm's scrollbar (its default width) beside the columns
  const SCROLLBAR = 14
  let lastGrid: PaneGrid | undefined
  function grid(): PaneGrid | undefined {
    const screen = element.querySelector<HTMLElement>('.xterm-screen')
    if (!screen || screen.clientWidth === 0 || terminal.cols === 0 || terminal.rows === 0) {
      return lastGrid
    }
    const style = getComputedStyle(element)
    const pad = (a: string, b: string) => (Number.parseFloat(a) || 0) + (Number.parseFloat(b) || 0)
    lastGrid = {
      cellWidth: screen.clientWidth / terminal.cols,
      cellHeight: screen.clientHeight / terminal.rows,
      frameWidth: pad(style.paddingLeft, style.paddingRight) + SCROLLBAR,
      frameHeight: pad(style.paddingTop, style.paddingBottom),
    }
    return lastGrid
  }

  function rowTexts() {
    const { active } = terminal.buffer
    return Array.from(
      { length: terminal.rows },
      (_, row) => active.getLine(active.viewportY + row)?.translateToString(true) ?? '',
    )
  }

  return {
    element,
    ptyId: id,
    grid,
    lastOutputAt: () => lastOutputAt,
    focus: () => terminal.focus(),
    write: (data) => api.pty.write(id, data),
    writeAtPrompt(data) {
      const started = Date.now()
      const attempt = () => {
        const quiet = heard && Date.now() - lastOutputAt >= PROMPT_QUIET_MS
        if (quiet || Date.now() - started >= PROMPT_WAIT_MS) api.pty.write(id, data)
        else setTimeout(attempt, PROMPT_QUIET_MS)
      }
      attempt()
    },
    paste(text) {
      if (text.includes('\n') && !terminal.modes.bracketedPasteMode) return false
      terminal.paste(text)
      return true
    },
    // A hidden tab has no size: fitting it would leave it one row high until it shows again
    fit: () => {
      if (element.offsetParent !== null) fit.fit()
    },
    setFontSize: (size) => {
      terminal.options.fontSize = size
      lastGrid = undefined
      fit.fit()
    },
    setTheme: (colors) => {
      terminal.options.theme = colors
    },
    // Another font has other cells: measured again and fitted, as a new size is
    setFontFamily: (family) => {
      if (terminal.options.fontFamily === family) return
      terminal.options.fontFamily = family
      lastGrid = undefined
      fit.fit()
    },
    setCursor: (style, blink) => {
      terminal.options.cursorStyle = style
      terminal.options.cursorBlink = blink
    },
    setOptionAsMeta: (mode) => optionKeys?.setMode(mode),
    clear: () => terminal.clear(),
    hasSelection: () => terminal.hasSelection(),
    copySelection: clipboard.copySelection,
    pasteClipboard: () => void clipboard.paste(),
    selectAll: () => terminal.selectAll(),
    writtenRows() {
      const { viewportY, baseY, cursorY } = terminal.buffer.active
      const cursor = baseY + cursorY - viewportY
      return rowTexts().map((text, row) => row === cursor || text.trim() !== '')
    },
    rowTexts,
    onDrawn(listener) {
      const drawn = terminal.onWriteParsed(listener)
      return () => drawn.dispose()
    },
    find: findBar.open,
    dispose() {
      findBar.dispose()
      stopData()
      stopExit()
      observer.disconnect()
      clipboard.dispose()
      drop.dispose()
      programStatus.dispose()
      programResume.dispose()
      blink?.dispose()
      api.pty.kill(id)
      terminal.dispose()
      element.remove()
    },
  }
}
