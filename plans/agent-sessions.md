# Agent sessions: resume, history and subagents

## Status

Proposed, not started. Research done on 2026-12-18 (sources below). Waiting for the user's answers to the open
questions before phase 1.

## Goal

An agent conversation outlives the cockpit. Today a restored tab comes back in its folder with a plain shell
(`plans/restore-tabs.md`), and reaching an older conversation means typing `claude --resume` and searching its
picker. Three steps, each useful on its own:

1. **Resume on reopen:** a tab that had an agent comes back with that agent on the same conversation.
2. **Past conversations:** a list of earlier conversations, opened straight from the cockpit.
3. **Subagents:** a session row expands into its subagents; a click shows what one is doing.

Premises that shape it: light (nothing scans at idle), simple (the agent's own resume command, no PTY daemon),
the user's conventions (no rule on how they start an agent), portable (paths through a library).

## What the research found

- Every Claude Code hook gets `session_id`, `transcript_path` and `cwd` on stdin. `SessionStart` has `source`
  (startup, resume, clear, compact, fork) and `SessionEnd` has `reason` (clear, logout, prompt_input_exit,
  other). The id changes on `/clear`, fork and compaction, so the latest event wins.
- Resume needs the exact id: `claude --resume <id>`, `codex resume <id>`. `--continue` and `--last` take the
  newest conversation in the folder, so two tabs in one folder would reopen the same one, and two processes on
  one transcript can lose messages.
- Orca (stablyai/orca, Electron) keeps PTYs alive in a daemon and, after a reboot, relaunches each pane with
  the agent's resume command and the id its hooks recorded. agent-deck launches with `--session-id <uuid>` so
  the id is known before any hook. Claude Squad, cmux, VS Code and Warp restore only folders and layout.
- Claude Code transcripts: `~/.claude/projects/<cwd with non-alphanumerics as ->/<id>.jsonl`, kept 30 days.
  The folder name is lossy: the real path is the `cwd` field. Subagents: `<id>/subagents/agent-<agentId>.jsonl`.
  A transcript can be tens of MB (85 MB seen), so a list reads only the head and the tail.
- Codex: hooks in `~/.codex/hooks.json` with `session_id`; rollouts in
  `~/.codex/sessions/YYYY/MM/DD/rollout-<ts>-<uuid>.jsonl`, the first line `session_meta` (id, cwd, branch).
- Orca's history panel: scope (workspace, project, all), group by project, folder or agent, search, and per row
  the title, first prompt, branch, message count and age. Resume opens a new terminal in the session's folder.
- Subagents: `SubagentStart` (`agent_id`, `agent_type`) and `SubagentStop` (`agent_transcript_path`). The
  Program Status Protocol (OSC 7501) carries child records under an `id` path; our parser drops them today.
  A subagent can only be talked to from inside its parent session, so a click gives a read-only view.

Sources: code.claude.com/docs/en/hooks, /sessions, /cli-reference, /sub-agents; learn.chatgpt.com codex hooks;
github.com/stablyai/orca docs (session-restore, session-history, agents); github.com/asheshgoplani/agent-deck
docs/session-id-lifecycle.md; github.com/openai/codex codex-rs/rollout/src/list.rs;
superlogical.com/rex/docs/build/program-status.

## Phase 1: resume on reopen

- `dck agent signal` also reads the hook's JSON from stdin (bounded, validated with zod) and sends
  `sessionId` with the state. The plugin's hooks stay the same commands. Old plugin versions send no id and
  keep working as today.
- The window keeps the latest `{ agent, sessionId }` per tab and saves it in `SavedTab.agent`. `SessionEnd`
  with `prompt_input_exit`, `clear` or `logout` while the cockpit runs forgets it: the user ended it.
- On restore, a tab with a saved agent opens its shell in the saved folder and at once runs the agent's resume command
  from a per-agent table in the agent profiles (`claude --resume <id>`). If the conversation is gone, the
  agent's own message shows and the shell stays.
- Codex joins when its hooks are connected (open question 3).
- Not kept: the flags the agent was started with (MCP, `--add-dir`); the user's own command line is not known.

Acceptance criteria:
- [ ] A tab running Claude Code, closed with the cockpit, reopens on the same conversation.
- [ ] Two tabs in the same folder reopen their own conversations.
- [ ] A conversation ended with `/exit` does not come back.
- [ ] With the setting off, tabs restore exactly as today.
- [ ] Nothing new is read or written while the cockpit is idle.

## Phase 2: past conversations

- A port `AgentHistory` in `core/src/ports` and an adapter `packages/adapters/claude-sessions`: reads the head
  (cwd, branch, first prompt) and the tail (title, last prompt) of each transcript, cached by path, mtime and
  size, in the daemon and only when the list opens. Codex is a second adapter reading `session_meta`.
- Evaluate the Agent SDK's `listSessions()` first; take it only if its weight fits the memory budget.
- Where: a "Past conversations" entry at the foot of the sidebar's sessions section, closed by default. Opening
  it loads only the most recent conversations (a page of about 20, then "Show more") and a search box; the hold
  menu's "Resume" (today it types `claude --resume`) and a shortcut open the same list. Virtualized (the
  1000-item budget).
- Light by design: a row needs only its title, folder, branch and age, read from the head and tail of each
  file. Nothing is read while the entry is closed; the transcript itself is read only when a conversation is
  opened, by the agent.
- Search runs over the cached titles and first prompts, not inside transcripts.
- Each row: title, folder, branch, relative time, the agent. A click opens a new tab in the conversation's
  folder running its resume command; a second action copies the id.

Acceptance criteria:
- [ ] The list of 1000 conversations scrolls at 60 fps and opens without reading whole transcripts.
- [ ] A conversation whose folder no longer exists still opens (the agent finds it by id).
- [ ] Transcript text never leaves the machine and never goes to a log.

## Phase 3: subagents

- Keep OSC 7501 child records as children of the tab; add `SubagentStart` and `SubagentStop` to the plugin.
- A session row with subagents gets a chevron; children show type, what they do, state and elapsed time.
- A click opens a read-only, live view of the subagent's transcript over the tab; the parent row goes back.

Acceptance criteria:
- [ ] A subagent appears under its session while it runs and leaves when it stops.
- [ ] The live view follows the transcript by reading only appended bytes.

## Open questions for the user

1. On reopen: resume at once, or show the tab with a "Resume conversation" action first? **Answered: at once.**
2. Past conversations: a picker (like file search) or a section of its own in the sidebar? **Answered: an entry in the sidebar that loads recent conversations on demand, with search; the shortcut opens the same list.**
3. Codex: offer to install its hooks in `~/.codex/hooks.json`, with approval, as the Claude Code plugin does?
4. Which phase first?

## Decisions to record

The id per tab and the history read from the agents' own files (a new D entry), and the rule that a
conversation ended by the user does not come back.
