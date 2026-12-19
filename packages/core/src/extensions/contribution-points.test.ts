import { describe, expect, it } from 'vitest'
import { contributionCounts } from './contribution-points.ts'

describe('contributionCounts', () => {
  it('should count the entries of a list and one for anything else when sorting the points by id', () => {
    const declarations = new Map<string, unknown>([
      ['themes', [{ id: 'nord' }, { id: 'nord-light' }]],
      ['connectors', [{ id: 'gitlab' }]],
      ['palette', { accent: 'blue' }],
    ])

    const counts = contributionCounts(declarations)

    expect(counts).toEqual([
      { point: 'connectors', count: 1 },
      { point: 'palette', count: 1 },
      { point: 'themes', count: 2 },
    ])
  })

  it('should be empty when the extension declares nothing', () => {
    expect(contributionCounts(new Map())).toEqual([])
  })
})
