// Profiles (dev mode, tests) share the system keyring: without a prefix, one would delete the other's token.
// An installed connector's key carries its extension's id, so a later extension that reuses the connector id
// is never handed the token
export const connectorTokenKey = (
  connector: string,
  profile: string | undefined,
  extension?: string,
): string => {
  const name = extension === undefined ? connector : `ext.${extension}.${connector}`
  return profile ? `${profile}:${name}.token` : `${name}.token`
}
