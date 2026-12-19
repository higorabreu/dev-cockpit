// Accepts the address with or without /api/v4 and with a trailing slash
export function normalizeBaseUrl(input: string): string {
  return input
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api\/v4$/, '')
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

// https, or http only on the local machine, and no user or password in it
export const isSecureAddress = (url: URL): boolean =>
  (url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname))) &&
  url.username === '' &&
  url.password === ''

// Returns the normalized address, or undefined when unusable: the token travels with it, so https only
// (http only on the local machine) and no user, query or fragment
export function parseServerUrl(input: string): string | undefined {
  const normalized = normalizeBaseUrl(input)
  let url: URL
  try {
    url = new URL(normalized)
  } catch {
    return undefined
  }
  if (!isSecureAddress(url) || url.search || url.hash) return undefined
  return normalized
}

// The root of a service that lives at the root of its host, so a pasted page link still finds it
export function parseSiteRoot(input: string): string | undefined {
  const url = URL.parse(input.trim())
  if (url === null || url.username || url.password) return undefined
  return parseServerUrl(url.origin)
}
