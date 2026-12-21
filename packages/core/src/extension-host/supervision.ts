// The host's deadlines (D112). A missed start or activation, or a ping with no answer after a call's
// deadline, counts as a crash
export interface HostLimits {
  // `host.initialize`, then each `extension.activate`
  readonly startMs: number
  readonly callMs: number
  // How long a host that let a call pass its deadline has to answer a ping before it is killed
  readonly pingMs: number
  // The host exits after this long with no call; the views serve their stored lists meanwhile
  readonly idleMs: number
  // Each extension's `deactivate()` at shutdown
  readonly deactivateMs: number
}

export const HOST_LIMITS: HostLimits = {
  startMs: 10_000,
  callMs: 30_000,
  pingMs: 5_000,
  idleMs: 10 * 60_000,
  deactivateMs: 2_000,
}

// VS Code stops its host at the third crash in 5 minutes; the backoff is Orca's supervisor's
const CRASH_WINDOW_MS = 5 * 60_000
const RESTART_DELAYS_MS = [500, 2_000, 5_000]

export type AfterCrash =
  { readonly kind: 'restart'; readonly delayMs: number } | { readonly kind: 'stop' }

// Adds a crash at `now` to the history and says what follows: a restart after a delay that grows with the
// crashes of the last 5 minutes, or a stop at the 4th
export function recordCrash(
  crashes: readonly number[],
  now: number,
): { readonly crashes: readonly number[]; readonly next: AfterCrash } {
  const recent = [...crashes.filter((time) => now - time < CRASH_WINDOW_MS), now]
  const delayMs = RESTART_DELAYS_MS[recent.length - 1]
  return {
    crashes: recent,
    next: delayMs === undefined ? { kind: 'stop' } : { kind: 'restart', delayMs },
  }
}
