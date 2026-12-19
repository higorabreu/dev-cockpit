import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { PACKAGE_LIMITS } from '@dck/core'
import { describe, expect, it } from 'vitest'
import { createTarballDownload } from './tarball-download.ts'

const URL = 'https://npm.example.com/@acme/dck-nord/-/dck-nord-1.2.0.tgz'
const integrityOf = (bytes: Uint8Array) =>
  `sha512-${createHash('sha512').update(bytes).digest('base64')}`

function setup(reply: () => Response | Promise<Response>) {
  const requests: { url: string; headers: unknown }[] = []
  const downloads = createTarballDownload({
    fetch: (async (url: string, init?: RequestInit) => {
      requests.push({ url, headers: init?.headers })
      return reply()
    }) as unknown as typeof fetch,
    userAgent: 'dev-cockpit/0.17.0',
  })
  return { downloads, requests }
}

const codeOf = (result: { ok: boolean; error?: { data?: { code: string } } }) =>
  result.ok ? undefined : result.error?.data?.code

describe('createTarballDownload', () => {
  it('should return the inflated archive when the hash matches the registry', async () => {
    const tar = new TextEncoder().encode('a tar archive')
    const tgz = gzipSync(tar)
    const { downloads, requests } = setup(() => new Response(tgz))

    const result = await downloads.download(URL, integrityOf(tgz))

    expect(result.ok && new TextDecoder().decode(result.value)).toBe('a tar archive')
    expect(requests).toEqual([{ url: URL, headers: { 'user-agent': 'dev-cockpit/0.17.0' } }])
  })

  it('should refuse the tarball before inflating it when the hash does not match', async () => {
    const tgz = gzipSync(new TextEncoder().encode('a tar archive'))
    const { downloads } = setup(() => new Response(tgz))

    const result = await downloads.download(URL, integrityOf(new Uint8Array([1, 2, 3])))

    expect(codeOf(result)).toBe('DCK-EXT-007')
  })

  it('should refuse the tarball when the server announces more than the limit', async () => {
    const { downloads } = setup(
      () =>
        new Response('x', { headers: { 'content-length': String(PACKAGE_LIMITS.download + 1) } }),
    )

    const result = await downloads.download(URL, integrityOf(new Uint8Array()))

    expect(codeOf(result)).toBe('DCK-EXT-006')
  })

  it('should stop reading when the body grows past the limit without a length', async () => {
    let sent = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1024 * 1024
        controller.enqueue(new Uint8Array(1024 * 1024))
      },
    })
    const { downloads } = setup(() => new Response(body))

    const result = await downloads.download(URL, integrityOf(new Uint8Array()))

    expect(codeOf(result)).toBe('DCK-EXT-006')
    expect(sent).toBeLessThanOrEqual(PACKAGE_LIMITS.download + 2 * 1024 * 1024)
  })

  it('should refuse a small tarball when it inflates past the archive limit', async () => {
    const bomb = gzipSync(new Uint8Array(PACKAGE_LIMITS.archive + 1))
    const { downloads } = setup(() => new Response(bomb))

    const result = await downloads.download(URL, integrityOf(bomb))

    expect(codeOf(result)).toBe('DCK-EXT-006')
    expect(result.ok ? '' : result.error.message).toContain('inflates to more than')
  })

  it('should refuse the tarball when it is not gzip', async () => {
    const plain = new TextEncoder().encode('not gzip')
    const { downloads } = setup(() => new Response(plain))

    const result = await downloads.download(URL, integrityOf(plain))

    expect(codeOf(result)).toBe('DCK-EXT-006')
  })

  it('should fail as unreachable when the server answers with an error', async () => {
    const { downloads } = setup(() => new Response('gone', { status: 503 }))

    expect(codeOf(await downloads.download(URL, 'sha512-x'))).toBe('DCK-EXT-005')
  })

  it('should fail as unreachable when the network drops', async () => {
    const { downloads } = setup(() => {
      throw new TypeError('fetch failed')
    })

    expect(codeOf(await downloads.download(URL, 'sha512-x'))).toBe('DCK-EXT-005')
  })
})
