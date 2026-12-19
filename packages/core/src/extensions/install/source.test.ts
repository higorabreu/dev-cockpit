import { describe, expect, it } from 'vitest'
import { parseInstallSource } from './source.ts'

describe('parseInstallSource', () => {
  it.each([
    './nord',
    '../nord',
    '.',
    '/home/ana/src/nord',
    '~/src/nord',
    '~',
    '\\\\server\\share\\nord',
    'C:\\Users\\ana\\nord',
    'D:/nord',
  ])('should read %s as a folder when it is written as a path', (text) => {
    expect(parseInstallSource(text)).toEqual({ kind: 'folder', path: text })
  })

  it('should not read a bare word as a folder when it has no path shape', () => {
    expect(parseInstallSource('nord')).toBeUndefined()
  })
})
