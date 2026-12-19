const BLOCK = 512
const encoder = new TextEncoder()

export interface TarEntry {
  // Up to 100 characters; a folder ends with a slash
  readonly path: string
  readonly content?: string
  // The ustar type flag: 0 a file, 5 a folder, 2 a symbolic link
  readonly type?: string
}

function header(entry: TarEntry, size: number): Uint8Array {
  const block = new Uint8Array(BLOCK)
  const octal = (value: number, length: number) =>
    encoder.encode(`${value.toString(8).padStart(length - 1, '0')}\0`)
  block.set(encoder.encode(entry.path), 0)
  block.set(octal(0o644, 8), 100)
  block.set(octal(0, 8), 108)
  block.set(octal(0, 8), 116)
  block.set(octal(size, 12), 124)
  block.set(octal(0, 12), 136)
  block[156] = (entry.type ?? (entry.path.endsWith('/') ? '5' : '0')).charCodeAt(0)
  block.set(encoder.encode('ustar\u000000'), 257)
  block.fill(0x20, 148, 156)
  const sum = block.reduce((total, byte) => total + byte, 0)
  block.set(encoder.encode(`${sum.toString(8).padStart(6, '0')}\0 `), 148)
  return block
}

// A plain ustar archive with its end blocks, for tests of what reads one
export function tarOf(entries: readonly TarEntry[]): Uint8Array {
  const parts = entries.flatMap((entry) => {
    const data = encoder.encode(entry.content ?? '')
    const padded = new Uint8Array(Math.ceil(data.length / BLOCK) * BLOCK)
    padded.set(data)
    return [header(entry, data.length), padded]
  })
  parts.push(new Uint8Array(BLOCK * 2))
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}
