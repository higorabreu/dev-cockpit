# One connector registry

## Status

Done (D109).

## Goal

GitHub, GitLab and Jira are wired twice and special-cased once: the daemon builds a views service per
connector id (`daemon/src/connector-views.ts`, with `CODE_REVIEW_LISTS`, the cache file names and GitHub's
rate gates), the window builds a connection service per connector id
(`shell/src/connections/connector-connections.ts`, with the address parser, the invalid-address code and the
client), the core lists the built-in extensions (`core/src/extensions/built-in.ts`), and the window links the
Git section's branch to a Jira issue by naming Jira (`ui/src/app.ts`). Adding a connector means editing all
of them. This plan makes one registry that says, per connector, everything the app needs, and makes the
daemon, the window, the CLI and the catalog derive their maps from it, with no visible change and nothing
stored renamed.

## Decisions

- **Where the registry lives: a new workspace package `@dck/connectors` (`packages/connectors`).** It
  imports `@dck/core` and the three connector adapters (`github`, `gitlab`, `jira`) and nothing else; the
  daemon, the shell and the CLI import it. The alternatives break a tested boundary: the core may not import
  an adapter (conventions test, AGENTS.md); an adapter may not import another adapter; the shell may import
  the daemon only through `@dck/daemon/secret-store` (D46, conventions test), so the registry cannot live in
  the daemon; and the daemon is a separate process bundled from `daemon/src/main.ts`, so it cannot live in
  the shell. A composition package is not an adapter (it translates no port to a technology) and does no
  I/O itself: it receives the HTTP client and the clock. No conventions test gets a new exception.
- **What an entry says.** A discriminated union by `kind`, the two shapes that exist today:
  - common: `extension` (the built-in extension's id, name and description), `connector` (the declaration),
    `cacheFile` (the daemon's views cache in the state directory), `parseAddress` and `invalidAddress` (the
    error code of an address it refuses), and `clients(context)` that returns the function creating the
    service's client for an account and a token.
  - `codeReview` (GitLab, GitHub): `lists`, which list of the code review port each declared view shows
    (today's `CODE_REVIEW_LISTS`); the client is a `CodeReviewSource`.
  - `issueTracker` (Jira): `parseEmail` and `invalidEmail`, since the account is an address, an e-mail and
    a token; the client is an `IssueTrackerSource`.
  A connector with another account shape is a new kind, added when one exists.
- **The declaration data stays in the core.** `core/src/connectors/<id>.ts` keeps each connector's
  declaration, extension manifest and pure address rules (`parseGitHubUrl`, `parseJiraSiteUrl`, ...),
  tested without I/O and used as fixtures by the core and UI tests. The core no longer lists them: the
  registry is the one list. `builtInExtensions(appVersion, connectors)` and `connectorCatalog({ ...,
  connectors })` take the registry's entries (structurally `{ extension, connector }`), and the CLI's
  `dck ext` gets them from its composition (`ext-deps.ts`, which builds its other dependencies too).
  Adding a connector is then: its adapter, its declaration file in the core, and one entry in the registry;
  no edit in the daemon, the shell, the UI, the CLI or a core list.
- **Rate limits (D57).** `clients(context)` takes `{ http, clock, keepLimits }`. With `keepLimits` (the
  daemon) GitHub's client shares one rate gate per address for the life of that `clients` call, as today;
  without it (the window) each client starts with its own gate, as today, so a new token checked in
  Settings never inherits the limit an earlier token reached. GitLab and Jira ignore the flag.
- **Generic connection and views code.** `shell/src/connections/jira-connection.ts` becomes
  `issue-tracker-connection.ts` and `daemon/src/jira-views.ts` becomes `issue-tracker-views.ts`, taking the
  connector, its address and e-mail rules and its codes from the entry instead of naming Jira. Log messages
  keep their exact text (`jira connection failed`, `could not read the jira token`, ...), now built from the
  connector id as the code review ones already are. The daemon creates one HTTP client for all connectors
  instead of two.
- **The issue link is a capability in the declaration.** `connectorSchema` gains an optional
  `issueLink: { path, tip }`: the web page of an issue, a path from the root of the account address's host
  with `{key}` where the issue key goes, and the catalog key of the text that offers to open it. Jira
  declares `{ path: '/browse/{key}', tip: 'connections.jira.ticketTip' }`; the text is the former
  `git.ticketTip`, renamed under the connector's keys and unchanged in both languages ("Open {key} in Jira",
  "Abrir {key} no Jira"), since a generic "in {service}" would not read right in Portuguese ("no Jira").
  The path must start with one `/` (never `//`), contain `{key}` once and no space, and fit in 100
  characters, and only a connector with an `issue` view may declare it. `jiraTicketLink` becomes the
  generic `ticketLink(connectors, branch, { site, projects })` in `core/src/connectors/issue-link.ts`: the
  first listed connector that declares `issueLink`, has an address and gave the user an issue of the
  branch's project gives the link, built exactly as before (root of the host, then the path). The UI passes
  the enabled connectors the Work screen already loaded (`viewsView.connectors()`, a new accessor) and reads
  the site with `storedAccount(settings, id)`, so it names no connector. The declaration reaches the UI
  through `connections:list`, as every other field does.
- **Stored names do not change.** Cache files `github-views-cache.json`, `views-cache.json` (GitLab's name
  from before connectors) and `jira-views-cache.json`; keyring keys `<id>.token` with the profile prefix;
  settings `connections.<id>`; error codes `DCK-GHB-007`, `DCK-GLB-007`, `DCK-JRA-007`, `DCK-JRA-008`. No
  migration, no new error code.
- **The catalog loses `implemented` and `missing`.** They guarded a declaration without code; the registry
  now pairs each declaration with its code, the shell passed the registry's own ids as `implemented`, and
  the only reader of `missing` was a warning in `shell/src/main.ts`, so neither could differ any more.
  Removed in a commit of its own (maintainer's ruling).

## Acceptance criteria

| Id | Criterion | Verification |
| --- | --- | --- |
| R1 | The registry lists GitHub, GitLab and Jira once each, with declaration, extension, address rules and codes, client factory, view lists and cache file | `connectors/src/built-in.test.ts` |
| R2 | Every view a code review entry declares has a list, in the declared order; every view of an issue tracker entry is of kind `issue` | `built-in.test.ts` |
| R3 | The stored names are unchanged: the three cache files, `<id>.token` with the profile, `connections.<id>`, and the four address and e-mail codes | `built-in.test.ts` pins them; existing daemon and shell tests |
| R4 | The daemon builds its views services only from the registry: `github`, `gitlab` and `jira`, each reading its own token key | `daemon/src/connector-views.test.ts` |
| R5 | The window builds its connection services only from the registry, with each connector's address rules, codes and logs as before | `shell/src/connections/*.test.ts` (existing tests, same intent) and a new `connector-connections.test.ts` |
| R6 | A fake connector registered only in a registry list appears in the daemon's views, the window's connections and the catalog's ready connectors (one section in Settings, Connections) | Tests in `daemon`, `shell` and `core` with one declaration from `@dck/core/testing`, wrapped as an entry by `@dck/connectors/testing` |
| R7 | With `keepLimits` a GitHub limit reached on an address holds for the next client of that address with no request; without it the next client asks the server | `built-in.test.ts` with a fake HTTP client |
| R8 | The Git section's ticket link is the same (`https://acme.atlassian.net/browse/ABC-12`, "Abrir ABC-12 no Jira") under the same conditions (an address, a project of the user's tasks, the connector enabled), and comes from the declared `issueLink` | `core/src/connectors/issue-link.test.ts`, `git-section.test.ts`, `connector.test.ts` for the schema |
| R9 | No source in `daemon`, `shell`, `ui` or `cli` names a built-in connector (its constants, its client factory or its id as a string) | New test in `core/src/conventions.test.ts` |
| R10 | The boundary tests pass with no new exception | `conventions.test.ts` diff adds only R9 |
| R11 | `dck ext list` lists the same extensions | Existing `ext-commands` tests |
| R12 | Settings, Connections in pt-BR shows the same three sections in the same order before and after | Screenshots before and after in the real app |
| R13 | The built daemon answers `views.snapshot` for the five views (`github-review`, `github-mine`, `review`, `mine`, `tasks`) and refuses an unknown one | Real-process smoke against `dist/daemon.cjs` |
| R14 | `docs/extensions.md`, `docs/architecture.md` and the AGENTS.md layout describe the registry; D109 records it | Review |

## Tasks

- [x] CR-T1. Core and UI: `issueLink` in `connectorSchema` and in Jira's declaration, with its tooltip key;
  `ticketLink` in `issue-link.ts` replacing `jiraTicketLink`; `viewsView.connectors()`; `app.ts` asks
  `ticketLink` with no connector id. (R8)
- [x] CR-T2. Package `@dck/connectors`: the entry types, the three entries and `BUILT_IN_CONNECTORS`, a
  `testing` export with the fake connector; `package.json`, `tsconfig.json`, the release config and the
  lockfile importer added by hand. (R1, R2, R3, R7)
- [x] CR-T3. Core: `builtInExtensions` and `connectorCatalog` take the connector list; the core tests get the
  three declarations from a list in `core/src/testing`. (R11)
- [x] CR-T4. Daemon: `createConnectorViews` takes `connectors` and builds each service from its entry;
  `issue-tracker-views.ts` replaces `jira-views.ts`; `daemon/src/main.ts` and `cli/src/daemon-process.ts`
  pass the registry. (R4, R6)
- [x] CR-T5. Shell: `createConnectorConnections` takes `connectors`; `issue-tracker-connection.ts` replaces
  `jira-connection.ts`; `main.ts` passes the registry to the connections and the catalog. (R5, R6)
- [x] CR-T6. CLI: `dck ext` gets the registry's connectors from `ext-deps.ts`. (R11)
- [x] CR-T7. Conventions test for R9. (R9, R10)
- [x] CR-T8. Drop the catalog's `missing` and `implemented` once nothing can make them differ, in a
  commit of its own.
- [x] CR-T9. `docs/extensions.md`, `docs/architecture.md`, AGENTS.md layout and D109. (R14)
- [x] CR-T10. Gate at each commit; Settings, Connections screenshots in pt-BR before (on the base commit)
  and after; daemon smoke; the bundles carry the registry. (R12, R13)

## Out of scope

- The MCP server, which will read the same registry when it exists.
- Connectors from installed extensions and the extension host (D35, phase 3).
- A third account shape (a token only, OAuth); it becomes a new `kind` when a connector needs it.

## Results

- Settings, Connections in pt-BR at 07e22a6 and on this branch, same size: pixel-identical apart from
  run-to-run antialiasing at the overlay's corner (a second run on the branch matched the base exactly).
- The Git section's ticket chip from a stored Jira task, base and branch: pixel-identical, "Abrir ACME-12 no
  Jira", opening `https://acme.atlassian.net/browse/ACME-12`.
- The built daemon answers `views.snapshot` for the five views (`unconfigured`) and refuses an unknown view
  and connector with `DCK-IPC-003`, as at the base.
- `main.cjs`, `daemon.cjs` and the packaged `dck.mjs` carry the registry and require no `@dck/*` package;
  `pnpm package` builds the `.deb`, and its `dck ext list` lists the same four extensions.
