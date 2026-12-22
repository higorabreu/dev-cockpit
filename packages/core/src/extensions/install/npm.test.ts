import { describe, expect, it } from 'vitest'
import type { HttpResponse } from '../../ports/http.ts'
import { checkReleaseVersion, packumentUrl, pickRelease, withoutPackagePrefix } from './npm.ts'
import type { PackageEntry } from './package.ts'

const SHA512 = `sha512-${'A'.repeat(86)}==`
const TARBALL = 'https://npm.example.com/@acme/dck-nord/-/dck-nord-1.2.0.tgz'

const release = (overrides: Record<string, unknown> = {}) => ({
  name: '@acme/dck-nord',
  version: '1.2.0',
  dist: { tarball: TARBALL, integrity: SHA512 },
  ...overrides,
})

const answer = (body: unknown, status = 200): HttpResponse => ({
  status,
  headers: {},
  body: typeof body === 'string' ? body : JSON.stringify(body),
})

const packument = (versions: Record<string, unknown>, tags: Record<string, string> = {}) =>
  answer({ name: '@acme/dck-nord', 'dist-tags': { latest: '1.2.0', ...tags }, versions })

const codeOf = (result: { ok: boolean; error?: { data?: { code: string } } }) =>
  result.ok ? undefined : result.error?.data?.code

describe('packumentUrl', () => {
  it('should encode the slash of a scoped name when building the address', () => {
    expect(packumentUrl('https://registry.npmjs.org', '@acme/dck-nord')).toBe(
      'https://registry.npmjs.org/@acme%2fdck-nord',
    )
    expect(packumentUrl('https://npm.example.com/npm', 'dck-nord')).toBe(
      'https://npm.example.com/npm/dck-nord',
    )
  })
})

describe('pickRelease', () => {
  const versions = {
    '1.1.0': release({ version: '1.1.0' }),
    '1.2.0': release(),
    '2.0.0-beta.1': release({ version: '2.0.0-beta.1' }),
  }

  it('should pick the latest tag when no version is asked', () => {
    const result = pickRelease(packument(versions), '@acme/dck-nord', undefined)

    expect(result).toEqual({
      ok: true,
      value: { name: '@acme/dck-nord', version: '1.2.0', tarball: TARBALL, integrity: SHA512 },
    })
  })

  it('should pick the exact version when one is asked', () => {
    const result = pickRelease(packument(versions), '@acme/dck-nord', '1.1.0')

    expect(result.ok && result.value.version).toBe('1.1.0')
  })

  it('should pick the version a dist tag points to when a tag is asked', () => {
    const result = pickRelease(
      packument(versions, { beta: '2.0.0-beta.1' }),
      '@acme/dck-nord',
      'beta',
    )

    expect(result.ok && result.value.version).toBe('2.0.0-beta.1')
  })

  it('should keep the SHA-512 when the integrity lists several hashes', () => {
    const withTwo = {
      '1.2.0': release({ dist: { tarball: TARBALL, integrity: `sha1-abc ${SHA512}` } }),
    }

    const result = pickRelease(packument(withTwo), '@acme/dck-nord', undefined)

    expect(result.ok && result.value.integrity).toBe(SHA512)
  })

  it.each([
    ['the package is not in the registry', answer('{}', 404), undefined, 'DCK-EXT-004'],
    ['the version does not exist', packument(versions), '9.9.9', 'DCK-EXT-004'],
    ['the tag does not exist', packument(versions), 'next', 'DCK-EXT-004'],
    ['the registry fails', answer('busy', 503), undefined, 'DCK-EXT-005'],
    ['the answer is not JSON', answer('<html>'), undefined, 'DCK-EXT-005'],
    ['the answer has no versions', answer({ name: 'x' }), undefined, 'DCK-EXT-005'],
  ])('should fail when %s', (_label, response, spec, code) => {
    expect(codeOf(pickRelease(response, '@acme/dck-nord', spec))).toBe(code)
  })

  it.each([
    ['dependencies', { dependencies: { 'left-pad': '^1.0.0' } }],
    ['optional dependencies', { optionalDependencies: { fsevents: '^2.0.0' } }],
    ['a bundled list', { bundleDependencies: ['left-pad'] }],
    ['bundled set to true', { bundledDependencies: true }],
  ])('should refuse the package before any download when it declares %s', (_label, extra) => {
    const result = pickRelease(packument({ '1.2.0': release(extra) }), '@acme/dck-nord', undefined)

    expect(codeOf(result)).toBe('DCK-EXT-002')
    expect(result.ok ? '' : result.error.message).toContain(
      'which an extension cannot install: bundle them into its main file',
    )
  })

  it('should accept the package when its dependency lists are empty or only for development', () => {
    const extra = { dependencies: {}, devDependencies: { vitest: '^4.0.0' }, peerDependencies: {} }

    const result = pickRelease(packument({ '1.2.0': release(extra) }), '@acme/dck-nord', undefined)

    expect(result.ok).toBe(true)
  })

  it.each([
    ['no integrity', { tarball: TARBALL }],
    ['only a SHA-1', { tarball: TARBALL, integrity: 'sha1-abc' }],
    ['a malformed SHA-512', { tarball: TARBALL, integrity: 'sha512-short' }],
    ['a plain http tarball', { tarball: 'http://npm.example.com/a.tgz', integrity: SHA512 }],
    [
      'a tarball with a password',
      { tarball: 'https://ana:x@npm.example.com/a.tgz', integrity: SHA512 },
    ],
    ['a tarball that is not an address', { tarball: 'a.tgz', integrity: SHA512 }],
  ])('should refuse the package as unverifiable when it has %s', (_label, dist) => {
    const result = pickRelease(
      packument({ '1.2.0': release({ dist }) }),
      '@acme/dck-nord',
      undefined,
    )

    expect(codeOf(result)).toBe('DCK-EXT-007')
  })
})

describe('withoutPackagePrefix', () => {
  const file = (path: string): PackageEntry => ({ kind: 'file', path, bytes: new Uint8Array() })

  it('should drop package/ and its own folder entry when every entry has it', () => {
    const entries: PackageEntry[] = [
      { kind: 'directory', path: 'package/' },
      file('package/dck-extension.json'),
      file('package/themes/nord.json'),
    ]

    expect(withoutPackagePrefix(entries).map((entry) => entry.path)).toEqual([
      'dck-extension.json',
      'themes/nord.json',
    ])
  })

  it('should keep every path when one entry is outside package/', () => {
    const entries = [file('package/dck-extension.json'), file('other/dck-extension.json')]

    expect(withoutPackagePrefix(entries)).toEqual(entries)
  })
})

describe('checkReleaseVersion', () => {
  const published = {
    name: '@acme/dck-nord',
    version: '1.2.0',
    tarball: TARBALL,
    integrity: SHA512,
  }

  it('should pass when the manifest and npm agree on the version', () => {
    expect(checkReleaseVersion('1.2.0', published).ok).toBe(true)
  })

  it('should refuse the manifest when its version differs from the published one', () => {
    expect(codeOf(checkReleaseVersion('1.1.0', published))).toBe('DCK-EXT-001')
  })
})
