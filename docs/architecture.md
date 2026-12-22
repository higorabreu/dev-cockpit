# Architecture

Dev Cockpit (package `devcockpit`, command `dck`) is a local cockpit for developers. It started as a
personal tool for day-to-day work and is now open for others to use and extend.

## The problem

A developer's work is a live graph (task, branch, commit, MR, pipeline, deploy), but the tools show
separate lists. Three pains add up: bureaucracy (worklogs, moving cards, PR descriptions, dailies),
resuming context after interruptions, and the inconsistency of how AI writes, comments and reviews
code.

## What the product does

1. **An embedded Guake-style terminal.** A global key opens and closes it, F11 toggles full height, and a
   collapsible side panel shows the context of the current task and the work queue.
2. **Work views** from GitHub, GitLab and Jira Cloud as saved queries, never a mirror of the board: my merge
   requests with pending work, reviews waiting for me, the open tasks assigned to me (read only).
3. **Projects and submodules mapped**, with quick switching.
4. **An MCP server** (planned) for the Claude CLI to query the app: next task, briefing, project scope.

Out of scope for now: team use, accounts and permissions; being an IDE (the code reader is read-only
and prioritizes the diff of what the agent changed); code specific to one agent (an agent is wired by
configuration through the neutral `dck agent signal`, D37, or reports its state to the terminal, as Codex
does, D59); a security model against prompt injection (postponed; the minimal rule is that
external writes need approval); environment ops actions.

## Premises

Light, fast, good UX/UI, portable, simple. The detail and the performance budgets are in
[AGENTS.md](../AGENTS.md).

## Packages

```
packages/
  core/       pure domain, no I/O: ports, ipc, settings, tabs, views, i18n, ...
  design/     tokens.json and the CSS, terminal theme and contrast checks generated from it
  ui/         the app: DOM, xterm, styles
  daemon/     local process: IPC server, views, cache
  cli/        the dck command (toggle, ping, daemon, agent signal, ext)
  connectors/ the connector registry: one entry per connector, used by the daemon, the shell and the CLI
  shell/      Electron: window, global shortcut, PTY host, updates
  install/    the npm installer, `npx @devcockpit/install` (D76)
  extension-api/ types only, MIT: the API an extension's code receives (D112, not published yet)
  extension-host/ the process that runs installed extensions' code, started by the daemon (D112)
  adapters/   node-pty, node-git, node-fs, node-walk, node-net, node-fetch, github, gitlab, jira, docker-cli,
              jsonc, extension-files, gnome-shortcuts, secret-tool, linux-proc, macos-keychain, macos-proc
```

## How the pieces fit

- **`core` is pure.** It imports no package but zod, which validates at the edges, and no Node module.
  Everything that touches the system (PTY, global
  shortcut, notifications, secret store, window, git, files, clock, HTTP) is a *port* in
  `core/src/ports`, and each implementation is an *adapter* in `packages/adapters/<name>`. Logic lives
  in the core and is tested with fakes; an adapter only translates the port to a technology's API.
  Adapters never import each other.
- **A connector is wired once.** `packages/connectors` holds one entry per connector (GitHub, GitLab,
  Jira): its declaration and extension from the core, its address and e-mail rules with their error codes,
  the client from its adapter, which list each view shows and its cache file. The daemon wraps each entry
  as one port, `ConnectorSource` (`currentUser` and `items` for an account and its token,
  `daemon/src/connector-sources.ts`), and its views services and account checks see only that port, so
  connector code runs only there and an installed connector can come in the same way. The shell and
  `dck ext` import only its `declarations` subpath (extension and declaration, no client): the shell for
  its connections and the catalog of enabled connectors, `dck ext` for its built-in extensions. The
  interface reads what it needs from the declarations it receives, such as the page an issue key links
  to. The registry composes the core and the connector adapters and does no I/O itself; it is not an
  adapter, and it is not in the daemon because the shell may import only the daemon's secret store (D46,
  D109, D112).
- **The daemon is separate from the interface.** The window, the CLI and (later) the MCP server are
  clients of the daemon over JSON-RPC 2.0 (a Unix socket, a named pipe on Windows), so the app can be
  closed while the daemon keeps working. It holds what must outlive the window: the connector views and
  their cache, the agents' signals and subagent reports relayed to the window, and the toggle. It also
  checks a connector account when the user connects one or opens Connections (`connectors.verify`,
  `connectors.status`); the window keeps storing the token in the keyring and the address in the
  settings. The rest
  (PTY, git, files, Docker, projects, themes) runs in the shell (D2).
- **Extension code runs in a host of its own.** The daemon starts `extension-host` (Electron as Node on
  `extension-host.cjs`, over a private IPC channel, with an allowlisted environment) only when a connector
  of an installed extension with code is called, and supervises it (`daemon/src/extension-host/`): a
  deadline on every request, a ping after a missed one, a restart after a crash with a growing delay, a
  stop at the fourth crash in 5 minutes, an exit after 10 minutes with no call. Each of its connectors
  reaches the views as a `ConnectorSource` that checks everything the host answers (D112). Not wired into
  the daemon yet: nothing a user does starts it. The daemon is versioned and the
  shell replaces an outdated one.
- **The shell hosts the window.** `shell` is the Electron main process: the anchored window, the global
  shortcut, the PTY host, settings storage, the opt-in updater (D71) and the bridge to the UI. It composes adapters at startup
  (`shell/src/main.ts`) and passes them to the code that needs them.
- **The UI is plain TypeScript on the DOM.** It talks only to the shell, through a typed host API exposed
  by the preload script; the shell talks to the daemon and validates what comes back.
- **Agents are wired by configuration.** An agent's own hooks call `dck agent signal <state>`; the daemon
  relays it to the window, which marks the tab that needs the user. A program can also report its state
  to its own terminal (OSC 7501), which each terminal reads (D59). Nothing in the code knows which agent
  sent it (D37).
- **Design tokens** in `packages/design/tokens.json` generate the CSS variables and the terminal theme,
  so the terminal and the panel share one palette. A color theme (built-in in `packages/design/themes`,
  or the user's in the `themes` folder the host reads) recolors those tokens; the window applies the result
  to the root's variables and to each terminal (D93).
- **Portability.** No Unix assumption: paths through a library, no fixed `~/.config`, IPC behind an
  interface. The global shortcuts have a plan B: `dck toggle` and `dck preview`, which the user can bind to any system
  shortcut. macOS runs through its own adapters (Keychain, process inspection, launchd, the panel window)
  and is still being tested ([plans/macos.md](../plans/macos.md)); Windows arrives the same way.
- **Extensions.** A manifest, contribution points and four sources with precedence exist, and `dck ext`
  lists, enables and disables them ([extensions.md](extensions.md)). Today only the built-in extensions
  contribute, with the connectors; installing and running third-party code is the next phase
  ([plans/extensions.md](../plans/extensions.md)).
- **The boundaries are tested.** `core/src/conventions.test.ts` checks that the core imports no package
  but zod, that adapters do not import each other, that the UI imports only the core and the design
  system from the workspace, that the daemon, the shell, the UI and the CLI name no built-in connector,
  that the shell and `dck ext` import the registry only through its declarations,
  and that only adapters, platform folders and entry points touch the file system, processes or the
  operating system's name, with no exception list. The app's own files
  (settings, open tabs, themes, caches) go through the `StateFiles` port, and the project list through
  `ProjectScanner` ([plans/state-files.md](../plans/state-files.md)).

## Source layout

Source folders in `ui` and `shell` are grouped by feature or area, with tests beside the code:

```
ui/src/        main.ts, app.ts, then terminal/ tabs/ panes/ review/ hold-menu/ panel/ projects/
               views/ settings/ updates/ quit/ window/ kit/ platform/ styles/ types/ themes/
               mascot/ subagents/ file-search/ files/ (a file over its tab) viewers/ (Markdown,
               images) editor/ (CodeMirror, loaded on the first file)
shell/src/     main.ts, preload.ts, then electron/ daemon/ tabs/ projects/ settings/ inspectors/
               connections/ updates/ quit/ themes/ agents/ agent-history/ files/ file-search/
               platform/linux/ platform/darwin/
```

A folder holds at most 12 source files and file names are lowercase kebab case; a test enforces both.

## Where to read more

- [docs/decisions.md](decisions.md): the decisions that shaped the project, with the reasons.
- [docs/roadmap.md](roadmap.md): milestones and what is next.
- [docs/extensions.md](extensions.md): the extension manifest, contribution points, sources and `dck ext list`.
- [docs/agents.md](agents.md): the agent attention marks, the Claude Code plugin, Codex and wiring another
  agent.
- [AGENTS.md](../AGENTS.md): coding standards, tests, design system and process.
- [CONTRIBUTING.md](../CONTRIBUTING.md): how to set up, test and send a change.
