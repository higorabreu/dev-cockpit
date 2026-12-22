# Extension host: code extensions in a process of their own

**Status:** Approved (D112), steps 1 to 3 done. The maintainer accepted the recommendation of every open question
on 2026-12-19.

## Goal

Phase 3 of [extensions.md](extensions.md): a developer installs a connector that does not ship with the app
(a tracker, a code review service) and it works like GitHub, GitLab and Jira do, in Connections and in the
Work screen. Its code runs in **one extension host process** written against a small API package, with the
permissions it declares shown and approved at install. A user with no code extension pays nothing: no new
process, no new memory, no new start time. D35 decided the model (the VS Code one); this plan designs it
from the three real connectors, as D5 asks, and splits it into small PRs each useful alone.

The MCP server is out of scope; its scope is refined separately.

## Starting point

What the code does today, and what constrains the design:

- **A connector's code runs in two processes.** The window checks an account (`currentUser`, in
  `shell/src/connections/`) and the daemon fetches the lists (`ViewSource.items`, in
  `daemon/src/connector-views.ts`). The connector registry (D109, `plans/connector-registry.md`) puts
  both behind one list, the composition package `@dck/connectors` (`packages/connectors`), whose entries
  have a `kind` (`codeReview`, `issueTracker`), the address and e-mail rules with their error codes, a
  cache file, and a `clients(context)` factory; the daemon and the shell both consume it.
- **Connector texts are keys of the app's catalogs** (`messageKey` in `core/src/connectors/connector.ts`),
  so a third-party extension cannot declare a connector even once code can run.
- **The three services fail in the same seven ways:** `DCK-GLB-001` to `007`, `DCK-GHB-001` to `007` and
  `DCK-JRA-001` to `007` are the same kinds (token rejected, access denied, address not found, rate limit,
  not responding, unexpected response, invalid address); Jira adds an invalid e-mail. That is the
  failure contract to extract.
- **The daemon does not read `settings.json`.** The window pushes each connector's account to it
  (`views.configure`), and the daemon reads the token from the keyring on every fetch (D46).
- **The manifest refuses code today:** `run`, `main`, `permissions` and `activationEvents` are
  `DCK-EXT-002`, and only `built-in` extensions may contribute `connectors`.
- **Installing exists** (D111, `plans/ext-install.md`): `dck ext install` from a folder,
  a git URL or npm, nothing run, `dependencies` and `bundleDependencies` refused, a `.dck-source.json`
  provenance file in the extension folder, a `[y/N]` confirmation, `--yes`/`-y` to skip it, and exit 64
  without a terminal and without `--yes`. It added `DCK-EXT-004` to `008`.
- **Memory has little room.** The idle cockpit measured 322 MB on the maintainer's machine with the GPU,
  28 MB under the 350 MB budget (D89, D90, `plans/performance.md`); the daemon alone is about 42 MB PSS.

Measured for this plan on 2026-12-19, on the development container (x86_64, 4 cores, Linux, no cockpit
running), with the Electron binary the app ships (45.7.0, run as Node with `ELECTRON_RUN_AS_NODE=1`, Node
24.23.0). The scripts stay out of the repository.

| What | Result |
| --- | --- |
| An idle process shaped like the host (IPC channel open, `node:https`, `node:net` and `node:crypto` loaded) | 28 to 29 MB PSS, 90 MB RSS (3 runs); plain Node 22.23.5: 23 MB PSS, 40 MB RSS |
| Spawn to the first IPC message from the child | 39 ms median, 43 ms worst (15 runs); plain Node 22: 21 ms |
| A 1000-item merge request list as one JSON-RPC result | 400 KB; 1.4 ms to stringify and parse (50 runs, Node 22) |

The RSS is mostly the Electron binary's shared pages; with the cockpit running the host shares them with
the window and the daemon, so its PSS can only be lower than measured here. A host that ran for every user
would not fit in the 28 MB left; a host that runs only for a code extension does.

## Decisions

### Process model

- **One shared host process** for every code extension, not one per extension. VS Code runs all local
  extensions in one Node host; Orca forks one worker per plugin (at most 5, reaped after 5 minutes idle).
  One process costs about 30 MB once instead of per extension, which is what the light premise asks. Every
  message names its extension, so splitting into several hosts later needs no protocol change.
- **The daemon spawns and supervises it, as its own child.** The daemon already holds the connector work
  that outlives the window (D2), and the views and their cache stay there. The window and the CLI never
  talk to the host.
- **Same binary as the daemon:** `process.execPath` with `ELECTRON_RUN_AS_NODE=1` inherited (Electron as
  Node 24 in the packaged app; plain Node 24 under `dck daemon` and in development). Extensions target
  Node 24. The host script `extension-host.cjs` is built beside `daemon.cjs` in the shell's `dist` and
  beside the CLI's bundle; a missing script makes code extensions fail with "could not start", nothing
  else.
- **Spawning goes through `@dck/adapter-node-net`** (it already owns the daemon's IPC): a child with a
  Node IPC channel becomes a core `Transport`, and the host side gets the matching transport over its
  parent channel. No `node:child_process` outside an adapter, so the boundary tests get no exception.
- **A short environment.** The host gets an allowlist of the daemon's environment (`PATH`, `HOME`,
  `USERPROFILE`, `APPDATA`, `LANG`, `LC_ALL`, `TZ`, `HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY`,
  `NODE_EXTRA_CA_CERTS`, `ELECTRON_RUN_AS_NODE`, `DCK_PROFILE`), so a token a user exported for another
  tool is not handed to every extension for free. This is hygiene, not a boundary: the extension can read
  the user's files.
- **Lazy, by contribution.** The host starts on the first call for a connector of an approved, enabled
  code extension: a `connectors.verify` while the user connects an account, or a `views.configure` with an
  account followed by a refresh. With no such account there is no host, whatever is installed.
- **Idle exit after 10 minutes with no call.** The window refreshes a badge view when it is shown and the
  data is older than 5 minutes (`WARM_STALE_MS`), and a list when the Work screen opens and the data is
  older than 1 minute; between refreshes the daemon serves the stored snapshot without the host. So the
  host lives while the cockpit is in use and leaves 10 minutes after; the next refresh starts it again
  (about 40 ms plus activation) while the stored list shows. The host also exits as soon as its IPC
  channel closes, so a daemon that exits or is replaced (D2's protocol check) never leaves one behind.

### Supervision

| Event | Policy |
| --- | --- |
| Start | `host.initialize` must answer within 10 s, `extension.activate` within 10 s; a miss counts as a crash |
| Call | Each call has a 30 s deadline; at the deadline the daemon sends `$/cancelRequest` and the call fails with "call timed out" |
| Unresponsive | After a deadline the daemon sends `host.ping`; no answer in 5 s kills the host (a busy loop blocks every extension in a shared host) and counts as a crash |
| Crash | Restart after 0.5 s, 2 s, then 5 s; the 4th crash within 5 minutes stops the host |
| Stopped | Calls fail with "stopped after repeated failures"; the state clears on the next extension change (`extensions.reload`) or daemon start |
| Shutdown | `host.shutdown`, each `deactivate()` gets 2 s, then the process is killed |

The 5-minute window is VS Code's, which stops its host at the third crash in it ("terminated unexpectedly
3 times within the last 5 minutes"); the three restarts and their backoff are Orca's supervisor, which
cites the same window. A crash is logged with the active extensions and the extensions of the calls in
flight, which names the culprit when one extension was running. The policy is a pure function in the
core; the supervisor in the daemon applies it with an injected clock and spawn.

### The API, version 1

`@dck/extension-api` is a **types-only package**: the API object is handed to `activate`, as Orca passes
`orca` to its workers, instead of a module the host intercepts, as VS Code does with `vscode`. Version 1
has only what GitHub, GitLab and Jira use; the rest is designed below and waits for a real extension (D5).

```ts
// dist/extension.js of an installed extension
export function activate(dck: Dck): void | Promise<void>
export function deactivate(): void | Promise<void> // optional, 2 s

interface Dck {
  readonly api: { readonly version: 1; readonly minor: number }
  readonly extension: { readonly id: string; readonly version: string }
  readonly log: {
    info(message: string, fields?: Record<string, string | number | boolean>): void
    warn(message: string, fields?: Record<string, string | number | boolean>): void
    error(message: string, fields?: Record<string, string | number | boolean>): void
  }
  // The HttpClient port's shape: only fails when there is no response; an error status is a response
  readonly http: {
    get(request: { url: string; headers?: Record<string, string>; timeoutMs?: number; signal?: AbortSignal }):
      Promise<Result<{ status: number; headers: Record<string, string>; body: string }, Failure>>
  }
  readonly connectors: {
    // Only ids the manifest declares under contributes.connectors
    register(id: string, connector: ConnectorImplementation): void
  }
}

interface Account { readonly url: string; readonly email?: string; readonly token: string }

interface ConnectorImplementation {
  currentUser(account: Account, signal: AbortSignal):
    Promise<Result<{ username?: string; name: string }, Failure>>
  // Items of the view's declared kind: mergeRequest or issue, the product's own shapes
  items(view: string, account: Account, signal: AbortSignal): Promise<Result<readonly ViewItem[], Failure>>
}

type Result<T, F> = { ok: true; value: T } | { ok: false; error: F }
type Failure = {
  kind:
    | 'unauthorized' | 'forbidden' | 'notFound' | 'rateLimited'
    | 'unavailable' | 'invalidResponse' | 'invalidAddress'
  detail?: string
}
```

- **`ViewItem` is the product's union** (`mergeRequest` or `issue`), copied into the API package so it
  stays types only, and kept equal to the core's `viewItemSchema` by a type test. A new item kind is a
  product change, not an extension's.
- **Results, not exceptions**, as in the product (AGENTS.md), so the adapters port unchanged. A thrown
  error or a rejected promise in an implementation becomes "invalid data from an extension" for that
  call and is logged with the extension's id.
- **The account token is handed in per call.** The daemon reads it from the keyring on every call, as
  today, so it never sits in the host between calls. Since connector ids are unique and an installed
  connector's keyring key carries its extension id (below), an extension only ever receives tokens the
  user typed into its own connectors: the connection token is a namespaced secret already.
- **Logs** go to the host's stderr as JSON lines with `extension` added, through the daemon's log file.
  The host's stdout and stderr both go there, so a stray `console.log` reaches the log and cannot corrupt
  the protocol, which has its own channel.
- **`http` honors the declared network permission** (below) and is the port's `get` only: the three
  connectors only read with GET, and reading is all a connector does in this phase (D7).

Designed now, built as minor versions when an extension needs them:

| Minor | Adds | Shape |
| --- | --- | --- |
| `secrets` | Secrets of the extension's own beyond its connection token (an OAuth refresh token) | `get`, `set`, `delete` under `<profile>:ext.<extension id>.<key>`; a request to the daemon, which owns the keyring and the namespace; permission `secrets` |
| `settings` | Values the user sets for the extension | Declared in `contributes.settings` (key, type, default), read from `extensions.settings.<id>` in `settings.json`, pushed by the window to the daemon as accounts are; read-only `get` and `onDidChange` |
| `storage` | A folder of its own for files | `<state dir>/extensions/<id>/`, created on first use |
| `http.post` | Query APIs that read through POST (GraphQL) | Same shape as `get` with a `body` |

### Activation

**Inferred from contributions, with no `activationEvents` field.** In version 1 the only trigger is the
first call for a connector the extension contributes. VS Code infers activation from contributions since
1.74 and discourages `*`, which made startup slow; dck starts there. `activationEvents` stays refused
(`DCK-EXT-002`) until a contribution exists whose trigger cannot be inferred. Data contributions (themes,
D108) are read by the app and never start the host.

### Wire protocol

JSON-RPC 2.0, the daemon's protocol, over the child's Node IPC channel wrapped as the core `Transport`. The
channel is private to the two processes (no socket path another process could connect to and pose as the
host), message framed, and portable to Windows. Messages are validated with the same schemas as the
daemon's (`parseMessage` split out of `LineDecoder`), and every method's params and result with zod/mini in
`core/src/extension-host/protocol.ts`.

Daemon to host:

| Method | Params | Result |
| --- | --- | --- |
| `host.initialize` | `apiVersion`, `apiMinor`, `appVersion` | `{ apiVersion }` |
| `extension.activate` | `extension`, `location`, `main`, `permissions` (the approved ones) | `{ connectors: string[] }`, the ids it registered |
| `extension.deactivate` | `extension` | `{}` |
| `connector.currentUser` | `connector`, `account` | `{ ok: true, user } \| { ok: false, failure }` |
| `connector.items` | `connector`, `view`, `account` | `{ ok: true, items } \| { ok: false, failure }` |
| `host.ping` | none | `'pong'` |
| `host.shutdown` | none | `{}` |
| `$/cancelRequest` (notification) | `id` | none |

The host sends no request in version 1; the `secrets` and `settings` minors add host-to-daemon requests
so the daemon enforces the namespace. Expected failures are result values; JSON-RPC errors are only for
protocol faults and bugs (`DCK-IPC-001` to `004`).

```
→ {"jsonrpc":"2.0","id":2,"method":"extension.activate","params":{"extension":"acme.tracker","location":"/home/ana/.config/dev-cockpit/extensions/acme.tracker","main":"dist/extension.js","permissions":{"network":["connection"]}}}
← {"jsonrpc":"2.0","id":2,"result":{"connectors":["acme-tracker"]}}
→ {"jsonrpc":"2.0","id":7,"method":"connector.items","params":{"connector":"acme-tracker","view":"acme-tasks","account":{"url":"https://tracker.example.com","token":"<token>"}}}
← {"jsonrpc":"2.0","id":7,"result":{"ok":true,"items":[{"kind":"issue","id":"91","key":"ACME-12","summary":"Add the login page","url":"https://tracker.example.com/i/ACME-12","project":"ACME","type":"Task","status":"Doing","statusCategory":"progress","updatedAt":"2026-12-18T10:00:00Z"}]}}
← {"jsonrpc":"2.0","id":8,"result":{"ok":false,"failure":{"kind":"unauthorized","detail":"HTTP 401"}}}
```

The daemon checks every answer: `activate` must register exactly the declared connector ids (an undeclared
one is refused and logged, a declared one never registered is logged and left out, as an enabled connector
without code is today); items are parsed with `viewItemSchema`, must be of the view's declared kind and at
most 1000 per view (the built-ins' own ceiling), and a bad payload fails the call with "invalid data from
an extension" and is not forwarded.

### Built-in connectors

- **They stay in the daemon, in process, and the registry entries are wrapped, not replaced.** The core
  gains one port, `ConnectorSource` (`currentUser(account)`, `items(view, account)`, returning
  `Result<..., ErrorBody>`). The daemon adapts a registry entry to it (`codeReview` maps a view to its list,
  `issueTracker` to its assigned issues) and adapts an installed connector to it through a proxy that calls
  the host and maps a `Failure` kind to the generic connector codes. The views service and the connection
  checks see only `ConnectorSource`. The registry stays the one list of what ships with the app, its
  stored names and error codes untouched, so built-in users see no change. Rewriting the built-ins as
  `activate(dck)` modules would replace the registry and buy nothing in process: there is nothing to
  activate.
- **Not in the host:** about 30 MB for every user with an account would break the idle budget. The API
  shape matches the built-ins' anyway (`Dck.http` is the `HttpClient` port; a `ConnectorImplementation`
  is a `ConnectorSource` with failure kinds), and the parity test runs the GitLab entry's client through
  the real host as a test extension, so the API is proven by a real connector across the process
  boundary. This refines D35's "the built-in connectors use the same API".
- **Prerequisite: the connection check moves to the daemon.** New daemon methods `connectors.verify`
  (`connector`, `account`, `token`: parse the address with the entry's rules, check with a client that
  keeps no rate limit, as the window's does today) and `connectors.status` (`connector`, `account`: the
  stored token from the keyring). The window keeps storing and deleting the token and the address. The
  shell then stops consuming the registry's `clients` and imports only a `@dck/connectors/declarations`
  subpath (extension, declaration, no adapter), as it imports only `@dck/daemon/secret-store` (D46); the
  daemon becomes the only consumer of the client factories, and connector code has one home. The token
  crosses the daemon's socket once per connect, inside the private folder `listenOn` checks, and is never
  logged. Connect needs the daemon, which the window always launches; without it the section shows
  `DCK-DMN-002`.

### Manifest

- **`main`**: a relative path inside the extension folder to a `.js`, `.mjs` or `.cjs` file, without `..`;
  no TypeScript in the host (authors compile and bundle). Loaded with `import()` of its file URL.
- **`permissions`**: `{ "network": [...] }` (below). An extension with `main` and no `permissions` may not
  use the network through the API.
- **Only the `installed` source may have `main`** (folders installed by `dck ext install`, and linked
  folders). A repository's `.dck/` and the global folder never run code, so cloning a repository can never
  run its code: VS Code had to add Workspace Trust to undo that path; dck never opens it. A `main` from
  another source refuses the extension (`DCK-EXT-002`).
- **`connectors` opens to installed extensions that have `main`.** An installed connector id may not be one
  a built-in connector uses, even disabled, so a third-party extension can never be handed a built-in
  account's token. Its keyring key is `<profile>:ext.<extension id>.<connector id>.token`, its settings
  entry stays `connections.<id>`, and its views cache is `extension-<connector id>-views-cache.json` in the
  state directory.
- **`run` and `activationEvents` stay refused** (`DCK-EXT-002`).
- **`apiVersion` stays `1`.** The changes are additions; a cockpit older than step 5 refuses `main` with
  `DCK-EXT-002`, which reads right.

### Texts of an installed connector

An installed extension cannot add keys to the app's catalogs. A connector text (`title`, `description`,
`empty`, `token.label`, `token.hint`, `token.permissions`) is either a key of the app's catalogs (so
`views.review` and `views.mine` stay available) or `%key%`, looked up in the extension's `l10n/en.json`
(required when any `%key%` is used) and `l10n/<locale>.json`, falling back to English; this is VS Code's
`package.nls.json` pattern. A missing key or file refuses the extension (`DCK-EXT-001`). The window
resolves the texts with every locale the extension ships and the interface picks by its language, so a
language change needs no round trip. Third-party text goes through the same `printable` filter as
`dck ext list` and the same lengths as the schema; the app cannot hold it to its formal tone, and the docs
say so.

### Permissions and approval

Permissions are **a declaration the user approves and the host API honors, not a sandbox** (D35). They
catch an extension that reaches further than it said; they do not stop one that means harm.

- **Running code is itself the first permission.** Every extension with `main` shows "Runs code on this
  computer with your user's rights" before anything else.
- **`network`** lists `"connection"` (the host of the address the user types for the account, exactly as
  the connector's address rule normalized it) and exact host names (`api.github.com`, for a connector whose
  github.com address talks to that host). No wildcards. `dck.http.get` refuses any other host with
  "request outside declared permissions", and the host logs it with the extension's id. An extension can
  still use `fetch`; the docs say so.
- **Shown at install.** The install summary of D111 gains the code line and one line per network entry,
  in plain words ("Connects to the address you enter for its account", "Connects to api.github.com").
- **Stored outside `settings.json`:** `extension-approvals.json` in the config directory, written through
  `StateFiles` (atomic), one record per extension: `version`, whether it has `main`, the approved
  permissions, the provenance from `.dck-source.json` at approval time (source kind and what the user
  typed, the npm integrity or the git commit; a folder linked by hand has no provenance file and is
  approved by its location), and the date. Keeping it apart from `settings.json` means an edit of the
  settings file, or a settings sync, never grants code.
- **When an approval holds.** An extension with `main` runs only with a record whose permissions contain
  every declared one and whose provenance has the same source kind and the same thing typed (the same npm
  name, git URL or folder). A new permission, a new host, a `main` that was not there, or the same id from
  another source is not loaded until approved again; `dck ext list` shows it as `needs approval` and the
  Connections page leaves its connectors out. A version change with nothing new keeps its approval; the
  install summary says "Upgrade from 1.1.0" as D111 does. The bytes are not hashed at load: any process of
  the user can edit the folder anyway, so a hash would promise more than it holds. This is a deliberate
  difference from Orca, which binds consent to the package's content.
- **`dck ext approve <id>`** shows what is asked and what grew since the last approval, and asks
  `Allow acme.tracker to run code? [y/N]`; `--yes` answers it for scripts.
- **Install and `--yes`** (question Q8): on a terminal, a code extension asks one question that covers
  both writing and running, after the summary with its permissions. `--yes` alone installs it and leaves it
  in `needs approval` (exit 0, with a line naming `dck ext approve`); `--approve` implies `--yes` and also
  records the approval. Without a terminal and without either flag the command exits 64, as D111 does. A
  copied command with `--yes` then never grants code by itself, and a provisioning script says `--approve`
  out loud.
- **Removing** an extension (`dck ext remove`) also deletes its approval record and its connectors'
  keyring entries; disabling keeps both (D41).

### Dependencies

**Bundle, never install.** D77 and D111 refuse a package with `dependencies`, `optionalDependencies` or
`bundleDependencies`, and that stays: an author bundles into `main` with esbuild or similar, which VS Code
recommends for load time; Orca goes further and has no npm at all, vendoring files into the plugin.
`devDependencies` (the API types included) are ignored. No native addon in version 1, since the host runs
Electron's Node and an addon built for another ABI fails at load. The refusal's detail says to bundle.

### Versioning

- The manifest's `apiVersion` is the major of both the manifest and the API; the app supports exactly one
  (question Q5), and a different one is `DCK-EXT-003`, as today. The API package's semver major equals
  it.
- Additions are minors: a new method or field, never a changed one. An extension that needs a minor raises
  its `engines.dck` to the release that shipped it (the pattern of VS Code's `engines.vscode` and of
  Orca's per-field "since"), and can check `dck.api.minor` at run time.
- A breaking change is `apiVersion: 2`, and every extension stays refused until its author publishes for 2.

### Security notes

- An extension with `main` runs Node code with the user's rights: it can read files, start programs and
  use the network. Install only what you trust; the docs say it in these words.
- The declared permissions are checked where the host API is used. They are not a sandbox.
- Code comes only from extensions the user installed and approved, never from a repository or a global
  folder.
- A connection token is read from the keyring for each call and handed only to the extension whose
  connector it belongs to; it is never in the host's environment, arguments or logs.
- Node's permission model is not used in version 1. Node itself says it "does not protect against
  malicious code", and `--allow-net` is all or nothing; limiting file writes and child processes as a
  seat belt is a later spike (question Q6).
- Signing and a curated index belong to phase 5.

### Licensing note

An extension is a separate process that talks to the cockpit over a protocol, so it is generally not a
derivative work of the AGPL core and its author may choose any license. The API package, which authors
import for its types, is under MIT (question Q2) so that importing it raises no question. This
is not legal advice; `docs/extensions.md` states it and it is reviewed before anyone relies on it.

## Performance budgets

| Budget | Target | Check |
| --- | --- | --- |
| No enabled code extension | No host process; idle memory and cold start within the run's noise of `main` | `measure.cjs` idle phase counts host processes; `supervisor.test.ts` spawns nothing without a call |
| Daemon at rest | PSS within 2 MB of `main`; `daemon.cjs` grows at most 40 KB | `measure.cjs` idle and size phases |
| Host at rest, one connector active | At most 40 MB PSS, reported apart from the 350 MB idle budget (question Q3) | A `host` row in `measure.cjs`, found by its `--dck-extension-host` argument |
| Host start | Spawn to `host.initialize` answered under 150 ms | Timing in the supervisor's log line; `host-process.test.ts` bounds it loosely for CI |
| Activation | Under 100 ms for the example extension | Same log line |
| A 1000-item list across the process boundary | Under 10 ms p95 over the in-process path, validation included | A `host` phase in `measure.cjs`: 100 round trips of the example's 1000-item fixture, against the same list in process |
| Daemon while an extension busy-loops | `ping` answered under 50 ms | `host-process.test.ts` with the busy fixture |

## Error codes

New codes are named here by meaning and numbered when built, after the last code on `main`. Each gets
`error.<code>` in both catalogs.

| Meaning | Domain | Where it shows |
| --- | --- | --- |
| Extension could not start (activation failed or threw, or the host script is missing) | `EXT` | The connector's Connections section and its Work tabs |
| Extension host stopped after repeated failures | `EXT` | Same |
| Extension call timed out | `EXT` | Same |
| Invalid data from an extension | `EXT` | Same |
| Request outside the extension's declared permissions | `EXT` | Same, and the log |
| The service rejected the token; denied access; address not found; rate limit reached; not responding; unexpected response; invalid address | `CON`, one code each | An installed connector's section and tabs, mapped from its `Failure` kind |

An extension waiting for approval is a state, not a code: `dck ext list` and `dck ext install` show it
as a line, and no request can fail for it, since its connectors are never listed or configured (XH-T13).

The `CON` texts name no service ("The service rejected the token") because catalog error messages take no
parameter; they show under the connector's own name. Built-in connectors keep their `GLB`, `GHB` and `JRA`
codes (question Q4).

## Acceptance criteria

| Id | Criterion | Check |
| --- | --- | --- |
| H1 | With no enabled code extension no host process runs, and memory and cold start match `main` | `daemon/src/extension-host/supervisor.test.ts`; `measure.cjs` idle phase |
| H2 | The first call for an installed connector starts the host and activates only that connector's extension; a second call reuses it | `supervisor.test.ts`; `extension-host/src/host.test.ts`; `host-process.test.ts` |
| H3 | A crash restarts the host after 0.5, 2 and 5 s; the 4th within 5 minutes stops it, its views show the stopped code, and the daemon and the built-in connectors keep working | `core/src/extension-host/supervision.test.ts`; `supervisor.test.ts`; `host-process.test.ts` with a crashing fixture |
| H4 | A busy loop is killed after its call's deadline plus 5 s, the call fails with the timeout code, and `ping` to the daemon answers under 50 ms meanwhile | `host-process.test.ts` with a busy fixture and short deadlines |
| H5 | `main` and `permissions` load only from the `installed` source; from `.dck/` or the global folder they refuse the extension; `run` and `activationEvents` stay refused | `core/src/extensions/manifest.test.ts`, `load.test.ts` |
| H6 | An extension with `main` loads only with an approval that covers its permissions and its provenance; a new permission, host, `main` or source puts it in `needs approval`; `dck ext approve` shows the growth and records it | `core/src/extension-host/approval.test.ts`; `cli/src/ext/approve.test.ts`; `ext-commands.test.ts` |
| H7 | `dck.http.get` to a host outside `network` fails with the permission code and is logged with the extension id; `"connection"` allows only the normalized account host | `core/src/extension-host/permissions.test.ts`; `extension-host/src/api.test.ts` |
| H8 | Registering an undeclared connector id is refused and logged; a declared one never registered is logged and left out | `extension-host/src/host.test.ts`; `daemon/src/extension-host/discovery.test.ts` |
| H9 | Items that fail `viewItemSchema`, are of another kind or exceed 1000 fail the call with the invalid data code and never reach the window; a throw in an implementation does the same | `daemon/src/extension-host/host-connectors.test.ts`; `host.test.ts` |
| H10 | A token reaches the host only inside a call's params: never in its environment, arguments or any log line of the daemon or the host | `supervisor.test.ts` (spawn options); `host-connectors.test.ts` (log capture); `host-process.test.ts` (environment allowlist) |
| H11 | The built-in connectors run through `ConnectorSource` in the daemon with their codes, cache files and keyring keys unchanged | Existing `daemon` and `shell` tests; `daemon/src/connector-sources.test.ts` |
| H12 | GitLab's client, registered by a test extension through `dck.http` in the real host, gives the same items as in process against the same local fake server | `extension-host/src/parity.test.ts` |
| H13 | The budgets above hold | `measure.cjs` rows and its `host` phase, recorded in `plans/performance.md` |
| H14 | After 10 minutes with no call the host shuts down, giving each `deactivate()` 2 s; the next call starts it again | `supervisor.test.ts` with a fake clock |
| H15 | A different `apiVersion` is `DCK-EXT-003`; `dck.api.minor` reports the build's minor | `load.test.ts`; `api.test.ts` |
| H16 | A package with dependencies is refused with a detail saying to bundle | The install branch's `npm.test.ts` and `package.test.ts`, detail asserted |
| H17 | `docs/extensions.md` documents code extensions, the API, permissions, approval, the security notes and the licensing note | Review |
| H18 | The example extension installs from its folder with `--yes --approve`, connects to a local fake service, and its tab shows rows in the Work screen | e2e under Xvfb in the real app, screenshots in both themes |
| H19 | Account checks run in the daemon (`connectors.verify`, `connectors.status`) with today's results; the shell imports no connector client | `daemon/src/daemon.test.ts`; `shell/src/connections/*.test.ts`; a `conventions.test.ts` rule |
| H20 | `%key%` texts resolve from the extension's `l10n` files with English as fallback; a missing key or file refuses the extension | `core/src/extension-host/texts.test.ts`; `connector.test.ts` |
| H21 | An installed connector may not reuse a built-in connector id; its keyring key carries its extension id; `dck ext remove` deletes its approval and its tokens | `connector.test.ts`; `core/src/connections/keys.test.ts`; `cli/src/ext/remove.test.ts` |
| H22 | When the daemon exits or is replaced the host exits too | `host-process.test.ts` closing the parent channel |
| H23 | Install with `--yes` alone leaves a code extension in `needs approval` with exit 0; with `--approve` it runs; without a terminal and without `--yes` it exits 64 as D111 does | `cli/src/ext/install.test.ts` |
| H24 | Every new text is in both catalogs and formal; every new code is registered with its message; the boundary tests pass with no new exception | Translator and error code tests; `conventions.test.ts` |

## Rollout

Each step is one PR, useful on its own, gated and measured where it touches a budget.

### Step 1: this design

- [x] XH-T1. `plans/extension-host.md`, D112, the phase 3 row and sketch of
  `plans/extensions.md` point here.

### Step 2: account checks move to the daemon

Useful alone: connector code has one home and the window's bundle sheds three adapters.

- [x] XH-T2. Daemon methods `connectors.verify` and `connectors.status` with zod params, built from the
  registry entries (address and e-mail rules, `clients` without kept limits for `verify`, the stored token
  for `status`); `DAEMON_PROTOCOL` 7. (H19)
- [x] XH-T3. Shell connections call the daemon through a gateway beside `views-gateway.ts`; the window
  keeps writing and deleting the token and the address; a missing daemon shows `DCK-DMN-002`. (H19)
- [x] XH-T4. `@dck/connectors/declarations` subpath; the shell and the CLI's `dck ext` commands import
  only it; a conventions rule keeps it so. `main.cjs` size recorded. (H19, H24)

Done on 2026-12-19. The daemon's `account-checks.ts` holds the two kinds' rules that lived in the shell's
`code-review-connection.ts` and `issue-tracker-connection.ts`; the shell keeps one `account-connection.ts`
for both, which stores the token and the account the daemon gave. `main.cjs` went from 1,285,596 to
1,264,273 bytes and `daemon.cjs` from 948,330 to 953,725. The GitLab and Jira adapters left the window;
the GitHub one stays, for the updater's release feed, but not its client.

### Step 3: one connector source and the API package

Useful alone: the daemon handles every connector through one port, and the API exists for review.

- [x] XH-T5. `ConnectorSource` port in `core/src/ports/`; `daemon/src/connector-sources.ts` adapts the
  registry's two kinds to it; the views service and the account checks use it. (H11)
- [x] XH-T6. `packages/extension-api`: the types above, MIT, a README; type tests that
  `ConnectorImplementation` and `ConnectorSource` differ only in the failure type and that the API's
  `ViewItem` equals the core's. (H11, H15)

Done on 2026-12-20, with three refinements:

- **The port takes no signal.** A deadline belongs to the source that can miss it: the host proxy of step
  4 bounds its own calls and sends `$/cancelRequest`, and the host turns that into the signal the
  extension receives. The type test strips the signal and maps the failure, and nothing else differs.
- **The user's `username` is optional in the port and the API,** as an issue tracker has none; the account
  check shows the display name in its place, as it did.
- **The package is versioned by its API, `1.0.0`,** outside release-please and the root version (a
  conventions exception says why), and stays private until the host ships. Its sources import nothing, a
  conventions rule keeps it so, and a core type test keeps `viewItemSchema` equal to `ViewItem`.

`daemon/src/connector-sources.ts` replaces `code-review-views.ts` and `issue-tracker-views.ts`: one views
service and one account check for every connector, with the context (`keepLimits`) chosen where the daemon
starts.

### Step 4: the extension host process

Useful alone: the API is proven across a real process boundary with a real connector, and its cost is
measured, while nothing a user does starts it yet.

- [x] XH-T7. `core/src/extension-host/`: `protocol.ts` (method schemas), `supervision.ts` (crash window,
  backoff), `permissions.ts` (network rule); `parseMessage` split from `LineDecoder`. (H3, H7)
- [x] XH-T8. `@dck/adapter-node-net`: spawn a child with an IPC channel as a `Transport`, the parent
  channel as a `Transport`, the environment allowlist. (H10, H22)
- [x] XH-T9. `packages/extension-host`: `main.ts` (entry), `host.ts` (activation, registrations, dispatch,
  cancellation), `api.ts` (the `Dck` object over `@dck/adapter-node-fetch`); fixture extensions in
  `src/testing/` (well behaved, crashing, busy, undeclared). (H2, H7, H8, H9)
- [x] XH-T10. `daemon/src/extension-host/supervisor.ts` (lazy start, deadlines, ping, restarts, idle
  exit, shutdown) and `host-connectors.ts` (the proxy `ConnectorSource`, validation, failure mapping). (H1
  to H4, H9, H10, H14)
- [x] XH-T11. Build `extension-host.cjs` beside `daemon.cjs` and the CLI bundle; `parity.test.ts`; a
  `host` row and a `host` phase in `measure.cjs`. (H12, H13)

Done on 2026-12-21, with these refinements:

- **The environment allowlist is in the core** (`extension-host/environment.ts`), a pure function of the
  environment, and the adapter only spawns with what it is given. `DCK_PROFILE` is on the list.
- **The protocol carries a little more.** `extension.activate` takes the extension's `version` and its
  declared `connectors`, so the host refuses an undeclared registration itself. A connector call answers
  the API's own `Result` (`{ ok, value }` or `{ ok, error }` with a failure kind); a throw, a malformed
  answer, a request outside the permissions and an unregistered connector are JSON-RPC errors with their
  `EXT` codes. `dck.log` fields are nested under `fields`, so an extension cannot overwrite the host's.
- **Cancellation is the core's, for every client.** The client sends `$/cancelRequest` when the caller's
  signal aborts, and the hub aborts the handler's signal on it or when the peer disconnects. A request
  sent after the transport closed now fails at once, where it used to wait forever.
- **The supervisor's backoff is lazy:** a crashed host starts again on the next call after its delay, not
  on a timer. The channel closing ends the host as its exit does, since it can close first. The spawn
  (script, arguments, environment) is the caller's, so H10's environment check is in
  `host-process.test.ts`, against the real process.
- **The `EXT` and `CON` codes of XH-T16 arrived here**, as the supervisor and the proxy need them;
  `DCK-CON-008` is the invalid e-mail of a connector that asks one.
- **The parity test lives in the daemon** (`daemon/src/extension-host/parity.test.ts`), which already has
  the registry and the proxy: the GitLab entry's client runs as `extension-host/src/testing/gitlab.ts` and
  both paths go through a `DaemonConnector`, validation included.
- **One bundled host per package.** `extension-host.cjs` is built beside `daemon.cjs`; the packaged CLI's
  daemon can use that copy in `resources/app` rather than carry a second one.
- **Measured** in `plans/performance.md` ("Watch next"): start 73 ms, boundary 2.5 ms p95, both within
  budget; the host's own memory after 100 lists is 36.5 MB, so the in-app row may pass 40 MB, to measure
  in step 5.

### Step 5: code extensions end to end

The user-visible feature. One PR, since half of it would show a connector that cannot run; one commit
per task.

- [x] XH-T12. Manifest: `main` and `permissions` for the `installed` source; `connectors` for installed
  extensions with `main`; built-in connector ids reserved; `%key%` texts and `l10n` files; the install's
  dependency refusal says to bundle. (H5, H16, H20, H21)
  Refined while building: a text with a control character refuses the extension rather than being
  filtered, so what is installed is what is shown; a built-in connector keeps its id even while its
  extension is disabled; `permissions` without `main` and a `main` the package does not hold are
  DCK-EXT-001 at install; the `main` path is a `.js`, `.mjs` or `.cjs` file inside the folder (no `..`,
  absolute path, drive or backslash); an installed connector may still use a key of the app's catalogs.
- [x] XH-T13. Approvals: `approval.ts` (when a record holds, what grew), the store in
  `extension-approvals.json`, `dck ext approve`, `needs approval` in `dck ext list`, the install summary
  lines, `--approve`, `remove` deleting the record and the tokens. (H6, H21, H23)
  Refined while building: the finder carries `.dck-source.json` as the candidate's record and the loader
  turns it into the extension's provenance, so every reader (CLI, daemon, window) decides alike with
  `applyApprovals`; an unreadable or invalid approvals file approves nothing and is logged; an upgrade
  whose approval still covers it asks the plain install question; the install and approve tests live in
  `cli/src/ext/approve.test.ts`. The "needs approval" state is a line of `dck ext list` and of the install,
  not an error code: no request fails for it, since an unapproved connector is never configured.
- [x] XH-T14. Daemon discovery of approved code extensions (the extensions folder through the finder,
  the approvals file), `extensions.reload` sent by `dck ext install|remove|approve` (a disabled one is
  simply no longer configured by the window, as today), `DAEMON_PROTOCOL` 8; host-backed connectors in the
  views and the account checks. (H2, H8)
  Refined while building: `createExtensionConnectors` keeps a connector's service, and so its account,
  across a reload when its extension and declaration did not change, and builds it again otherwise; every
  reload resets the supervisor, which clears "stopped" and lets changed code load. The daemon reads the
  extensions once at start (a folder listing; the host still starts only on a call). The window's watch
  will also send `extensions.reload` before it configures, so it never races the CLI's. Bundled, the host
  script is `extension-host.cjs` beside `daemon.cjs`, and `../app/extension-host.cjs` from the packaged
  CLI's `cli/daemon-process.mjs`.
- [x] XH-T15. The window lists installed connectors in Connections and Work (a non-recursive watch of
  `extensions/` and of the approvals file, shared with the themes watch if it has landed). (H18)
  Refined while building: `connectorCatalog` takes the installed candidates and the approvals and also
  names, for each approved installed connector (enabled or disabled), the extension whose id goes in its
  keyring key. A disabled extension that is not approved is not offered to enable, since enabling it would
  bring nothing. The window reads the extensions, waits for the daemon's `extensions.reload`, then reads
  the catalog and configures the views, and tells the interface through `connections:changed` only when
  the list changed. The approvals file is watched in the data folder by its name.
- [x] XH-T16. The `EXT` and `CON` codes above, both catalogs; those of the host and the proxy arrived in
  step 4. (H24)
  Refined while building: every code of the table arrived in step 4 (`DCK-EXT-009` to `013`, `DCK-CON-001`
  to `008`), each in both catalogs as the conventions test requires; "needs approval" became a state of
  `dck ext list`, so this task adds no code.
- [x] XH-T17. `examples/extensions/acme-tracker` (one bundled file, an `issue` view against a fake
  service); e2e under Xvfb with screenshots; budgets rerun. (H13, H18)
  Refined while building: the example has its texts in `l10n/` and a fake service beside it
  (`examples/extensions/fake-tracker-service.mjs`, on 127.0.0.1 only); `daemon/src/extension-host/
  example.test.ts` runs the example through the real host against that service. The e2e under Xvfb (both
  themes, both languages) installed it with `--approve` while the window was open, connected it, read its
  three issues in Work and removed it, token and section gone, with no restart. The budgets rerun is in
  `plans/performance.md`: everything within budget except the host's own PSS in the app, 42 MB against 40,
  whose lever is recorded there.
  A review of the whole step found two id conflicts the window and the daemon resolved differently (the
  daemon reads no disabled list) and fixed them in `loadExtensions`: a built-in or code extension keeps its
  ids while disabled, and a code extension waiting for approval takes none. The views cache of an installed
  connector is named by its extension too. Left for later: the address and e-mail kept in settings under
  `connections.<connector id>` outlive `dck ext remove`, so a later extension reusing that id finds them
  filled in (no token crosses over: the token key names the extension).

### Step 6: authors

- [ ] XH-T18. `docs/extensions.md`: writing a code extension, the API reference, permissions and approval,
  security and licensing notes; the example as a template; `docs/roadmap.md` and `docs/architecture.md`.
  (H17)

### Later, each on a real need

- The API minors (`secrets`, `settings`, `storage`, `http.post`).
- The Node permission model spike (question Q6).
- Several hosts, if a shared host's crashes cannot be told apart in practice.
- `dck ext dev` and `dck ext update` come with the install work (D111), which reads `.dck-source.json`;
  an update re-checks the approval as above.

## Out of scope

- The MCP server.
- Interface contributions (phase 4) and a shared index or signing (phase 5).
- Writing to an external system from an extension (D7).
- Extensions in another language over stdio; the protocol allows it later.
- Connectors with an account shape other than an address, an optional e-mail and a token (OAuth).

## Decided questions

Decided by the maintainer on 2026-12-19: each recommendation below holds.

| Id | Question | Decision | Consequence |
| --- | --- | --- | --- |
| Q1 | Does API version 1 keep only what the three connectors use (`http.get`, `log`, `connectors`, the token per call), with secrets, settings, storage and POST as later minors? | Yes (D5, simple) | An extension needing one of those waits for its minor |
| Q2 | The API package's published name and license? | `@devcockpit/extension-api` on npm (the scope D77 owns), `@dck/extension-api` in the workspace; MIT | Authors import its types without an AGPL question |
| Q3 | Does the 350 MB idle budget hold for the cockpit without code extensions, with the host measured against 40 MB of its own (as D88 did for open files)? | Yes | With a code extension connected the cockpit may pass 350 MB by up to the host's 40; the alternative forbids a running host until about 20 MB is freed elsewhere |
| Q4 | Do installed connectors show generic error texts without the service's name, while the built-ins keep theirs? | Yes | A parameter in catalog error messages, the alternative, is a translator change for one line of text |
| Q5 | Does the app support only the current API major? | Yes | A breaking change disables every extension until its author publishes for the new major |
| Q6 | Run the host under Node's permission model (file writes only in its folders, no child processes) after a spike shows it works under Electron as Node? | Spike after step 5; adopt only if free | Limits accidents, not malice; network cannot be limited per host there |
| Q7 | Should Jira leave the app to become an installable `@devcockpit/jira`, as the strongest proof of the API? | No | The proof rests on the parity test and the example extension; Jira users install nothing |
| Q8 | Does `--yes` approve running code, or does that need `--approve`? | `--yes` installs and leaves the extension in `needs approval`; `--approve` grants it | Provisioning scripts add `--approve`; a pasted `--yes` never grants code |

## References

- [VS Code: activation events](https://code.visualstudio.com/api/references/activation-events): inferred
  from contributions since 1.74; `*` discouraged.
- [VS Code: extension host](https://code.visualstudio.com/api/advanced-topics/extension-host): local, web and
  remote hosts; lazy loading by activation events.
- [VS Code crash limit](https://github.com/microsoft/vscode-remote-release/issues/10902): "terminated
  unexpectedly 3 times within the last 5 minutes".
- [Node.js permission model](https://nodejs.org/api/permissions.html): stable since 22.13 and 23.5; "does not
  protect against malicious code"; `--allow-net` all or nothing.
- [Electron 45](https://www.electronjs.org/blog/electron-45-0): ships Node 24.
- Orca (MIT, Lovecast Inc.), read at commit `293e2b2`:
  `src/main/plugins/workers/worker-supervision/plugin-supervisor.ts` (3 restarts, backoff 0.5, 2 and 5 s, the 5-minute window "same as VS Code's ExtensionHostCrashTracker");
  `src/shared/plugins/workers/plugin-host-protocol.ts` (10 s ready, 30 s call, 2 s shutdown, 5 minutes
  idle, 5 workers); `src/shared/plugins/approval/plugin-update-access-growth.ts` (consent again when an
  update reaches further); its manifest reference (an execution profile, capabilities granted by consent,
  no npm, libraries vendored).
