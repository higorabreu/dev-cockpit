import { describe, expect, it } from 'vitest'
import { parseComposePs } from './compose.ts'
import { portAddress, portUrl, publishedPorts } from './compose-ports.ts'

// The shape `docker compose ps --all --format json` prints for one container (Compose v2.21 and later)
const entry = (publishers: unknown, ports = '') => ({
  Command: '"docker-entrypoint.s…"',
  ExitCode: 0,
  Health: '',
  ID: '3f2a9c1b7d4e',
  Image: 'acme/backend:dev',
  Name: 'backend-api-1',
  Ports: ports,
  Project: 'backend',
  Publishers: publishers,
  Service: 'api',
  State: 'running',
  Status: 'Up 2 hours',
})

const publisher = (URL: string, PublishedPort: number, TargetPort = 80, Protocol = 'tcp') => ({
  URL,
  TargetPort,
  PublishedPort,
  Protocol,
})

describe('publishedPorts', () => {
  it('should count a port once when docker binds it on IPv4 and IPv6', () => {
    const ports = publishedPorts(
      entry([publisher('0.0.0.0', 8080), publisher('::', 8080)], '0.0.0.0:8080->80/tcp'),
    )

    expect(ports).toEqual([{ port: 8080, protocol: 'tcp', host: undefined }])
  })

  it('should skip a port the image only exposes when it is not published', () => {
    const ports = publishedPorts(entry([publisher('', 0, 5432), publisher('0.0.0.0', 8443, 443)]))

    expect(ports.map((port) => port.port)).toEqual([8443])
  })

  it('should keep udp apart from tcp and sort by port when both are published', () => {
    const ports = publishedPorts(
      entry([
        publisher('0.0.0.0', 8443, 443),
        publisher('0.0.0.0', 53, 53, 'udp'),
        publisher('0.0.0.0', 53, 53, 'tcp'),
        publisher('0.0.0.0', 8080),
      ]),
    )

    expect(ports.map((port) => `${port.port}/${port.protocol}`)).toEqual([
      '53/tcp',
      '53/udp',
      '8080/tcp',
      '8443/tcp',
    ])
  })

  it('should keep the bound address when the port listens on one interface only', () => {
    const ports = publishedPorts(
      entry([publisher('127.0.0.1', 9000), publisher('::1', 9000), publisher('fd00::5', 9100)]),
    )

    expect(ports).toEqual([
      { port: 9000, protocol: 'tcp', host: '127.0.0.1' },
      { port: 9100, protocol: 'tcp', host: 'fd00::5' },
    ])
  })

  it('should drop entries that are malformed or out of range when reading publishers', () => {
    const ports = publishedPorts(
      entry([
        null,
        ' 0.0.0.0:80',
        publisher('0.0.0.0', 70000),
        publisher('0.0.0.0', 8.5),
        { ...publisher('0.0.0.0', 8000), PublishedPort: '8000' },
        publisher('0.0.0.0', 132, 132, 'sctp'),
        publisher('evil.example.com', 8001),
        publisher('0.0.0.0', 8080),
      ]),
    )

    expect(ports.map((port) => port.port)).toEqual([8080])
  })

  it('should read the ports text when an older compose prints no publishers', () => {
    const ports = publishedPorts({
      Service: 'api',
      Ports:
        '0.0.0.0:8080->80/tcp, :::8080->80/tcp, [::]:8443->443/tcp, 5432/tcp, 127.0.0.1:9000-9001->9000-9001/tcp, 0.0.0.0:5353->5353/udp',
    })

    expect(ports).toEqual([
      { port: 5353, protocol: 'udp', host: undefined },
      { port: 8080, protocol: 'tcp', host: undefined },
      { port: 8443, protocol: 'tcp', host: undefined },
      { port: 9000, protocol: 'tcp', host: '127.0.0.1' },
      { port: 9001, protocol: 'tcp', host: '127.0.0.1' },
    ])
  })

  it('should list no ports when the container has none published', () => {
    expect(publishedPorts(entry(null))).toEqual([])
    expect(publishedPorts({ Service: 'api' })).toEqual([])
    expect(publishedPorts({ Ports: '0.0.0.0:1000-2000->1000-2000/tcp, garbage' })).toEqual([])
  })

  it('should carry the ports into each container when parsing compose ps', () => {
    const output = [
      JSON.stringify(entry([publisher('0.0.0.0', 8080), publisher('::', 8080)])),
      JSON.stringify({ ...entry(null), Service: 'postgres', Name: 'backend-postgres-1' }),
    ].join('\n')

    const containers = parseComposePs(output)

    expect(containers.map((c) => [c.service, c.ports.map((p) => p.port)])).toEqual([
      ['api', [8080]],
      ['postgres', []],
    ])
  })
})

describe('portAddress', () => {
  it('should name localhost when the port listens on every interface', () => {
    expect(portAddress({ port: 8080, protocol: 'tcp', host: undefined })).toBe('localhost:8080')
  })

  it('should name the bound address when there is one, IPv6 in brackets', () => {
    expect(portAddress({ port: 9000, protocol: 'tcp', host: '127.0.0.1' })).toBe('127.0.0.1:9000')
    expect(portAddress({ port: 9000, protocol: 'tcp', host: '::1' })).toBe('[::1]:9000')
  })
})

describe('portUrl', () => {
  it('should give an http address when the port is tcp', () => {
    expect(portUrl({ port: 8080, protocol: 'tcp', host: undefined })).toBe('http://localhost:8080')
    expect(portUrl({ port: 9000, protocol: 'tcp', host: '::1' })).toBe('http://[::1]:9000')
  })

  it('should give no address to open when the port is udp', () => {
    expect(portUrl({ port: 5353, protocol: 'udp', host: undefined })).toBeUndefined()
  })
})
