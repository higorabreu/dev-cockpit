import { isSecureAddress } from '../connections/url.ts'
import { NETWORK_CONNECTION } from './protocol.ts'

// Whether an extension that declared `network` may request `url`. `accountUrl` is the address of the
// account of the call it runs in, which `connection` stands for; outside a call it allows nothing. The
// request must also be safe to send a token to: https, or http on the local machine
export function allowsRequest(
  network: readonly string[],
  url: string,
  accountUrl: string | undefined,
): boolean {
  const target = URL.parse(url)
  if (target === null || !isSecureAddress(target)) return false
  const accountHost = accountUrl === undefined ? undefined : URL.parse(accountUrl)?.host
  return network.some((entry) =>
    entry === NETWORK_CONNECTION ? accountHost === target.host : entry === target.host,
  )
}
