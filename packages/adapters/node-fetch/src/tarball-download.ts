import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { errorBody, fail, ok, PACKAGE_LIMITS, type TarballDownload } from '@dck/core'

const TIMEOUT_MS = 60_000

export interface TarballDownloadDeps {
  readonly fetch: typeof fetch
  readonly userAgent: string
}

const tooLarge = () =>
  fail(errorBody('DCK-EXT-006', `the tarball is larger than ${PACKAGE_LIMITS.download} bytes`))

// Reads the body chunk by chunk and stops at the limit, so a lying or missing length cannot fill memory
async function readCapped(response: Response): Promise<Uint8Array | undefined> {
  const reader = response.body?.getReader()
  if (reader === undefined) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > PACKAGE_LIMITS.download) {
      await reader.cancel()
      return undefined
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

export function createTarballDownload(deps: TarballDownloadDeps): TarballDownload {
  return {
    async download(url, integrity) {
      let compressed: Uint8Array | undefined
      try {
        const response = await deps.fetch(url, {
          headers: { 'user-agent': deps.userAgent },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        if (!response.ok) {
          await response.body?.cancel()
          return fail(errorBody('DCK-EXT-005', `HTTP ${response.status} for ${url}`))
        }
        if (Number(response.headers.get('content-length')) > PACKAGE_LIMITS.download) {
          await response.body?.cancel()
          return tooLarge()
        }
        compressed = await readCapped(response)
      } catch (error) {
        return fail(errorBody('DCK-EXT-005', `${url}: ${String(error)}`))
      }
      if (compressed === undefined) return tooLarge()

      // The hash is checked on the bytes as downloaded, before anything reads them
      const digest = `sha512-${createHash('sha512').update(compressed).digest('base64')}`
      if (digest !== integrity) {
        return fail(errorBody('DCK-EXT-007', `${url} does not match the registry's SHA-512`))
      }
      try {
        return ok(
          new Uint8Array(gunzipSync(compressed, { maxOutputLength: PACKAGE_LIMITS.archive })),
        )
      } catch (error) {
        const code = (error as { code?: string }).code
        const detail =
          code === 'ERR_BUFFER_TOO_LARGE'
            ? `the archive inflates to more than ${PACKAGE_LIMITS.archive} bytes`
            : `the tarball is not gzip: ${String(error)}`
        return fail(errorBody('DCK-EXT-006', detail))
      }
    },
  }
}
