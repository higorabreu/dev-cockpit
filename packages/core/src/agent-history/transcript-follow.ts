import type {
  TranscriptEntry,
  TranscriptFiles,
  TranscriptFollower,
  TranscriptUpdate,
} from '../ports/agent-history.ts'
import { readClaudeEntries } from './transcript-entries.ts'

export interface TranscriptFollowOptions {
  // A first look reads at most this much from the end; a transcript can hold tens of megabytes
  readonly startBytes?: number
  // Read at once, so a burst of appends never loads the whole burst in one buffer
  readonly chunkBytes?: number
  // One line past this (a huge tool result) is skipped, not held whole
  readonly lineBytes?: number
}

const START_BYTES = 256 * 1024
const CHUNK_BYTES = 256 * 1024
const LINE_BYTES = 4 * 1024 * 1024

// A Claude Code subagent's transcript as it grows: a look at its end, then only the bytes appended since,
// read when the file says it changed. Nothing runs until a view follows it, and nothing after it stops
export function createTranscriptFollower(
  files: TranscriptFiles,
  options: TranscriptFollowOptions = {},
): TranscriptFollower {
  const startBytes = options.startBytes ?? START_BYTES
  const chunkBytes = options.chunkBytes ?? CHUNK_BYTES
  const lineBytes = options.lineBytes ?? LINE_BYTES

  return {
    follow(path, listener) {
      let offset: number | undefined
      let decoder = new TextDecoder()
      let carry = ''
      // Inside a line: the first one after a cut, or the rest of one too long to keep
      let skipping = false
      let reading = false
      let again = false
      let stopped = false

      function take(text: string): string[] {
        const lines = (carry + text).split('\n')
        carry = lines.pop() ?? ''
        if (skipping && lines.length > 0) {
          lines.shift()
          skipping = false
        }
        if (carry.length > lineBytes) {
          carry = ''
          skipping = true
        }
        return lines
      }

      async function step() {
        const size = await files.size(path)
        if (stopped || size === undefined) return
        let reset = false
        let cut = false
        if (offset === undefined) {
          offset = Math.max(0, size - startBytes)
          cut = offset > 0
          skipping = cut
        } else if (size < offset) {
          offset = 0
          reset = true
          carry = ''
          skipping = false
          decoder = new TextDecoder()
        }
        const entries: TranscriptEntry[] = []
        while (offset < size && !stopped) {
          const bytes = await files.slice(path, offset, Math.min(chunkBytes, size - offset))
          if (!bytes || bytes.length === 0) break
          offset += bytes.length
          entries.push(...readClaudeEntries(take(decoder.decode(bytes, { stream: true }))))
        }
        if (stopped || (entries.length === 0 && !reset && !cut)) return
        const update: TranscriptUpdate = { entries, reset, cut }
        listener(update)
      }

      // One read at a time; a change that comes meanwhile reads once more when it ends
      async function read() {
        if (reading) {
          again = true
          return
        }
        reading = true
        try {
          do {
            again = false
            await step()
          } while (again && !stopped)
        } finally {
          reading = false
        }
      }

      const unwatch = files.watch(path, () => void read())
      void read()
      return () => {
        stopped = true
        unwatch()
      }
    },
  }
}
