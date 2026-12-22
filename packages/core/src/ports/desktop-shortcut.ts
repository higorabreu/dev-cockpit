// Key registered in the system itself, which restores it on every login
export interface DesktopShortcut {
  // False when the key is invalid, already in use or the system refused it
  bind(accelerator: string): Promise<boolean>
  // Takes the key out of the system, so nothing answers to it
  unbind(): Promise<void>
}
