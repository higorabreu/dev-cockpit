import type { Translate } from '../i18n/translator.ts'
import { formatDuration } from './duration.ts'
import type { AgentEvent } from './tracker.ts'

// GNOME turns a line feed in a notification into a space, and keeps Unicode's own line separator
const NEW_LINE = '\u2028'
const TITLE_LENGTH = 200

export interface NotificationText {
  readonly title: string
  readonly body: string
}

// An agent that asks, an agent's turn, or a long command the shell ran, each in its own words
function whatHappened(event: AgentEvent, t: Translate): string {
  if (event.kind === 'needs-you') return t('notify.needsYou')
  const duration = formatDuration(event.durationMs)
  if (event.source === 'agent') return t('notify.agentAnswered', { duration })
  if (event.process === '') return t('notify.finishedUnknown', { duration })
  return t('notify.finished', { process: event.process, duration })
}

// The tab, what happened in it, and under it what a key does. The system names the app by itself
export function notificationText(
  event: AgentEvent,
  tab: string,
  t: Translate,
  hint?: string,
): NotificationText {
  const lines = [whatHappened(event, t), ...(hint ? [hint] : [])]
  return { title: tab.slice(0, TITLE_LENGTH), body: lines.join(NEW_LINE) }
}
