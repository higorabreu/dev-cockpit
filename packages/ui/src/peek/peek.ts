import type { AttentionKind, HelmetColor, MascotState, PeekChange, Translate } from '@dck/core'
import { createAnswerWatch } from './answer-watch.ts'
import { createPeekCard } from './peek-card.ts'
import { sliceOf } from './slice.ts'

// The user sees the agent take the answer before the card leaves
const LEAVE_MS = 700
const GAP_PX = 8
// A window manager may give the card another size: it slides in anyway
const SIZE_WAIT_MS = 120
const STATE_TEXT = {
  'needs-you': 'sessions.needsYou',
  finished: 'peek.finished',
  sent: 'peek.sent',
} as const

export interface PeekTerminal {
  readonly element: HTMLElement
  writtenRows(): readonly boolean[]
  // Runs after each batch of output is on the grid
  onDrawn(listener: () => void): () => void
  fit(): void
}

export interface PeekDependencies {
  readonly t: Translate
  readonly app: HTMLElement
  readonly now: () => number
  keys(): { readonly open: string; readonly close?: string }
  // The card leaves, or the whole window takes its place
  end(expand: boolean): void
  activeTab(): string | undefined
  label(tabId: string): string
  helmet(tabId: string): HelmetColor
  // The face of a tab nobody marked, from what its agent is doing
  face(tabId: string): MascotState
  // Brings a tab forward in the whole window, with its terminal in front
  activate(tabId: string): void
  // Shows a tab's terminal by itself, over the review, the file or whatever its tab has open
  show(tabId: string): void
  // The tab shows again what it had open
  release(tabId: string): void
  // The tab in front before the card, as it was
  giveBack(tabId: string): void
  terminal(tabId: string): PeekTerminal | undefined
  attention(tabId: string): AttentionKind | undefined
  nextUnseen(currentId?: string): string | undefined
  // The tab a notification has just named, while it still waits
  noticed(): string | undefined
  // The tabs whose agent needs the user, oldest first
  needing(): readonly string[]
  // The interface's own keys act on what the card does not show
  holdKeys(held: boolean): void
}

export function createPeek(deps: PeekDependencies) {
  const { app } = deps
  // The tab in front before the card, given back when it leaves
  let previous: string | undefined
  // The last tab the card showed: with nobody waiting, the conversation to go back to
  let latest: string | undefined
  let shown: { readonly tabId: string; kind: AttentionKind | 'sent' | undefined } | undefined
  let stopDrawn: (() => void) | undefined
  // The rows of the terminal shown, moved over its empty ones
  let moved: readonly HTMLElement[] = []
  let leaving: ReturnType<typeof setTimeout> | undefined

  const card = createPeekCard(deps.t, {
    show: (tabId) => {
      if (tabId !== shown?.tabId) showTab(tabId)
    },
    open: () => deps.end(true),
    close: () => slideOut(),
  })
  app.before(card.element)

  // Only a card that leaves by itself, by its button or by a click around it slides out; its key hides the window at once
  function slideOut() {
    document.body.dataset.peekLeaving = ''
    const done = () => deps.end(false)
    const [slide] = document.body.getAnimations()
    if (slide) void slide.finished.then(done, done)
    else done()
  }

  const watch = createAnswerWatch({
    now: deps.now,
    onAnswered() {
      if (shown) shown.kind = 'sent'
      draw()
      clearTimeout(leaving)
      leaving = setTimeout(() => {
        const [next] = waiting()
        if (next) showTab(next)
        else slideOut()
      }, LEAVE_MS)
    },
  })

  const waiting = () => deps.needing().filter((id) => id !== shown?.tabId)

  function faceOf(tabId: string): MascotState {
    if (shown?.tabId !== tabId) return 'needs-you'
    if (shown.kind === 'sent') return 'working'
    if (shown.kind === 'finished') return 'done'
    return shown.kind ?? deps.face(tabId)
  }

  function draw() {
    if (!shown) return
    const { open, close } = deps.keys()
    card.show({
      label: deps.label(shown.tabId),
      text: shown.kind ? deps.t(STATE_TEXT[shown.kind]) : '',
      heads: [shown.tabId, ...waiting()].map((tabId) => ({
        tabId,
        label: deps.label(tabId),
        helmet: deps.helmet(tabId),
        state: faceOf(tabId),
      })),
      shownId: shown.tabId,
      openKey: open,
      ...(close ? { closeKey: close } : {}),
    })
  }

  function place() {
    const terminal = shown && deps.terminal(shown.tabId)
    const screen = terminal?.element.querySelector<HTMLElement>('.xterm-screen')
    const rows = [...(screen?.querySelectorAll<HTMLElement>('.xterm-rows > div') ?? [])]
    const cell = rows[0]?.offsetHeight
    if (!terminal || !screen || !cell) return
    const top = screen.getBoundingClientRect().top - app.getBoundingClientRect().top
    const room = card.room()
    const { shift, clip, down } = sliceOf({
      room: room.bottom - room.top - GAP_PX,
      top,
      cell,
      written: terminal.writtenRows(),
      gap: GAP_PX,
    })
    app.style.transform = `translateY(${room.top - shift}px)`
    app.style.clipPath = `inset(${clip}px 0 0 0)`
    rows.forEach((row, index) => {
      const by = down[index] ?? 0
      row.style.transform = by > 0 ? `translateY(${by * cell}px)` : ''
    })
    moved = rows
  }

  function unfold() {
    for (const row of moved) row.style.transform = ''
    moved = []
  }

  function showTab(tabId: string) {
    stopDrawn?.()
    unfold()
    if (shown) deps.release(shown.tabId)
    const kind = deps.attention(tabId)
    shown = { tabId, kind }
    latest = tabId
    deps.show(tabId)
    watch.start(kind === 'needs-you')
    stopDrawn = deps.terminal(tabId)?.onDrawn(() => {
      place()
      watch.output()
    })
    draw()
    // The first draw gives the card its size, the second time the terminal has the card's width
    deps.terminal(tabId)?.fit()
    place()
  }

  // The page is pinned to the docked size until the window has it again: laid out in the card's, every
  // terminal would shrink to it and grow back
  let docked = { width: 0, height: 0 }
  let left = { width: 0, height: 0 }
  function release() {
    const { innerWidth: width, innerHeight: height } = window
    const whole = width >= docked.width && height >= docked.height
    // Another monitor may dock it smaller than before: any size but the card's is the whole window's
    const still = width === left.width && height === left.height
    if (shown || (still && !whole)) return
    delete document.body.dataset.peekGone
    for (const side of ['width', 'height', 'left', 'right', 'bottom'] as const) app.style[side] = ''
    window.removeEventListener('resize', release)
  }

  // A frame drawn for the whole window lands misplaced in the card's, so the slide waits for its size
  function slideIn({ width, height }: { readonly width: number; readonly height: number }) {
    const begin = () => {
      window.removeEventListener('resize', sized)
      clearTimeout(late)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (shown) document.body.dataset.peekIn = ''
        }),
      )
    }
    const sized = () => {
      if (window.innerWidth <= width && window.innerHeight <= height) begin()
    }
    const late = setTimeout(begin, SIZE_WAIT_MS)
    window.addEventListener('resize', sized)
    sized()
  }

  function open(change: Extract<PeekChange, { kind: 'opened' }>) {
    const { card: spot, docked: size, tabId } = change
    if (shown) return
    previous = deps.activeTab()
    const named = tabId && deps.terminal(tabId) ? tabId : deps.noticed()
    const waits = named ?? deps.nextUnseen()
    const target = waits ?? (latest && deps.terminal(latest) ? latest : previous)
    if (!target) return
    docked = size
    delete document.body.dataset.peekGone
    document.body.dataset.peek = ''
    app.style.left = `${spot.left}px`
    app.style.right = 'auto'
    app.style.bottom = 'auto'
    app.style.height = `${size.height}px`
    app.style.width = `${spot.width}px`
    card.place(spot)
    window.removeEventListener('resize', release)
    window.addEventListener('resize', place)
    deps.holdKeys(true)
    showTab(target)
    slideIn(change.window)
  }

  function leave(restore: boolean) {
    if (!shown) return
    clearTimeout(leaving)
    watch.stop()
    stopDrawn?.()
    stopDrawn = undefined
    const { tabId } = shown
    const terminal = deps.terminal(tabId)
    shown = undefined
    deps.release(tabId)
    window.removeEventListener('resize', place)
    window.addEventListener('resize', release)
    delete document.body.dataset.peek
    delete document.body.dataset.peekLeaving
    delete document.body.dataset.peekIn
    app.style.left = ''
    app.style.width = `${docked.width}px`
    unfold()
    app.style.transform = ''
    app.style.clipPath = ''
    card.hide()
    // Its docked width back while the window is still hidden, so the agent draws again out of sight
    terminal?.fit()
    deps.holdKeys(false)
    left = { width: window.innerWidth, height: window.innerHeight }
    // A window shows its last frame until the page draws another, so nothing of the card is left on it,
    // hidden or grown to the whole window
    document.body.dataset.peekGone = ''
    if (!restore) {
      latest = undefined
      deps.activate(tabId)
    } else if (previous) deps.giveBack(previous)
    release()
  }

  return {
    apply(change: PeekChange) {
      if (change.kind === 'opened') open(change)
      else if (change.kind === 'whole') {
        const next = change.tabId ?? deps.nextUnseen(deps.activeTab())
        if (next && deps.terminal(next)) deps.activate(next)
      } else if (change.kind === 'tab') {
        if (change.tabId !== shown?.tabId && deps.terminal(change.tabId)) showTab(change.tabId)
      } else leave(change.kind === 'closed')
    },
    // A key typed in a tab's terminal
    key(tabId: string, enter: boolean) {
      if (shown?.tabId === tabId) watch.key(enter)
    },
    // A tab's agent said what it is doing
    agentMoved(tabId: string, working: boolean) {
      if (!shown) return
      if (shown.tabId === tabId) {
        const kind = deps.attention(tabId)
        if (kind === 'needs-you' && shown.kind !== kind) {
          // A new question before the card left
          clearTimeout(leaving)
          shown.kind = kind
          watch.start(true)
        }
        if (working) watch.working()
      }
      draw()
    },
  }
}
