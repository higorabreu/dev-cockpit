import type { PublishedPort } from '../ports/environment.ts'

// Docker writes these for a port published on every interface, IPv4 and IPv6
const EVERY_INTERFACE = new Set(['', '0.0.0.0', '::'])
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/
const IPV6 = /^[0-9a-f:.]{2,45}$/i
// A published range wider than this is not a list of services to open one by one
const MAX_RANGE = 64

// Undefined for every interface, null for an address that is not an IP
function hostOf(address: string): string | null | undefined {
  const bare = address.startsWith('[') && address.endsWith(']') ? address.slice(1, -1) : address
  if (EVERY_INTERFACE.has(bare)) return undefined
  if (IPV4.test(bare) || (bare.includes(':') && IPV6.test(bare))) return bare
  return null
}

function portOf(port: unknown, protocol: unknown, address: unknown): PublishedPort | undefined {
  const valid = typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535
  if (!valid) return undefined
  if (protocol !== 'tcp' && protocol !== 'udp') return undefined
  const host = hostOf(typeof address === 'string' ? address : '')
  return host === null ? undefined : { port, protocol, host }
}

// `Publishers`: one entry per binding, with `PublishedPort` 0 for a port the image only exposes
function fromPublishers(publishers: readonly unknown[]): PublishedPort[] {
  return publishers.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return []
    const record = entry as Record<string, unknown>
    return portOf(record.PublishedPort, record.Protocol, record.URL) ?? []
  })
}

// `Ports`, the table's text: "0.0.0.0:8080->80/tcp, [::]:8080->80/tcp, 127.0.0.1:9000-9001->9000-9001/tcp"
function fromText(text: string): PublishedPort[] {
  return text.split(',').flatMap((part) => {
    const match = /^(.*):(\d+)(?:-(\d+))?->\d+(?:-\d+)?\/([a-z]+)$/.exec(part.trim())
    if (!match) return []
    const [, address, first, last, protocol] = match
    const from = Number(first)
    const to = last === undefined ? from : Number(last)
    if (to < from || to - from >= MAX_RANGE) return []
    return Array.from({ length: to - from + 1 }, (_, offset) =>
      portOf(from + offset, protocol, address),
    ).flatMap((port) => port ?? [])
  })
}

// Every interface first, then IPv4, which a browser reaches as typed
const rank = (port: PublishedPort) =>
  port.host === undefined ? 0 : port.host.includes(':') ? 2 : 1

// The ports of one `docker compose ps --format json` entry that the host can reach, one per port and
// protocol; the IPv4 and IPv6 bindings of the same port count once
export function publishedPorts(entry: Readonly<Record<string, unknown>>): readonly PublishedPort[] {
  const found = Array.isArray(entry.Publishers)
    ? fromPublishers(entry.Publishers)
    : typeof entry.Ports === 'string'
      ? fromText(entry.Ports)
      : []
  const chosen = new Map<string, PublishedPort>()
  for (const port of found) {
    const key = `${port.port}/${port.protocol}`
    const kept = chosen.get(key)
    if (!kept || rank(port) < rank(kept)) chosen.set(key, port)
  }
  return [...chosen.values()].sort(
    (a, b) => a.port - b.port || a.protocol.localeCompare(b.protocol),
  )
}

// Where a client reaches the port: localhost when it listens on every interface, else its address
export function portAddress(port: PublishedPort): string {
  if (port.host === undefined) return `localhost:${port.port}`
  return port.host.includes(':') ? `[${port.host}]:${port.port}` : `${port.host}:${port.port}`
}

// Only a TCP port can serve a page; a UDP one has no address to open
export function portUrl(port: PublishedPort): string | undefined {
  return port.protocol === 'tcp' ? `http://${portAddress(port)}` : undefined
}
