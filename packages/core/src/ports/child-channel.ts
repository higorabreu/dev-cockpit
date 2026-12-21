import type { Transport } from '../ipc/client.ts'
import type { Unsubscribe } from './pty.ts'

// A child process the parent talks to over a private channel, such as the extension host (D112). The
// channel belongs to the two processes alone: no other process can connect to it and pose as either
export interface ChildChannel {
  readonly transport: Transport
  // Ends the process at once, as for one that stopped answering
  kill(): void
  // The process ended, by itself, by `kill` or because it could not start
  onExit(listener: () => void): Unsubscribe
}

export interface ChildChannelOptions {
  // The script the child runs, with the parent's own binary
  readonly script: string
  readonly args: readonly string[]
  // The whole environment of the child, not added to the parent's
  readonly env: Readonly<Record<string, string>>
}
