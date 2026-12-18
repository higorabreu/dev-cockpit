# Agents connect on their own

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

- Claude Code: the cockpit's terminals start `claude` with `--plugin-dir` pointing to the plugin shipped in
  the app (`integrations/claude-code/`), so hooks signal the tab without `claude plugin install`.
- Codex: nothing to install; its TUI already reports its state (OSC 7501, D39).
- The user's `~/.claude` and `~/.codex` are never written, so no approval is needed.
- A setting turns it off (default on); the invitation and `system.agentConnectHint` go away, and a tab whose
  agent still sends nothing shows as quiet (the mascot's heavy lids).

## Open technical point

How `claude` gets the flag in every shell the user may run (bash, zsh, fish, PowerShell later):
- a shell function from the cockpit's own startup file per shell (Orca's way: survives an rc file that
  reorders PATH), or
- a wrapper on the front of PATH (simpler, but a user's rc file that prepends its own bin dir bypasses it).
The plan is the shell function, checked against a user rc that sets its own PATH and its own `claude` alias.

## Tasks

- [ ] Decision D99 (replaces D39's invitation) and the settings switch, in both catalogs.
- [ ] Shell startup files that define `claude` with the plugin dir, for bash and zsh first, then fish.
- [ ] The plugin's hooks find `dck` without relying on PATH (the app passes its own CLI path).
- [ ] Remove the connect hint from Sessions and the hold menu when the switch is on.
- [ ] Tests: the function wraps the real `claude` with the user's arguments, keeps the user's alias or
      function untouched when they define one, and nothing changes outside the cockpit.

Acceptance criteria:
- [ ] A fresh install shows the tab's state (working, needs you, your turn) with no step by the user.
- [ ] `~/.claude` and `~/.codex` are byte for byte the same before and after.
- [ ] Turning the switch off brings back plain `claude` in new tabs.
