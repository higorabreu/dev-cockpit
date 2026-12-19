# Agents connect on their own (done, D99)

Chosen by the maintainer on 2026-12-18 ("gostei do dck conectar sozinho, vamos por esse caminho"), after
reading how Orca does it. It replaces D39's invitation ("Connect" / "Not now") with a connection the cockpit
makes by itself, so it comes with a decision entry (D99).

## How Orca does it (read in its public source, 2026-12-18)

- On by default (`agentStatusHooksEnabled`), reconciled on every start, only for the agents found on PATH.
- It never edits the user's own files: Claude Code is started inside Orca's terminals by a shell function
  `claude` (bash, zsh, fish, PowerShell) that adds `--plugin-dir` with Orca's plugin; Codex runs with an
  Orca-owned `CODEX_HOME`. Outside Orca both agents are untouched.
- One switch in Settings turns it off and removes what it installed.

## What the cockpit does

- Claude Code: every terminal the cockpit opens gets `CLAUDE_CODE_PLUGIN_DIRS` with the plugin shipped in
  the app (`integrations/claude-code/`, copied into `dist`), joined to any value the user already set. The
  variable is public (code.claude.com/docs/en/env-vars, Claude Code v2.1.280 or later) and loads the folder
  the way `--plugin-dir` does, for that session only: no `claude plugin install`, no shell function, and it
  holds whatever shell, alias or PATH order the user has. Older Claude Code ignores it and the tab shows the
  agent as running without signals.
- The plugin's hooks run `sh "${CLAUDE_PLUGIN_ROOT}/bin/signal" <state>`: inside a cockpit terminal it
  runs the cockpit's own CLI (`DCK_NODE` and `DCK_CLI` from the terminal's environment: the packaged
  Electron and `resources/dck.mjs`, or `node` and the repository's CLI in development), else `dck` on PATH,
  so the marketplace copy of the plugin keeps working outside the cockpit.
- Codex: nothing to install; its TUI already reports its state (OSC 7501, D39).
- The user's `~/.claude` and `~/.codex` are never written, so no approval is needed.
- `system.agentConnect` (default on) in General; off, new terminals get none of these variables. The
  invitation (D39: the Sessions hint, the hold menu's Connect, `system.agentConnectHint` and the profile's
  `connect` texts) goes away; a tab whose agent still sends nothing shows as quiet (the mascot's heavy lids).

## Tasks

- [x] Decision D99 (replaces D39's invitation) and the settings switch, in both catalogs.
- [x] The terminal environment: plugin dir and CLI, only with the switch on, tested as a pure function.
- [x] The plugin's `bin/signal` and hooks that call it; the build copies the plugin into `dist`.
- [x] Remove the invitation: Sessions hint, hold menu item, connect-hint tracker, profile texts, setting.
- [x] Docs: `docs/agents.md` says the cockpit connects Claude Code by itself.

Acceptance criteria:
- [x] A fresh install shows the tab's state (working, needs you, your turn) with no step by the user.
- [x] The cockpit writes nothing to `~/.claude` or `~/.codex` (checked with a real Claude Code 2.1.352 in a
      fresh home: only Claude Code's own use counter and an empty data folder appear).
- [x] Turning the switch off brings back plain `claude` in new tabs.
