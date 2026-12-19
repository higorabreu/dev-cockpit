import {
  type HostApi,
  type Subagent,
  type SubagentEvent,
  subagentsAfter,
  type TranscriptUpdate,
} from '@dck/core'
import type { SubagentView } from './subagent-view.ts'

export interface SubagentTabsDeps {
  readonly api: Pick<HostApi, 'subagents'>
  readonly view: SubagentView
  // The element the tab's panes live in, which the view covers
  host(tabId: string): HTMLElement | undefined
  label(tabId: string): string
  now(): number
  // The tabs' subagents changed: the Sessions list draws again
  onChange(): void
}

// Updates that arrive before the window knows which follow they belong to are kept for a few follows
const EARLY_FOLLOWS = 4

// Each tab's running subagents and the one live view: opening a subagent follows its transcript, and going
// back, switching tabs or closing the tab lets the follow go, so nothing is read while nothing shows
export function createSubagentTabs(deps: SubagentTabsDeps) {
  const { api, view } = deps
  const lists = new Map<string, readonly Subagent[]>()
  let current: { tabId: string; key: string; follow?: number; asked: number } | undefined
  let asked = 0
  const early = new Map<number, TranscriptUpdate[]>()

  api.subagents.onUpdate((id, update) => {
    if (current?.follow === id) {
      view.apply(update)
      return
    }
    if (!current || current.follow !== undefined) return
    early.set(id, [...(early.get(id) ?? []), update])
    for (const old of early.keys()) if (early.size > EARLY_FOLLOWS) early.delete(old)
  })

  function unfollow() {
    if (current?.follow !== undefined) api.subagents.unfollow(current.follow)
    early.clear()
  }

  function close() {
    if (!current) return
    unfollow()
    current = undefined
    view.hide()
  }

  function apply(tabId: string, event: SubagentEvent) {
    const before = lists.get(tabId) ?? []
    const after = subagentsAfter(before, event)
    if (after === before) return
    if (after.length === 0) lists.delete(tabId)
    else lists.set(tabId, after)
    const shown = current?.tabId === tabId ? current.key : undefined
    if (shown && !after.some((item) => item.key === shown)) view.finish(deps.now())
    deps.onChange()
  }

  async function open(tabId: string, key: string): Promise<boolean> {
    const subagent = lists.get(tabId)?.find((item) => item.key === key)
    const into = deps.host(tabId)
    if (!subagent?.transcript || !into) return false
    unfollow()
    asked += 1
    const ask = asked
    current = { tabId, key, asked: ask }
    view.show(into, { tab: deps.label(tabId), subagent })
    const follow = await api.subagents.follow(subagent.transcript)
    // Closed or replaced while the host answered: that follow is let go at once
    if (current?.asked !== ask) {
      if (follow !== undefined) api.subagents.unfollow(follow)
      return false
    }
    if (follow === undefined) return true
    current = { ...current, follow }
    for (const update of early.get(follow) ?? []) view.apply(update)
    early.clear()
    return true
  }

  return {
    list: (tabId: string): readonly Subagent[] => lists.get(tabId) ?? [],
    apply,
    open,
    close,
    shownOn: (tabId: string) => current?.tabId === tabId,
    // The tab closed: its subagents and its view go with it
    forget(tabId: string) {
      if (current?.tabId === tabId) close()
      lists.delete(tabId)
    },
    // The view takes the keys when it covers the tab
    focus(tabId: string): boolean {
      if (current?.tabId !== tabId) return false
      view.focus()
      return true
    },
  }
}

export type SubagentTabs = ReturnType<typeof createSubagentTabs>
