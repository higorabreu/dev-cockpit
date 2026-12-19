export interface TabNotification {
  readonly title: string
  readonly body: string
  // Tab the notification click leads to
  readonly tabId: string
  // A PNG as a data URL: the tab's mascot with the face of what happened
  readonly icon?: string
  // The system plays no sound: the user chose silence, or the cockpit plays its own tone
  readonly silent?: boolean
}

export interface Notifier {
  notify(notification: TabNotification): void
}
