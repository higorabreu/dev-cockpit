# Dev Cockpit extension API

The types of the API a Dev Cockpit extension receives when its code is activated, version 1. The package
holds only types: the cockpit passes the `dck` object to `activate`, so an extension imports nothing from
it at run time and bundles nothing of it.

**Status:** not published yet, and the cockpit does not run extension code yet. This package is the
contract under review in phase 3 ([plans/extension-host.md](../../plans/extension-host.md), D112). The
host that runs extensions is built next. The package will be published to npm as
`@devcockpit/extension-api`, and its manifest fields (`main`, `permissions`) will be documented in
[docs/extensions.md](../../docs/extensions.md) when the cockpit accepts them.

## A connector in one file

```ts
import type { Account, ConnectorImplementation, Dck, Failure, Result, User } from '@devcockpit/extension-api'

const unauthorized: Failure = { kind: 'unauthorized', detail: 'HTTP 401' }

export function activate(dck: Dck): void {
  const tracker: ConnectorImplementation = {
    async currentUser(account: Account, signal: AbortSignal): Promise<Result<User, Failure>> {
      const response = await dck.http.get({
        url: `${account.url}/api/me`,
        headers: { authorization: `Bearer ${account.token}` },
        signal,
      })
      if (!response.ok) return response
      if (response.value.status === 401) return { ok: false, error: unauthorized }
      const me = JSON.parse(response.value.body) as { login: string; name: string }
      return { ok: true, value: { username: me.login, name: me.name } }
    },
    async items(view, account, signal) {
      dck.log.info('listing', { view })
      return { ok: true, value: [] }
    },
  }
  dck.connectors.register('acme-tracker', tracker)
}
```

A real connector validates the body it reads and returns `invalidResponse` when it cannot.

## What `dck` holds

| Member | What it does |
| --- | --- |
| `api.version`, `api.minor` | The API version (equal to the manifest's `apiVersion`) and the additions this cockpit has |
| `extension.id`, `extension.version` | The extension's own id and version, from its manifest |
| `log.info`, `log.warn`, `log.error` | A line in the cockpit's log, tagged with the extension's id |
| `http.get` | A GET request to a host the manifest declares; fails only when there is no response |
| `connectors.register` | The code of a connector the manifest declares, once per id |

A connector implements `currentUser` (who the account is, checked when the user connects it) and `items`
(the rows of one of its views, at most 1000, all of the view's declared kind: `mergeRequest` or `issue`).
Each call receives the account with its token and a signal that aborts when the cockpit cancels the call.
The token is read from the system keyring for each call; an extension should not keep it.

## Results and failures

Nothing is thrown. Each operation returns `{ ok: true, value }` or `{ ok: false, error }`, and a connector
fails with one of seven kinds, which the cockpit shows in its own words under the connector's name:

| Kind | When |
| --- | --- |
| `unauthorized` | The service rejected the token |
| `forbidden` | The token is valid but may not read this |
| `notFound` | Nothing answers at the address, or the resource does not exist |
| `rateLimited` | The service asked to slow down |
| `unavailable` | No response: network, DNS, timeout or a server error |
| `invalidResponse` | The service answered with something the extension cannot read |
| `invalidAddress` | The address the user typed cannot be used |

`detail` is context for the log, such as `HTTP 401`, and must never hold a token or other secret. A thrown
error or a rejected promise fails the call as invalid data from the extension.

## Versions

The package's major version is the API version. Additions (a method, a field) raise the minor; an
extension that needs one raises its `engines.dck` and can read `dck.api.minor`. A breaking change is a
new API version, and the cockpit refuses an extension written for another one.

## Security

An extension's code runs with the user's rights: it can read files, start programs and use the network.
The permissions it declares are checked where it uses this API; they are not a sandbox.

## License

MIT, so an extension can import these types under any license. The cockpit itself is under the AGPL
3.0.
