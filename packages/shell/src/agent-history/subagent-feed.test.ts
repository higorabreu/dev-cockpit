import { hostChannels, silentLogger, type TranscriptUpdate } from '@dck/core'
import { describe, expect, it } from 'vitest'
import type { IpcMainApi } from '../electron/host-bridge.ts'
import { isSubagentTranscript, registerSubagentFeed } from './subagent-feed.ts'

const ROOT = '/home/ana/.claude/projects'
const SESSION = '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f'
const TRANSCRIPT = `${ROOT}/-home-ana-backend/${SESSION}/subagents/agent-a8965ee0a718ae967.jsonl`

function setup() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const ipcMain: IpcMainApi = {
    handle: (channel, listener) =>
      void handlers.set(channel, listener as (...args: unknown[]) => unknown),
    on: (channel, listener) =>
      void handlers.set(channel, listener as (...args: unknown[]) => unknown),
  }
  const following = new Map<string, (update: TranscriptUpdate) => void>()
  const sent: unknown[][] = []
  const feed = registerSubagentFeed({
    ipcMain,
    follower: {
      follow(path, listener) {
        following.set(path, listener)
        return () => following.delete(path)
      },
    },
    roots: [ROOT],
    logger: silentLogger,
    send: (...args) => void sent.push(args),
  })
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)?.({}, ...args)
  return { call, following, sent, feed }
}

describe('isSubagentTranscript', () => {
  it("should accept a subagent transcript when it sits in a session's subagents folder", () => {
    expect(isSubagentTranscript(TRANSCRIPT, [ROOT])).toBe(true)
  })

  it('should refuse a path when it leaves the root, is not plain or is not a subagent transcript', () => {
    const paths = [
      `/home/ana/elsewhere/-x/${SESSION}/subagents/agent-a1.jsonl`,
      `${ROOT}/-x/../../../${SESSION}/subagents/agent-a1.jsonl`,
      `${ROOT}/-x/${SESSION}/subagents/agent-a1.txt`,
      `${ROOT}/-x/not-a-session/subagents/agent-a1.jsonl`,
      `${ROOT}/-x/${SESSION}.jsonl`,
      `-x/${SESSION}/subagents/agent-a1.jsonl`,
    ]

    expect(paths.map((path) => isSubagentTranscript(path, [ROOT]))).toEqual(paths.map(() => false))
  })
})

describe('registerSubagentFeed', () => {
  it("should send the transcript's updates under the follow's id when the window follows it", async () => {
    // Arrange
    const { call, following, sent } = setup()

    // Act
    const id = await call(hostChannels.subagentsFollow, TRANSCRIPT)
    following.get(TRANSCRIPT)?.({
      entries: [{ kind: 'text', text: 'hi' }],
      reset: false,
      cut: false,
    })

    // Assert
    expect(id).toBe(1)
    expect(sent).toEqual([
      [
        hostChannels.subagentsUpdate,
        1,
        { entries: [{ kind: 'text', text: 'hi' }], reset: false, cut: false },
      ],
    ])
  })

  it('should refuse a path that is not a subagent transcript', async () => {
    const { call, following } = setup()

    const answers = [
      await call(hostChannels.subagentsFollow, '/etc/passwd'),
      await call(hostChannels.subagentsFollow, 42),
    ]

    expect(answers).toEqual([undefined, undefined])
    expect(following.size).toBe(0)
  })

  it('should stop following when the window lets it go or closes', async () => {
    // Arrange
    const { call, following, feed } = setup()
    const id = await call(hostChannels.subagentsFollow, TRANSCRIPT)
    const other = TRANSCRIPT.replace('a8965ee0a718ae967', 'b1')
    await call(hostChannels.subagentsFollow, other)

    // Act
    call(hostChannels.subagentsUnfollow, id)
    const afterUnfollow = [...following.keys()]
    feed.closeAll()

    // Assert
    expect(afterUnfollow).toEqual([other])
    expect(following.size).toBe(0)
  })
})
