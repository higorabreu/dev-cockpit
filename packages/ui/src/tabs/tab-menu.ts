import { keys } from '../kit/keys.ts'
import { watchOverflow } from '../kit/scrollbar.ts'
import { h } from '../panel/dom.ts'

export interface MenuAction {
  readonly label: string
  readonly enabled: boolean
  // The shortcut that does the same, shown beside the label as the hold menu shows it
  readonly key?: string
  // A word beside the label in the muted color, such as the folder that tells two files of one name apart
  readonly detail?: string
  run(): void
}

export interface MenuOptions {
  // `end` puts the menu's right edge at x, to line it up with the control that opened it
  readonly align?: 'start' | 'end'
  // A line above the items that says why they are offered; read, never focused
  readonly caption?: string
  // Opened by a click with the focus in the terminal: the first item takes the focus without its ring, as a
  // right click on a tab gives it, since a text field's focus would pass its ring on to the item
  readonly pointer?: boolean
  // Items under a divider that stay in view while a long list above them scrolls (Save, Close file)
  readonly footer?: readonly MenuAction[]
  // A row of colors under the items, one of them chosen (the session mascot's helmet)
  readonly swatches?: MenuSwatches
}

export interface MenuSwatches {
  readonly label: string
  readonly colors: readonly { readonly id: string; readonly name: string; readonly color: string }[]
  readonly selected: string
  pick(id: string): void
}

// One opening of the menu: closing it does nothing once the menu has been opened again for another use
export interface MenuHandle {
  close(): void
}

// Between the menu and the point or the bar it opens from, and between the menu and the window's edge
const GAP = 6
const EDGE = 4

export interface MenuRequest {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  // Opens above the point by choice; it goes to the other side when only that one has room
  readonly above: boolean
  readonly align?: 'start' | 'end'
}

export interface MenuPlace {
  readonly left: number
  readonly top: number
  // Set when the menu fits neither below nor above: it takes the window's height and its list scrolls
  readonly maxHeight?: number
  // The point inside the menu nearest to where it opened, which it grows from
  readonly origin: { readonly x: number; readonly y: number }
}

// Where the menu goes: on the side asked when it fits, else on the other one, else over the whole
// window's height, never past its edges
export function placeMenu(
  request: MenuRequest,
  view: { width: number; height: number },
): MenuPlace {
  const { x, y, width, height } = request
  const start = request.align === 'end' ? x - width : x
  const left = Math.max(EDGE, Math.min(start, view.width - width - EDGE))
  const below = y + GAP
  const above = y - GAP - height
  const fitsBelow = below + height <= view.height - EDGE
  const fitsAbove = above >= EDGE
  const at = (top: number, maxHeight?: number) => ({
    left,
    top,
    ...(maxHeight === undefined ? {} : { maxHeight }),
    origin: { x: clamp(x - left, width), y: clamp(y - top, maxHeight ?? height) },
  })
  if (request.above ? fitsAbove : fitsBelow) return at(request.above ? above : below)
  if (request.above ? fitsBelow : fitsAbove) return at(request.above ? below : above)
  return at(EDGE, Math.max(0, view.height - 2 * EDGE))
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max))

// One stop for the arrows above and below: the chosen color; Left and Right move along the row
function swatchRow(swatches: MenuSwatches, close: () => void): HTMLElement {
  const row = h('div', {
    class: 'menu-swatches',
    role: 'radiogroup',
    'aria-label': swatches.label,
  })
  const buttons = swatches.colors.map(({ id, name, color }) => {
    const chosen = id === swatches.selected
    const button = h('button', {
      type: 'button',
      class: 'menu-swatch',
      role: 'radio',
      'aria-checked': String(chosen),
      'aria-label': name,
      'data-tip': name,
      tabindex: chosen ? '0' : '-1',
    })
    button.style.setProperty('--swatch', color)
    button.addEventListener('click', () => {
      close()
      swatches.pick(id)
    })
    return button
  })
  row.addEventListener('keydown', (event) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (step === 0) return
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[(index + step + buttons.length) % buttons.length]?.focus()
    event.preventDefault()
    event.stopPropagation()
  })
  row.append(...buttons)
  return h(
    'div',
    { class: 'menu-swatch-group' },
    h('div', { class: 'menu-label' }, swatches.label),
    row,
  )
}

const STEPS: Record<string, (index: number, count: number) => number> = {
  ArrowDown: (index, count) => (index + 1) % count,
  ArrowUp: (index, count) => (index - 1 + count) % count,
  Home: () => 0,
  End: (_index, count) => count - 1,
}

function menuItem(action: MenuAction, close: () => void): HTMLButtonElement {
  const item = document.createElement('button')
  item.type = 'button'
  item.setAttribute('role', 'menuitem')
  if (action.key === undefined && action.detail === undefined) item.textContent = action.label
  else {
    const label = document.createElement('span')
    label.textContent = action.label
    item.append(label)
    if (action.detail !== undefined) item.append(h('span', { class: 'menu-detail' }, action.detail))
    if (action.key !== undefined) item.append(keys(action.key, 'compact'))
  }
  item.disabled = !action.enabled
  item.addEventListener('click', () => {
    close()
    action.run()
  })
  return item
}

// Small context menu (a tab, a folder in the terminal); closes on outside click or Esc. In a short window
// its list scrolls while the caption and the footer stay
export function createTabMenu(element: HTMLElement) {
  const list = h('div', { class: 'menu-list scroll', role: 'none' })
  const divider = h('div', { class: 'menu-divider', role: 'separator' })
  const footer = h('div', { class: 'menu-footer', role: 'none' })
  watchOverflow(list)
  // Where the focus goes back when the menu closes without running anything else
  let restore: (() => void) | undefined
  let openings = 0

  const close = () => {
    if (element.hidden) return
    element.hidden = true
    const back = restore
    restore = undefined
    back?.()
  }

  // The swatch row counts once, by its focused or chosen color
  const items = () =>
    [...element.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter(
      (button) =>
        button.getAttribute('role') !== 'radio' ||
        (button.parentElement?.contains(document.activeElement)
          ? button === document.activeElement
          : button.getAttribute('aria-checked') === 'true'),
    )

  window.addEventListener(
    'mousedown',
    (event) => {
      if (!element.hidden && !element.contains(event.target as Node)) close()
    },
    true,
  )
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || element.hidden) return
      close()
      event.preventDefault()
      event.stopPropagation()
    },
    true,
  )
  // Enter and Space press the focused item as any button does
  element.addEventListener('keydown', (event) => {
    const step = STEPS[event.key]
    const enabled = items()
    if (!step || enabled.length === 0) return
    const index = enabled.indexOf(document.activeElement as HTMLButtonElement)
    const next = enabled[step(Math.max(index, 0), enabled.length)]
    next?.focus()
    next?.scrollIntoView({ block: 'nearest' })
    event.preventDefault()
  })

  return {
    isOpen: () => !element.hidden,
    close,
    open(
      actions: readonly MenuAction[],
      x: number,
      y: number,
      above: boolean,
      onClose?: () => void,
      options: MenuOptions = {},
    ): MenuHandle {
      openings += 1
      const opening = openings
      const caption =
        options.caption === undefined
          ? []
          : [h('div', { class: 'menu-caption', id: 'tab-menu-caption' }, options.caption)]
      if (options.caption === undefined) element.removeAttribute('aria-labelledby')
      else element.setAttribute('aria-labelledby', 'tab-menu-caption')
      const footerActions = options.footer ?? []
      list.replaceChildren(...actions.map((action) => menuItem(action, close)))
      footer.replaceChildren(...footerActions.map((action) => menuItem(action, close)))
      // Seen hidden by the style first, so a menu opened again over itself (a right click on another tab)
      // grows again from its new place (styles/tab-notice-and-menu.css)
      element.hidden = true
      element.getBoundingClientRect()
      element.replaceChildren(
        ...caption,
        list,
        ...(options.swatches
          ? [
              h('div', { class: 'menu-divider', role: 'separator' }),
              swatchRow(options.swatches, close),
            ]
          : []),
        ...(footerActions.length > 0 ? [divider, footer] : []),
      )
      element.hidden = false
      restore = onClose
      // Measured at its natural height: a cap from the last opening would hide how tall it is now
      element.style.maxHeight = ''
      const { width, height } = element.getBoundingClientRect()
      const place = placeMenu(
        { x, y, width, height, above, ...(options.align ? { align: options.align } : {}) },
        { width: window.innerWidth, height: window.innerHeight },
      )
      element.style.left = `${place.left}px`
      element.style.top = `${place.top}px`
      element.style.transformOrigin = `${place.origin.x}px ${place.origin.y}px`
      if (place.maxHeight !== undefined) element.style.maxHeight = `${place.maxHeight}px`
      list.scrollTop = 0
      // Otherwise the browser decides, so a menu opened from the keyboard keeps its ring
      items()[0]?.focus(options.pointer ? { focusVisible: false } : undefined)
      return {
        close: () => {
          if (opening === openings) close()
        },
      }
    },
  }
}
