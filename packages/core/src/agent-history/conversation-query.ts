import {
  type ConversationAgent,
  type ConversationQuery,
  conversationAgents,
  type PastConversation,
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

// The words between the program and the conversation id in each agent's resume command
const RESUME_WORD: Readonly<Record<ConversationAgent, string>> = {
  'claude-code': '--resume',
  codex: 'resume',
}

// Flags an agent adds after the id when it reports its own resume command, which change only how it runs
const REPORTED_FLAGS: Readonly<Record<ConversationAgent, readonly string[]>> = {
  'claude-code': [],
  codex: ['--no-daemon'],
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
  const { agent, id } = conversation
  return UUID.test(id) ? `${AGENT_COMMANDS[agent]} ${RESUME_WORD[agent]} ${id}` : undefined
}

// The conversation behind a resume command an agent reported for itself (`codex resume <id>`), by the
// program's name whatever folder it runs from; any other command is not an agent conversation
export function reportedConversation(
  argv: readonly string[],
): { readonly agent: ConversationAgent; readonly id: string } | undefined {
  const [program = '', word, id = '', ...flags] = argv
  const name = folderName(program).replace(/\.exe$/i, '')
  const agent = conversationAgents.find((known) => AGENT_COMMANDS[known] === name)
  if (agent === undefined || word !== RESUME_WORD[agent] || !UUID.test(id)) return undefined
  return flags.every((flag) => REPORTED_FLAGS[agent].includes(flag)) ? { agent, id } : undefined
}
