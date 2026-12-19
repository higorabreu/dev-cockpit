import { type ErrorBody, errorBody } from '../../ipc/protocol.ts'
import { fail, ok, type Result } from '../../result.ts'
import { PACKAGE_LIMITS, type PackageEntry } from './package.ts'

// A tar archive is a security boundary: only plain files and folders come out of it, everything a
// writer could use to reach outside the package (links, devices, long names, global headers) refuses it

const BLOCK = 512
const FILE_TYPES = new Set(['0', '\0'])
const FOLDER_TYPE = '5'
const PAX_TYPE = 'x'
const TYPE_NAMES: Readonly<Record<string, string>> = {
  '1': 'a hard link',
  '2': 'a symbolic link',
  '3': 'a character device',
  '4': 'a block device',
  '6': 'a pipe',
  g: 'a global header',
  K: 'a long link name',
  L: 'a long name',
}

const unsafe = (detail: string) => fail(errorBody('DCK-EXT-006', detail))
const latin1 = new TextDecoder('latin1')
const utf8 = new TextDecoder('utf-8', { fatal: true })

const isZero = (bytes: Uint8Array) => bytes.every((byte) => byte === 0)

// A text field ends at its first NUL; anything but NULs after it is a name hiding a second one
function field(header: Uint8Array, start: number, length: number): string | undefined {
  const bytes = header.subarray(start, start + length)
  const end = bytes.indexOf(0)
  if (end >= 0 && !isZero(bytes.subarray(end))) return undefined
  try {
    return utf8.decode(end < 0 ? bytes : bytes.subarray(0, end))
  } catch {
    // Not UTF-8: no portable file name
    return undefined
  }
}

// Octal digits with spaces or NULs around them, or base-256 when the first byte has its high bit set
function numberField(header: Uint8Array, start: number, length: number): number | undefined {
  const bytes = header.subarray(start, start + length)
  const first = bytes[0] ?? 0
  if (first & 0x80) {
    // 0xff starts a negative number
    if (first === 0xff) return undefined
    let value = first & 0x7f
    for (const byte of bytes.subarray(1)) {
      value = value * 256 + byte
      if (value > Number.MAX_SAFE_INTEGER) return undefined
    }
    return value
  }
  const text = latin1
    .decode(bytes)
    .replace(/[\0 ]+$/, '')
    .replace(/^ +/, '')
  return /^[0-7]+$/.test(text) ? Number.parseInt(text, 8) : text === '' ? 0 : undefined
}

function checksumHolds(header: Uint8Array): boolean {
  const stored = numberField(header, 148, 8)
  let sum = 0
  for (let index = 0; index < BLOCK; index++) {
    sum += index >= 148 && index < 156 ? 0x20 : (header[index] ?? 0)
  }
  return stored === sum
}

// Records are "<length> <key>=<value>\n", the length counting the whole record
function paxRecords(bytes: Uint8Array): Map<string, string> | undefined {
  const records = new Map<string, string>()
  let offset = 0
  while (offset < bytes.length) {
    const space = bytes.indexOf(0x20, offset)
    if (space < 0) return undefined
    const length = Number(latin1.decode(bytes.subarray(offset, space)))
    if (!Number.isInteger(length) || length <= space - offset + 1) return undefined
    const end = offset + length
    if (end > bytes.length || bytes[end - 1] !== 0x0a) return undefined
    let record: string
    try {
      record = utf8.decode(bytes.subarray(space + 1, end - 1))
    } catch {
      return undefined
    }
    const equals = record.indexOf('=')
    if (equals <= 0) return undefined
    records.set(record.slice(0, equals), record.slice(equals + 1))
    offset = end
  }
  return records
}

interface Override {
  readonly path?: string
  readonly size?: number
}

function paxOverride(data: Uint8Array): Result<Override, ErrorBody> {
  const records = paxRecords(data)
  if (records === undefined) return unsafe('a malformed extended header')
  const path = records.get('path')
  if (path?.includes('\0')) return unsafe('a name with a NUL character')
  const sizeText = records.get('size')
  if (sizeText !== undefined && !/^[0-9]+$/.test(sizeText)) return unsafe('a malformed size')
  return ok({ path, size: sizeText === undefined ? undefined : Number(sizeText) })
}

export function readTar(archive: Uint8Array): Result<readonly PackageEntry[], ErrorBody> {
  const entries: PackageEntry[] = []
  let override: Override | undefined
  let offset = 0
  while (offset + BLOCK <= archive.length) {
    const header = archive.subarray(offset, offset + BLOCK)
    if (isZero(header)) {
      if (override !== undefined) return unsafe('an extended header with no entry after it')
      // The end of the archive: anything after the zero blocks would be hidden from this reader
      if (!isZero(archive.subarray(offset))) return unsafe('data after the end of the archive')
      return ok(entries)
    }
    if (!checksumHolds(header)) return unsafe(`a damaged header at byte ${offset}`)
    if (!latin1.decode(header.subarray(257, 262)).startsWith('ustar')) {
      return unsafe('not a ustar archive')
    }
    const type = String.fromCharCode(header[156] ?? 0)
    const headerSize = numberField(header, 124, 12)
    if (headerSize === undefined) return unsafe(`a malformed size at byte ${offset}`)
    const size = override?.size ?? headerSize
    if (size > PACKAGE_LIMITS.bytes) return unsafe(`an entry of ${size} bytes`)
    const start = offset + BLOCK
    if (start + size > archive.length)
      return unsafe('an entry that runs past the end of the archive')
    const data = archive.subarray(start, start + size)
    offset = start + Math.ceil(size / BLOCK) * BLOCK

    if (type === PAX_TYPE) {
      if (override !== undefined) return unsafe('two extended headers in a row')
      const read = paxOverride(data)
      if (!read.ok) return read
      override = read.value
      continue
    }
    const name = field(header, 0, 100)
    const prefix = field(header, 345, 155)
    if (name === undefined || prefix === undefined) {
      return unsafe(`a name with a NUL character or not in UTF-8 at byte ${start - BLOCK}`)
    }
    const path = override?.path ?? (prefix === '' ? name : `${prefix}/${name}`)
    override = undefined
    if (FILE_TYPES.has(type)) entries.push({ kind: 'file', path, bytes: data })
    else if (type === FOLDER_TYPE) entries.push({ kind: 'directory', path })
    else return unsafe(`${JSON.stringify(path)} is ${TYPE_NAMES[type] ?? 'an unknown entry type'}`)
  }
  return unsafe('the archive ends without its end blocks')
}
