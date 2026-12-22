import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(import.meta.dirname, 'layout.css'), 'utf8')

describe('first paint', () => {
  it('should show nothing of the page when the theme in use is not on it yet', () => {
    const rule = css.match(/html:not\(\[data-theme\]\) body \{([^}]*)\}/)?.[1]

    expect(rule).toMatch(/opacity:\s*0;/)
    expect(rule).toMatch(/background:\s*transparent;/)
  })
})
