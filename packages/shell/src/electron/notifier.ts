import type { Notifier } from '@dck/core'

export interface NotificationHandle {
  on(event: 'click' | 'close', listener: () => void): void
  show(): void
  close(): void
}

export interface NotificationApi {
  isSupported(): boolean
  create(options: {
    title: string
    body: string
    icon?: string
    silent?: boolean
  }): NotificationHandle
}

export function createElectronNotifier(
  api: NotificationApi,
  onClick: (tabId: string) => void,
): Notifier & { clear(): void } {
  // Electron discards a notification with no reference before the click; keeps it until it closes
  const alive = new Map<string, NotificationHandle>()

  return {
    notify({ title, body, tabId, icon, silent }) {
      if (!api.isSupported()) return
      const handle = api.create({
        title,
        body,
        ...(icon ? { icon } : {}),
        ...(silent ? { silent } : {}),
      })
      const forget = () => {
        if (alive.get(tabId) === handle) alive.delete(tabId)
      }
      // One per tab: what the tab says now takes the place of what it said before
      alive.get(tabId)?.close()
      alive.set(tabId, handle)
      handle.on('click', () => {
        forget()
        onClick(tabId)
      })
      handle.on('close', forget)
      handle.show()
    },
    // What they announced is on screen now, under them
    clear() {
      for (const handle of [...alive.values()]) handle.close()
      alive.clear()
    },
  }
}
