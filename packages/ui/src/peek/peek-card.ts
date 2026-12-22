import type { HelmetColor, MascotState, Translate } from '@dck/core'
import { createMascot, setMascotState } from '../mascot/mascot.ts'
import { h, icon } from '../panel/dom.ts'

export interface PeekHead {
  readonly tabId: string
  readonly label: string
  readonly helmet: HelmetColor
  readonly state: MascotState
}

export interface PeekCardState {
  readonly label: string
  readonly text: string
  // The tab shown and the others that wait, in the order they sit on the edge
  readonly heads: readonly PeekHead[]
  readonly shownId: string
  readonly openKey: string
  readonly closeKey?: string
}

export interface PeekCardActions {
  show(tabId: string): void
  open(): void
  close(): void
}

const EXPAND_ICON = '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>'
const CLOSE_ICON = '<path d="M6 6l12 12M18 6L6 18"/>'

// The card around the slice of a terminal: a header, and over its edge the mascot of every agent that waits,
// the one shown standing taller. A click on another brings its terminal
export function createPeekCard(t: Translate, actions: PeekCardActions) {
  const label = h('span', { class: 'peek-label' })
  const text = h('span', { class: 'peek-state', role: 'status' })
  const open = h('button', { type: 'button', class: 'peek-action' }, icon(EXPAND_ICON, 15))
  const close = h('button', { type: 'button', class: 'peek-action' }, icon(CLOSE_ICON, 15))
  open.addEventListener('click', actions.open)
  close.addEventListener('click', actions.close)
  const header = h('div', { class: 'peek-header' }, label, text, open, close)
  const heads = h('div', { class: 'peek-heads' })
  const card = h('div', { class: 'peek-card' }, header)
  const box = h('div', { class: 'peek-box' }, heads, card)
  const element = h('div', { id: 'peek', hidden: true }, box)
  // The window may be wider than the card, and what is clear there still takes the click
  element.addEventListener('mousedown', (event) => {
    if (event.target === element) actions.close()
  })
  const drawn = new Map<string, { button: HTMLElement; mascot: SVGSVGElement }>()

  function name(button: HTMLElement, text: string, key?: string) {
    button.setAttribute('aria-label', text)
    button.dataset.tip = text
    if (key) button.dataset.tipKey = key
    else delete button.dataset.tipKey
  }

  function headOf({ tabId, helmet, state }: PeekHead) {
    const known = drawn.get(tabId)
    if (known) return known
    // They stand at the card's left end, so its terminal is at their right, and under the window's top edge
    const mascot = createMascot(state, helmet, {
      terminal: 'right',
      arrives: true,
      grounded: true,
    })
    const button = h('button', { type: 'button', class: 'peek-head' })
    button.append(mascot)
    button.addEventListener('click', () => actions.show(tabId))
    const made = { button, mascot }
    drawn.set(tabId, made)
    return made
  }

  return {
    element,
    place({ left, width }: { readonly left: number; readonly width: number }) {
      box.style.left = `${left}px`
      box.style.width = `${width}px`
    },
    // Where the terminal goes, from the window's top, whatever the card's slide is at
    room: () => ({
      top: card.offsetTop + header.offsetTop + header.offsetHeight,
      bottom: card.offsetTop + card.offsetHeight,
    }),
    show(state: PeekCardState) {
      label.textContent = state.label
      text.textContent = state.text
      name(open, t('peek.open'), state.openKey)
      name(close, t('peek.close'), state.closeKey)
      const kept = new Set(state.heads.map((head) => head.tabId))
      for (const [tabId, { button }] of drawn) {
        if (kept.has(tabId)) continue
        button.remove()
        drawn.delete(tabId)
      }
      for (const head of state.heads) {
        const { button, mascot } = headOf(head)
        setMascotState(mascot, head.state)
        button.setAttribute('aria-label', head.label)
        // The header already names the one shown
        if (head.tabId === state.shownId) delete button.dataset.tip
        else button.dataset.tip = head.label
        button.setAttribute('aria-pressed', String(head.tabId === state.shownId))
        if (!button.isConnected) heads.append(button)
      }
      element.hidden = false
    },
    hide() {
      element.hidden = true
      heads.replaceChildren()
      drawn.clear()
    },
  }
}
