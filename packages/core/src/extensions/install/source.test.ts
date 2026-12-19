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

  it.each([
    ['dck-nord', 'dck-nord', undefined],
    ['@acme/dck-nord', '@acme/dck-nord', undefined],
    ['@acme/dck-nord@1.2.0', '@acme/dck-nord', '1.2.0'],
    ['dck-nord@2.0.0-beta.1', 'dck-nord', '2.0.0-beta.1'],
    ['@acme/dck-nord@beta', '@acme/dck-nord', 'beta'],
    ['1.x', '1.x', undefined],
  ])('should read %s as an npm package when it fits the name grammar', (text, name, spec) => {
    expect(parseInstallSource(text)).toEqual({ kind: 'npm', name, spec })
  })

  it.each([
    ['a range with a caret', '@acme/dck-nord@^1.2.0'],
    ['a range with an x', 'dck-nord@1.x'],
    ['a range with an operator', 'dck-nord@>=1.0.0'],
    ['an empty version', 'dck-nord@'],
    ['capital letters', 'Dck-Nord'],
    ['a scope without a name', '@acme/'],
    ['a colon', 'ftp:nord'],
    ['a space', 'dck nord'],
    ['a name longer than npm allows', 'a'.repeat(215)],
    ['nothing', ''],
  ])('should not read a source when the text has %s', (_label, text) => {
    expect(parseInstallSource(text)).toBeUndefined()
  })
})
