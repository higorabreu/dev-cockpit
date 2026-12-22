import type { Clock } from '../ports/clock.ts'
import type { AgentEvent } from './tracker.ts'

// The cockpit's own tones, the system's notification sound, or silence (D107)
export const NOTIFICATION_SOUNDS = ['dck', 'system', 'none'] as const
export type NotificationSound = (typeof NOTIFICATION_SOUNDS)[number]

// Rising when an agent waits for the user, like a question; falling when something ended
export type Chime = 'ask' | 'done'

// What a click on a notification opens: the small card on that tab, or the whole window
export const NOTIFICATION_OPENS = ['preview', 'window'] as const

export interface NotificationChoice {
  readonly needsYou: boolean
  readonly finished: boolean
}

// Whether the user wants a notification for this kind of event
export function wantsNotification(event: AgentEvent, choice: NotificationChoice): boolean {
  return event.kind === 'needs-you' ? choice.needsYou : choice.finished
}

export interface SoundPlan {
  // The system plays no sound of its own with the notification
  readonly silent: boolean
  // The cockpit's tone to play, when it plays one
  readonly chime?: Chime
}

export const SILENT: SoundPlan = { silent: true }

export function chimeOf(event: AgentEvent): Chime {
  return event.kind === 'needs-you' ? 'ask' : 'done'
}

// Several tabs that finish together sound once: a sound within the pause after the last one is left out
export function createSoundGate(clock: Clock, pauseMs = 5000) {
  let last = Number.NEGATIVE_INFINITY
  return {
    plan(event: AgentEvent, sound: NotificationSound): SoundPlan {
      if (sound === 'none') return SILENT
      const now = clock.now()
      if (now - last < pauseMs) return SILENT
      last = now
      return sound === 'system' ? { silent: false } : { silent: true, chime: chimeOf(event) }
    },
  }
}
