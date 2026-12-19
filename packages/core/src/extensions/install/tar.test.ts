import { describe, expect, it } from 'vitest'
import { PACKAGE_LIMITS } from './package.ts'
import { readTar } from './tar.ts'

const BLOCK = 512
const encoder = new TextEncoder()

interface Header {
  readonly name: string
  readonly type?: string
  readonly size?: number
  readonly prefix?: string
  // Raw bytes for the size field, to write base-256 or broken values
  readonly sizeField?: Uint8Array
  readonly rawName?: Uint8Array
  readonly magic?: string
}

function octal(value: number, length: number): Uint8Array {
  return encoder.encode(`${value.toString(8).padStart(length - 1, '0')}\0`)
}

function header(options: Header): Uint8Array {
  const block = new Uint8Array(BLOCK)
  block.set(options.rawName ?? encoder.encode(options.name), 0)
  block.set(octal(0o644, 8), 100)
  block.set(octal(0, 8), 108)
  block.set(octal(0, 8), 116)
  block.set(options.sizeField ?? octal(options.size ?? 0, 12), 124)
  block.set(octal(0, 12), 136)
  block[156] = (options.type ?? '0').charCodeAt(0)
  block.set(encoder.encode(options.magic ?? 'ustar\u000000'), 257)
  if (options.prefix !== undefined) block.set(encoder.encode(options.prefix), 345)
  block.fill(0x20, 148, 156)
  const sum = block.reduce((total, byte) => total + byte, 0)
  block.set(encoder.encode(`${sum.toString(8).padStart(6, '0')}\0 `), 148)
  return block
}

function padded(data: Uint8Array): Uint8Array {
  const block = new Uint8Array(Math.ceil(data.length / BLOCK) * BLOCK)
  block.set(data)
  return block
}

const end = () => new Uint8Array(BLOCK * 2)

function archive(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

const fileEntry = (name: string, text: string, extra: Partial<Header> = {}) => {
  const data = encoder.encode(text)
  return archive(header({ name, size: data.length, ...extra }), padded(data))
}

function pax(records: Record<string, string>): Uint8Array {
  const body = Object.entries(records)
    .map(([key, value]) => {
      const rest = ` ${key}=${value}\n`
      let length = rest.length + 1
      while (`${length}${rest}`.length !== length) length += 1
      return `${length}${rest}`
    })
    .join('')
  const data = encoder.encode(body)
  return archive(header({ name: 'PaxHeader', type: 'x', size: data.length }), padded(data))
}

const codeOf = (result: { ok: boolean; error?: { data?: { code: string } } }) =>
  result.ok ? undefined : result.error?.data?.code
const detailOf = (result: { ok: boolean; error?: { message: string } }) =>
  result.ok ? '' : (result.error?.message ?? '')
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe('readTar', () => {
  it('should read files and folders with their content when the archive is plain ustar', () => {
    const tar = archive(
      header({ name: 'package/', type: '5' }),
      fileEntry('package/dck-extension.json', '{"id":"acme.nord"}'),
      fileEntry('package/themes/nord.json', '{}', { type: '\0' }),
      end(),
    )

    const result = readTar(tar)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.map((entry) => [entry.kind, entry.path])).toEqual([
      ['directory', 'package/'],
      ['file', 'package/dck-extension.json'],
      ['file', 'package/themes/nord.json'],
    ])
    const manifest = result.value[1]
    expect(manifest?.kind === 'file' && decode(manifest.bytes)).toBe('{"id":"acme.nord"}')
  })

  it('should join the prefix and the name when a long path is split in the ustar header', () => {
    const tar = archive(fileEntry('nord.json', '{}', { prefix: 'package/themes' }), end())

    const result = readTar(tar)

    expect(result.ok && result.value[0]?.path).toBe('package/themes/nord.json')
  })

  it('should take the path and the size from an extended header when one precedes the entry', () => {
    const long = `package/${'deep/'.repeat(30)}nord.json`
    const tar = archive(pax({ path: long, mtime: '1700000000' }), fileEntry('short', '{}'), end())

    const result = readTar(tar)

    expect(result.ok && result.value.map((entry) => entry.path)).toEqual([long])
  })

  it('should take the size from an extended header when it overrides the header', () => {
    const data = encoder.encode('{"a":1}')
    const tar = archive(
      pax({ size: String(data.length) }),
      header({ name: 'nord.json', size: 0 }),
      padded(data),
      end(),
    )

    const result = readTar(tar)

    const entry = result.ok ? result.value[0] : undefined
    expect(entry?.kind === 'file' && decode(entry.bytes)).toBe('{"a":1}')
  })

  it.each([
    ['1', 'a hard link'],
    ['2', 'a symbolic link'],
    ['3', 'a character device'],
    ['4', 'a block device'],
    ['6', 'a pipe'],
    ['g', 'a global header'],
    ['K', 'a long link name'],
    ['L', 'a long name'],
    ['7', 'an unknown entry type'],
    ['V', 'an unknown entry type'],
  ])('should refuse the archive when an entry has type %s', (type, words) => {
    const tar = archive(fileEntry('package/entry', '/etc/passwd', { type }), end())

    const result = readTar(tar)

    expect(codeOf(result)).toBe('DCK-EXT-006')
    expect(detailOf(result)).toContain(`"package/entry" is ${words}`)
  })

  it('should refuse the archive when a header checksum is wrong', () => {
    const entry = fileEntry('package/nord.json', '{}')
    entry[0] = 'q'.charCodeAt(0)

    expect(codeOf(readTar(archive(entry, end())))).toBe('DCK-EXT-006')
  })

  it('should refuse the archive when it is not ustar', () => {
    const tar = archive(
      fileEntry('nord.json', '{}', { magic: 'nope\u0000\u0000\u0000\u0000' }),
      end(),
    )

    expect(codeOf(readTar(tar))).toBe('DCK-EXT-006')
  })

  it('should refuse the archive when an entry claims more bytes than the archive holds', () => {
    const tar = archive(
      header({ name: 'nord.json', size: 4096 }),
      padded(encoder.encode('{}')),
      end(),
    )

    expect(detailOf(readTar(tar))).toContain('runs past the end of the archive')
  })

  it('should refuse the archive when an entry claims 10 GB', () => {
    const tar = archive(header({ name: 'nord.json', size: 10 * 1024 ** 3 }), end())

    expect(detailOf(readTar(tar))).toContain(`an entry of ${10 * 1024 ** 3} bytes`)
  })

  it('should refuse the archive when a base-256 size is above the limit', () => {
    const sizeField = new Uint8Array(12)
    sizeField[0] = 0x80
    new DataView(sizeField.buffer).setUint32(8, PACKAGE_LIMITS.bytes + 1)
    const tar = archive(header({ name: 'nord.json', sizeField }), end())

    expect(detailOf(readTar(tar))).toContain(`an entry of ${PACKAGE_LIMITS.bytes + 1} bytes`)
  })

  it('should refuse the archive when a base-256 size is negative', () => {
    const sizeField = new Uint8Array(12).fill(0xff)
    const tar = archive(header({ name: 'nord.json', sizeField }), end())

    expect(detailOf(readTar(tar))).toContain('a malformed size')
  })

  it('should refuse the archive when the size field is not octal', () => {
    const tar = archive(header({ name: 'nord.json', sizeField: encoder.encode('12a') }), end())

    expect(detailOf(readTar(tar))).toContain('a malformed size')
  })

  it('should refuse the archive when a name hides a second name after a NUL', () => {
    const rawName = encoder.encode('nord.json\u0000../../.bashrc')
    const tar = archive(header({ name: '', rawName, size: 0 }), end())

    expect(detailOf(readTar(tar))).toContain('a name with a NUL character')
  })

  it('should refuse the archive when an extended path holds a NUL', () => {
    const tar = archive(pax({ path: 'nord.json\u0000x' }), fileEntry('nord.json', '{}'), end())

    expect(codeOf(readTar(tar))).toBe('DCK-EXT-006')
  })

  it('should refuse the archive when an extended header is malformed', () => {
    const data = encoder.encode('99 path=nord.json\n')
    const tar = archive(
      header({ name: 'PaxHeader', type: 'x', size: data.length }),
      padded(data),
      fileEntry('nord.json', '{}'),
      end(),
    )

    expect(detailOf(readTar(tar))).toContain('a malformed extended header')
  })

  it('should refuse the archive when an extended header has no entry after it', () => {
    expect(codeOf(readTar(archive(pax({ path: 'nord.json' }), end())))).toBe('DCK-EXT-006')
  })

  it('should refuse the archive when it is cut in the middle of an entry', () => {
    const whole = archive(fileEntry('nord.json', 'x'.repeat(2000)), end())

    expect(codeOf(readTar(whole.subarray(0, 1200)))).toBe('DCK-EXT-006')
  })

  it('should refuse the archive when it is cut inside a header', () => {
    const whole = archive(fileEntry('nord.json', '{}'), fileEntry('dusk.json', '{}'), end())

    expect(detailOf(readTar(whole.subarray(0, BLOCK * 2 + 100)))).toContain(
      'ends without its end blocks',
    )
  })

  it('should refuse the archive when entries follow a zero block in the middle', () => {
    const tar = archive(
      fileEntry('nord.json', '{}'),
      new Uint8Array(BLOCK),
      fileEntry('hidden.json', '{}'),
      end(),
    )

    expect(detailOf(readTar(tar))).toContain('data after the end of the archive')
  })

  it('should be empty when the archive holds only its end blocks', () => {
    expect(readTar(end())).toEqual({ ok: true, value: [] })
  })
})
