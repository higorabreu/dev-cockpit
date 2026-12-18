import type { HostApi } from '@dck/core'
import type { Terminal } from '@xterm/xterm'
import type { Keymap } from '../platform/keymap.ts'

const COPY_DELAY_MS = 150

export interface ClipboardOptions {
  // On Linux the browser already pastes the primary selection on a middle click; pasting again doubles it
  readonly nativeMiddlePaste: boolean
  readonly keymap: Pick<Keymap, 'clipboard' | 'keyboard'>
  // A Mac's secondary click (a two-finger tap or Ctrl+click) opens this menu at the pointer
  openMenu(x: number, y: number): void
}

type ClipboardTerminal = Pick<
  Terminal,
  'hasSelection' | 'getSelection' | 'paste' | 'onSelectionChange' | 'modes' | 'focus'
>

// Selecting copies; right and middle click paste, except a Mac's secondary click, which opens the menu;
// the keymap's copy and paste keys, Ctrl+Shift+C and V as in other terminals (the Mac's Edit menu gives
// Cmd+C and V)
export function attachClipboard(
  terminal: ClipboardTerminal,
  element: HTMLElement,
  clipboard: HostApi['clipboard'],
  onCopied: (text: string) => void,
  options: ClipboardOptions,
) {
  const copySelection = () => {
    if (!terminal.hasSelection()) return
    const text = terminal.getSelection()
    void clipboard.writeText(text).then(() => onCopied(text))
  }
  const paste = async () => terminal.paste(await clipboard.readText())

  let pressed = false
  // While the find bar shows, the matches it selects are not the user's selection
  let held = false
  let timer: ReturnType<typeof setTimeout> | undefined
  // The window outlives the tab: its listener must go with the terminal, or it keeps the closed tab alive
  const detach = new AbortController()
  const mac = options.keymap.keyboard === 'mac'

  // Ctrl+click is the Mac's secondary click: xterm would take it as a click, clearing the selection the
  // menu copies and reporting it to a program that reads the mouse
  if (mac)
    element.addEventListener(
      'mousedown',
      (event) => {
        if (event.button === 0 && event.ctrlKey && !event.metaKey) event.stopPropagation()
      },
      true,
    )
  // A program that reads the mouse never gets the right or middle button: they paste here (D14) and Claude
  // Code pastes on them by itself, so the text came twice. The press does what xterm's does, minus the report
  element.addEventListener(
    'mousedown',
    (event) => {
      if (event.button !== 1 && event.button !== 2) return
      if (terminal.modes.mouseTrackingMode === 'none') return
      event.stopPropagation()
      event.preventDefault()
      terminal.focus()
    },
    true,
  )
  element.addEventListener('mousedown', (event) => {
    if (event.button === 0) pressed = true
  })
  // mouseup is listened for on the window: releasing the button outside the terminal does not reach the element
  window.addEventListener(
    'mouseup',
    () => {
      if (!pressed) return
      pressed = false
      copySelection()
    },
    { signal: detach.signal },
  )
  terminal.onSelectionChange(() => {
    if (pressed || held) return
    clearTimeout(timer)
    timer = setTimeout(copySelection, COPY_DELAY_MS)
  })
  element.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    if (mac) options.openMenu(event.clientX, event.clientY)
    else void paste()
  })
  element.addEventListener('auxclick', (event) => {
    if (event.button !== 1 || options.nativeMiddlePaste) return
    event.preventDefault()
    void paste()
  })

  // Keys xterm must not send to the shell: the copy and paste keys; false keeps them from xterm
  function onKey(event: KeyboardEvent): boolean {
    if (event.type !== 'keydown') return true
    const action = options.keymap.clipboard(event)
    if (action === 'copy' && terminal.hasSelection()) {
      copySelection()
      return false
    }
    if (action === 'paste') {
      // Chromium pastes on Ctrl+Shift+V by itself too; without this the text arrives twice
      event.preventDefault()
      void paste()
      return false
    }
    return true
  }

  function holdCopy(hold: boolean) {
    held = hold
    clearTimeout(timer)
  }

  function dispose() {
    detach.abort()
    clearTimeout(timer)
  }

  return { copySelection, paste, onKey, holdCopy, dispose }
}
