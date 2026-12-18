import type {
  AgentHistory,
  ConversationAgent,
  ConversationQuery,
  PastConversation,
  TranscriptFile,
  TranscriptFiles,
} from '../ports/agent-history.ts'
import { readClaudeTranscript } from './claude-transcript.ts'
import { readCodexRollout } from './codex-rollout.ts'
import { matchesConversation } from './conversation-query.ts'
import type { TranscriptSlices, TranscriptSummary } from './transcript-text.ts'

// Where an agent keeps its transcripts: the files `levels` folders below `root`
export interface TranscriptSource {
  readonly agent: ConversationAgent
  readonly root: string
  readonly levels: number
}

interface Reader {
  read(slices: TranscriptSlices): TranscriptSummary | undefined
  // Bytes read from each end of a file; the transcript in between is never read
  readonly headBytes: number
  readonly tailBytes: number
}

// Codex opens with its instructions on one line, so its head is longer
const READERS: Readonly<Record<ConversationAgent, Reader>> = {
  'claude-code': { read: readClaudeTranscript, headBytes: 64 * 1024, tailBytes: 64 * 1024 },
  codex: { read: readCodexRollout, headBytes: 256 * 1024, tailBytes: 32 * 1024 },
}

// Files read at once: enough to fill a page quickly without a burst of open files
const BATCH = 8

interface Cached {
  readonly size: number
  readonly mtimeMs: number
  // Undefined for a file that holds no conversation, so it is not read again until it changes
  readonly found: { readonly conversation: PastConversation; readonly prompt: string } | undefined
}

interface Listed extends TranscriptFile {
  readonly agent: ConversationAgent
}

const decoder = new TextDecoder()
const nameOf = (path: string) => (path.split(/[\\/]/).at(-1) ?? path).replace(/\.jsonl$/, '')

// The agents' past conversations, newest first. Only the head and the tail of a file are read, only until
// the page is full, and each result is kept while the file keeps its size and time
export function createAgentHistory(
  files: TranscriptFiles,
  sources: readonly TranscriptSource[],
): AgentHistory {
  const cache = new Map<string, Cached>()

  async function summaryOf(file: Listed): Promise<Cached['found']> {
    const kept = cache.get(file.path)
    if (kept && kept.size === file.size && kept.mtimeMs === file.mtimeMs) return kept.found
    const reader = READERS[file.agent]
    const reachesEnd = file.size <= reader.headBytes
    // Never more than the file holds: most transcripts are far smaller than a slice
    const [head, tail] = await Promise.all([
      files.slice(file.path, 0, Math.min(reader.headBytes, file.size)),
      reachesEnd
        ? undefined
        : files.slice(
            file.path,
            Math.max(0, file.size - reader.tailBytes),
            Math.min(reader.tailBytes, file.size),
          ),
    ])
    if (!head) return undefined
    const summary = reader.read({
      head: decoder.decode(head),
      tail: tail ? decoder.decode(tail) : '',
      name: nameOf(file.path),
    })
    const found = summary && {
      conversation: {
        agent: file.agent,
        id: summary.id,
        title: summary.title,
        ...(summary.cwd ? { cwd: summary.cwd } : {}),
        ...(summary.branch ? { branch: summary.branch } : {}),
        updatedAt: file.mtimeMs,
      },
      prompt: summary.prompt,
    }
    cache.set(file.path, { size: file.size, mtimeMs: file.mtimeMs, found })
    return found
  }

  async function listed(): Promise<Listed[]> {
    const lists = await Promise.all(
      sources.map(async (source) =>
        (await files.list(source.root, source.levels)).map((file) => ({
          ...file,
          agent: source.agent,
        })),
      ),
    )
    const all = lists.flat().sort((a, b) => b.mtimeMs - a.mtimeMs)
    // A transcript the agent deleted leaves the cache with its file
    const present = new Set(all.map((file) => file.path))
    for (const path of cache.keys()) if (!present.has(path)) cache.delete(path)
    return all
  }

  return {
    async list(query: ConversationQuery) {
      const all = await listed()
      const found: PastConversation[] = []
      // The same conversation can be written twice (a resumed Codex session): the newest file wins
      const seen = new Set<string>()
      for (let start = 0; start < all.length && found.length <= query.limit; start += BATCH) {
        const read = await Promise.all(all.slice(start, start + BATCH).map(summaryOf))
        for (const entry of read) {
          if (!entry || seen.has(entry.conversation.id)) continue
          seen.add(entry.conversation.id)
          if (matchesConversation(entry.conversation, entry.prompt, query))
            found.push(entry.conversation)
        }
      }
      return { items: found.slice(0, query.limit), more: found.length > query.limit }
    },
  }
}
