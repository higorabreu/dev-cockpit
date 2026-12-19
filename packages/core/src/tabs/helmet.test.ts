import { describe, expect, it } from 'vitest'
import { helmetColors, isHelmetColor, nextHelmet } from './helmet.ts'

describe('nextHelmet', () => {
  it('should give the first color when no tab is open', () => {
    expect(nextHelmet([])).toBe('white')
  })

  it('should skip the colors open tabs wear when choosing for a new tab', () => {
    expect(nextHelmet(['white', 'lilac'])).toBe('coral')
    expect(nextHelmet(['lilac'])).toBe('white')
  })

  it('should take the first of the least worn when every color is worn', () => {
    const worn = [...helmetColors, 'white', 'coral'] as const

    expect(nextHelmet(worn)).toBe('lilac')
  })
})

describe('isHelmetColor', () => {
  it('should accept only the known colors when reading a saved tab', () => {
    expect(isHelmetColor('teal')).toBe(true)
    expect(isHelmetColor('purple')).toBe(false)
    expect(isHelmetColor(undefined)).toBe(false)
  })
})
