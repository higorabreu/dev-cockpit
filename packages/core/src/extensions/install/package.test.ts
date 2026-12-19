import { describe, expect, it } from 'vitest'
import {
  checkPackage,
  MANIFEST_FILE,
  manifestOf,
  PACKAGE_LIMITS,
  type PackageEntry,
  SOURCE_FILE,
} from './package.ts'

const bytes = (text: string) => new TextEncoder().encode(text)
const file = (path: string, text = 'x'): PackageEntry => ({
  kind: 'file',
  path,
  bytes: bytes(text),
})
const codeOf = (result: { ok: boolean; error?: { data?: { code: string } } }) =>
  result.ok ? undefined : result.error?.data?.code
const detailOf = (result: { ok: boolean; error?: { message: string } }) =>
  result.ok ? '' : (result.error?.message ?? '')

describe('checkPackage', () => {
  it('should return the files in order and leave the folders out when every path is safe', () => {
    const entries: PackageEntry[] = [
      { kind: 'directory', path: 'themes/' },
      file(MANIFEST_FILE, '{}'),
      file('themes/nord.json'),
      file('.github/workflows/release.yml'),
    ]

    const result = checkPackage(entries)

    expect(result.ok && result.value.map((entry) => entry.path)).toEqual([
      MANIFEST_FILE,
      'themes/nord.json',
      '.github/workflows/release.yml',
    ])
  })

  it.each([
    ['a parent folder', '../outside.json'],
    ['a parent folder inside', 'themes/../../outside.json'],
    ['an absolute path', '/etc/passwd'],
    ['a backslash', 'themes\\nord.json'],
    ['a drive letter', 'C:/nord.json'],
    ['a dot folder', 'themes/./nord.json'],
    ['an empty folder name', 'themes//nord.json'],
    ['a control character', 'themes/no\u0007rd.json'],
    ['a NUL character', 'themes/nord\u0000.json'],
    ['a character Windows forbids', 'themes/nord?.json'],
    ['a name ending in a dot', 'themes/nord.'],
    ['a name ending in a space', 'themes /nord.json'],
    ['a device name', 'themes/con'],
    ['a device name with an extension', 'themes/NUL.json'],
    ['a path that is too long', `${'a'.repeat(PACKAGE_LIMITS.path)}/b`],
    ['folders nested too deep', `${'a/'.repeat(PACKAGE_LIMITS.depth)}b.json`],
    ['the reserved source record', SOURCE_FILE],
  ])('should refuse the package as unsafe when a path has %s', (_label, path) => {
    const result = checkPackage([file(MANIFEST_FILE, '{}'), file(path)])

    expect(codeOf(result)).toBe('DCK-EXT-006')
  })

  it('should refuse a symbolic or hard link when the package holds one', () => {
    const result = checkPackage([file(MANIFEST_FILE, '{}'), { kind: 'link', path: 'secrets' }])

    expect(codeOf(result)).toBe('DCK-EXT-006')
    expect(detailOf(result)).toContain('"secrets" is a link')
  })

  it('should refuse a device or a pipe when the package holds one', () => {
    const result = checkPackage([{ kind: 'other', path: 'fifo' }])

    expect(codeOf(result)).toBe('DCK-EXT-006')
    expect(detailOf(result)).toContain('"fifo" is a special file')
  })

  it('should refuse two files when their names differ only in case', () => {
    const result = checkPackage([file('themes/Nord.json'), file('themes/nord.json')])

    expect(codeOf(result)).toBe('DCK-EXT-006')
  })

  it('should refuse two files when their names differ only in Unicode composition', () => {
    const result = checkPackage([file('themes/caf\u00e9.json'), file('themes/cafe\u0301.json')])

    expect(codeOf(result)).toBe('DCK-EXT-006')
  })

  it('should refuse a file when a folder has the same name ignoring case', () => {
    const result = checkPackage([file('themes'), file('Themes/nord.json')])

    expect(codeOf(result)).toBe('DCK-EXT-006')
  })

  it('should refuse the package when it holds more files than the limit', () => {
    const entries = Array.from({ length: PACKAGE_LIMITS.files + 1 }, (_, index) =>
      file(`file-${index}.json`),
    )

    const result = checkPackage(entries)

    expect(codeOf(result)).toBe('DCK-EXT-006')
  })

  it('should refuse the package when its files add up to more than the limit', () => {
    const big: PackageEntry = {
      kind: 'file',
      path: 'big.bin',
      bytes: new Uint8Array(PACKAGE_LIMITS.bytes + 1),
    }

    const result = checkPackage([big])

    expect(codeOf(result)).toBe('DCK-EXT-006')
  })
})

describe('manifestOf', () => {
  it('should parse the manifest at the root when it starts with a byte order mark', () => {
    const result = manifestOf([{ path: MANIFEST_FILE, bytes: bytes('\uFEFF{"id":"acme.nord"}') }])

    expect(result).toEqual({ ok: true, value: { id: 'acme.nord' } })
  })

  it('should be not found when the manifest is only in a subfolder', () => {
    const result = manifestOf([{ path: `nord/${MANIFEST_FILE}`, bytes: bytes('{}') }])

    expect(codeOf(result)).toBe('DCK-EXT-004')
  })

  it('should be an invalid manifest when the file is not JSON', () => {
    const result = manifestOf([{ path: MANIFEST_FILE, bytes: bytes('{ id: ') }])

    expect(codeOf(result)).toBe('DCK-EXT-001')
  })
})
