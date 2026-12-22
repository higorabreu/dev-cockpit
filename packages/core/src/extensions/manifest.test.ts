import { describe, expect, it } from 'vitest'
import { EXTENSION_ID_MAX, parseManifest } from './manifest.ts'

const valid = {
  id: 'acme.conventional-commits',
  name: 'Conventional commits',
  version: '1.0.0',
  apiVersion: 1,
  engines: { dck: '>=0.3.0' },
  contributes: { standards: 'standards/' },
}

const failureOf = (input: unknown) => {
  const result = parseManifest(input)
  return result.ok ? undefined : result.error
}

describe('parseManifest', () => {
  it('should return the manifest when every field is valid', () => {
    const result = parseManifest(valid)

    expect(result).toEqual({ ok: true, value: valid })
  })

  it('should default the contributions to none when the manifest declares nothing', () => {
    const { contributes: _omitted, ...bare } = valid

    const result = parseManifest(bare)

    expect(result.ok && result.value.contributes).toEqual({})
  })

  it.each([
    ['not an object', 'text'],
    ['an array', []],
    ['null', null],
  ])('should fail with DCK-EXT-001 when the manifest is %s', (_name, input) => {
    expect(failureOf(input)?.data?.code).toBe('DCK-EXT-001')
  })

  it.each([
    ['an id without an owner', { ...valid, id: 'conventional' }],
    ['an uppercase id', { ...valid, id: 'Acme.Commits' }],
    ['a version that is not three numbers', { ...valid, version: '1.0' }],
    ['an api version that is not a positive integer', { ...valid, apiVersion: 0 }],
    ['an engines range that is not supported', { ...valid, engines: { dck: '^0.3.0' } }],
    ['an unknown top level field', { ...valid, homepage: 'https://example.com' }],
    ['a contribution point name in uppercase', { ...valid, contributes: { Standards: 'x' } }],
  ])('should fail with DCK-EXT-001 when the manifest has %s', (_name, input) => {
    expect(failureOf(input)?.data?.code).toBe('DCK-EXT-001')
  })

  it('should fail with DCK-EXT-001 when the id is longer than the limit', () => {
    const error = failureOf({ ...valid, id: `acme.${'x'.repeat(EXTENSION_ID_MAX)}` })

    expect(error?.data?.code).toBe('DCK-EXT-001')
  })

  it('should name the failing field when the manifest is invalid', () => {
    const error = failureOf({ ...valid, id: 'conventional' })

    expect(error?.message).toContain('id')
  })

  it.each(['run', 'activationEvents'])(
    'should fail with DCK-EXT-002 when the manifest declares %s',
    (field) => {
      const error = failureOf({ ...valid, [field]: 'anything' })

      expect(error?.data?.code).toBe('DCK-EXT-002')
      expect(error?.message).toContain(field)
    },
  )

  it('should keep the code and its permissions when the manifest declares both', () => {
    const coded = { ...valid, main: 'dist/extension.mjs', permissions: { network: ['connection'] } }

    expect(parseManifest(coded)).toEqual({ ok: true, value: coded })
  })

  it.each([
    ['a parent folder', '../outside.js'],
    ['a folder inside that climbs out', 'dist/../../outside.js'],
    ['an absolute path', '/home/ana/outside.js'],
    ['a Windows drive', 'C:/outside.js'],
    ['a backslash', 'dist\\index.js'],
    ['TypeScript', 'src/index.ts'],
    ['no file name', 'dist/'],
    ['an empty segment', 'dist//index.js'],
  ])('should fail with DCK-EXT-001 when main names %s', (_label, main) => {
    expect(failureOf({ ...valid, main })?.data?.code).toBe('DCK-EXT-001')
  })

  it.each([
    ['a wildcard host', { network: ['*.example.com'] }],
    ['a full address', { network: ['https://tracker.example.com'] }],
    ['a permission this version does not know', { files: ['~/'] }],
  ])('should fail with DCK-EXT-001 when the permissions hold %s', (_label, permissions) => {
    const error = failureOf({ ...valid, main: 'index.js', permissions })

    expect(error?.data?.code).toBe('DCK-EXT-001')
  })

  it('should fail with DCK-EXT-001 when the manifest asks for permissions without code', () => {
    const error = failureOf({ ...valid, permissions: { network: ['connection'] } })

    expect(error?.message).toContain('only an extension with main asks for them')
  })
})
