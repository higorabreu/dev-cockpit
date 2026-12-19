import { type CodeReviewSource, parseServerUrl } from '@dck/core'
import { TRACKER_CONNECTOR, TRACKER_EXTENSION } from '@dck/core/testing'
import type { CodeReviewEntry } from './implementation.ts'

// A connector registered nowhere but in a test's list, with its client faked; `created` records each client
export function trackerEntry(
  source: CodeReviewSource,
  created: { url: string; token: string }[] = [],
): CodeReviewEntry {
  return {
    kind: 'codeReview',
    extension: TRACKER_EXTENSION,
    connector: TRACKER_CONNECTOR,
    cacheFile: 'tracker-views-cache.json',
    parseAddress: parseServerUrl,
    invalidAddress: 'DCK-GLB-007',
    lists: { 'tracker-review': 'review' },
    clients: () => (url, token) => {
      created.push({ url, token })
      return source
    },
  }
}
