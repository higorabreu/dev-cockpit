import { basename, dirname, isAbsolute, normalize, relative } from 'node:path'
import {
  hostChannels,
  type Logger,
  SUBAGENT_ID,
  TRANSCRIPT_PATH_LENGTH,
  type TranscriptFollower,
  type Unsubscribe,
  UUID,
} from '@dck/core'
import { z } from 'zod'
import type { IpcMainApi } from '../electron/host-bridge.ts'

export interface SubagentFeedOptions {
  readonly ipcMain: IpcMainApi
  readonly follower: TranscriptFollower
  // The folders the agent keeps its transcripts in (`~/.claude/projects`); nothing outside is followed
  readonly roots: readonly string[]
  readonly logger: Logger
  send(channel: string, ...args: unknown[]): void
}

// The window shows one view at a time; a few more cover a quick switch before the old one is let go
const MAX_FOLLOWS = 4

const inside = (root: string, path: string) => {
  const step = relative(root, path)
  return step !== '' && !step.startsWith('..') && !isAbsolute(step)
}

// `<root>/<folder>/<session uuid>/subagents/agent-<id>.jsonl`, written plainly (no `..`, no doubled separator)
export function isSubagentTranscript(path: string, roots: readonly string[]): boolean {
  if (!isAbsolute(path) || normalize(path) !== path || path.includes('\0')) return false
  const name = basename(path).match(/^agent-(.+)\.jsonl$/)?.[1]
  const subagents = dirname(path)
  const session = dirname(subagents)
  return (
    name !== undefined &&
    SUBAGENT_ID.test(name) &&
    basename(subagents) === 'subagents' &&
    UUID.test(basename(session)) &&
    roots.some((root) => inside(root, dirname(session)))
  )
}

const followSchema = z.string().min(1).max(TRANSCRIPT_PATH_LENGTH)

// Serves a subagent's transcript to its live view: the window names a path the agent's hooks gave, it is
// checked here, and its lines go back as they are appended. The text is never logged
export function registerSubagentFeed(options: SubagentFeedOptions) {
  const { ipcMain, follower, roots, logger, send } = options
  const follows = new Map<number, Unsubscribe>()
  let next = 0

  function unfollow(id: number) {
    follows.get(id)?.()
    follows.delete(id)
  }

  ipcMain.handle(hostChannels.subagentsFollow, (_event, transcript: unknown) => {
    const parsed = followSchema.safeParse(transcript)
    if (!parsed.success || !isSubagentTranscript(parsed.data, roots)) {
      logger.warn('subagent transcript refused')
      return undefined
    }
    next += 1
    const id = next
    follows.set(
      id,
      follower.follow(parsed.data, (update) => send(hostChannels.subagentsUpdate, id, update)),
    )
    for (const old of follows.keys()) if (follows.size > MAX_FOLLOWS) unfollow(old)
    return id
  })

  ipcMain.on(hostChannels.subagentsUnfollow, (_event, id: unknown) => {
    if (typeof id === 'number') unfollow(id)
  })

  return {
    // The window is gone: nothing is left following
    closeAll() {
      for (const id of [...follows.keys()]) unfollow(id)
    },
  }
}
