import { describe, expect, it } from 'vitest'
import { createRecentNotice } from './recent-notice.ts'

describe('createRecentNotice', () => {
  it('should give the tab of the last notification when it has just shown', () => {
    let now = 1000
    const notice = createRecentNotice(() => now)
    notice.shown('a')
    notice.shown('b')

    now += 5000

    expect(notice.tab()).toBe('b')
  })

  it('should give nothing when the notification is long gone', () => {
    let now = 1000
    const notice = createRecentNotice(() => now)
    notice.shown('a')

    now += 10_000

    expect(notice.tab()).toBeUndefined()
  })
})
