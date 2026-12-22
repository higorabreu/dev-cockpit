// The system keeps a notification on screen for a few seconds; past them the key follows who waits longest
const RECENT_MS = 10_000

// The tab the user has just been told about: the preview's key right after a notification opens that one
export function createRecentNotice(now: () => number) {
  let last: { readonly tabId: string; readonly at: number } | undefined
  return {
    shown(tabId: string) {
      last = { tabId, at: now() }
    },
    tab: () => (last && now() - last.at < RECENT_MS ? last.tabId : undefined),
  }
}
