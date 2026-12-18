import type {
  ConversationAgent,
  ConversationQuery,
  PastConversation,
} from '../ports/agent-history.ts'
import { UUID } from './transcript-text.ts'

// Case and accents do not count, so a word typed without its accents still finds it
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

const trimmed = (path: string) => path.replace(/(?<=.)[\\/]+$/, '')
// A Windows path names the same folder whatever the case of its letters
const comparable = (path: string) => (/^[A-Za-z]:[\\/]/.test(path) ? path.toLowerCase() : path)

// The folder itself or one below it; a sibling that only starts with the same name is not
export function isWithin(path: string, folder: string): boolean {
  const inner = comparable(trimmed(path))
  const outer = comparable(trimmed(folder))
  if (inner === outer) return true
  const separator = /[\\/]$/.test(outer) ? '' : inner.charAt(outer.length)
  return inner.startsWith(outer) && (separator === '/' || separator === '\\' || separator === '')
}

export const folderName = (path: string) => trimmed(path).split(/[\\/]/).at(-1) ?? path

export function matchesConversation(
  conversation: PastConversation,
  prompt: string,
  query: ConversationQuery,
): boolean {
  if (query.within !== undefined) {
    if (!conversation.cwd || !isWithin(conversation.cwd, query.within)) return false
  }
  const words = fold(query.search).split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const text = fold(
    [
      conversation.title,
      prompt,
      conversation.cwd ? folderName(conversation.cwd) : '',
      conversation.branch ?? '',
    ].join(' '),
  )
  return words.every((word) => text.includes(word))
}

// The program each agent runs as, which is also how a row names it: short, and what the user types
export const AGENT_COMMANDS: Readonly<Record<ConversationAgent, string>> = {
  'claude-code': 'claude',
  codex: 'codex',
}

const RESUME: Readonly<Record<ConversationAgent, (id: string) => string>> = {
  'claude-code': (id) => `${AGENT_COMMANDS['claude-code']} --resume ${id}`,
  codex: (id) => `${AGENT_COMMANDS.codex} resume ${id}`,
}

// The agent to start when the user does not name one: the one of their latest conversation in the folder,
// else anywhere, else Claude Code
export function preferredAgent(
  inFolder: PastConversation | undefined,
  anywhere: PastConversation | undefined,
): ConversationAgent {
  return inFolder?.agent ?? anywhere?.agent ?? 'claude-code'
}

// What to type in a new terminal to go back to the conversation; only an id that is a UUID is ever typed
export function resumeCommand(
  conversation: Pick<PastConversation, 'agent' | 'id'>,
): string | undefined {
  return UUID.test(conversation.id) ? RESUME[conversation.agent](conversation.id) : undefined
}
