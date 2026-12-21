// What the host keeps of the daemon's environment, so a token a user exported for another tool is not
// handed to every extension. Hygiene, not a boundary: an extension can still read the user's files
const HOST_ENVIRONMENT = [
  'PATH',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  // Windows networking fails without it
  'SYSTEMROOT',
  'LANG',
  'LC_ALL',
  'TZ',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
  'https_proxy',
  'http_proxy',
  'no_proxy',
  'NODE_EXTRA_CA_CERTS',
  // The packaged app's binary is Electron, which runs as Node only with it
  'ELECTRON_RUN_AS_NODE',
  'DCK_PROFILE',
]

export function hostEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const kept: Record<string, string> = {}
  for (const name of HOST_ENVIRONMENT) {
    const value = environment[name]
    if (value !== undefined) kept[name] = value
  }
  return kept
}
