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

  it.each([
    ['https://git.example.com/acme/nord.git', 'https://git.example.com/acme/nord.git', undefined],
    ['https://git.example.com/acme/nord#v1.3.0', 'https://git.example.com/acme/nord', 'v1.3.0'],
    [
      'ssh://git@git.example.com/acme/nord.git',
      'ssh://git@git.example.com/acme/nord.git',
      undefined,
    ],
    [
      'git@git.example.com:acme/nord.git#feature/dusk',
      'git@git.example.com:acme/nord.git',
      'feature/dusk',
    ],
  ])('should read %s as a git repository when it is an https or ssh address', (text, url, ref) => {
    expect(parseInstallSource(text)).toEqual({ kind: 'git', url, ref })
  })

  it.each([
    ['plain http', 'http://git.example.com/acme/nord.git'],
    ['a file address', 'file:///home/ana/src/nord'],
    ['the git protocol', 'git://git.example.com/acme/nord.git'],
    ['the ext transport', 'ext::sh -c touch% /tmp/pwned'],
    ['the ext transport without spaces', 'ext::sh'],
    ['an https user and password', 'https://ana:secret@git.example.com/acme/nord.git'],
    ['an https user', 'https://ana@git.example.com/acme/nord.git'],
    ['an ssh password', 'ssh://git:secret@git.example.com/acme/nord.git'],
    ['an ssh user that is an option', 'ssh://-oProxyCommand=touch@git.example.com/nord'],
    ['an scp user that is an option', '-oProxyCommand=touch@git.example.com:nord'],
    ['an scp path that is an option', 'git@git.example.com:-nord'],
    ['a query', 'https://git.example.com/acme/nord.git?ref=main'],
    ['a ref that is an option', 'https://git.example.com/acme/nord.git#-upload-pack=touch'],
    ['a ref that steps up', 'https://git.example.com/acme/nord.git#refs/../main'],
    ['an empty ref', 'https://git.example.com/acme/nord.git#'],
    ['another scheme', 'ftp://git.example.com/acme/nord.git'],
  ])('should refuse a git source when the address has %s', (_label, text) => {
    expect(parseInstallSource(text)).toBeUndefined()
  })
})
