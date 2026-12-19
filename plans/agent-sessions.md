# Agent sessions: resume, history and subagents

## Status

Phases 1 (Claude Code D100, Codex D103), 2 (D97) and 3 (D102) done. Research done on 2026-12-18
(sources below).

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

- Codex 0.176.0 and newer (0.179.0 read and run on 2026-12-18) write the Program Resume Protocol (OSC 7577) to
  their terminal when it hands them a token in `OSC7577_TOKEN`: `pid`, `time`, `argv` (base64 words
  `<codex binary>`, `resume`, `<thread id>`, plus `--no-daemon` when started so), `cwd` and
  `mac` = SHA-256 of `body:token`; `clear=1` on a quit the user asked for (`/exit`) and before a new
  conversation is saved; nothing on a hangup, so a closed terminal keeps it. Codex strips the token from
  its own environment before it starts anything. It does not report when a plain `codex resume <id>` would
  not rebuild the session (`-c` overrides, another `CODEX_HOME`, `--add-dir`, sandbox or approval flags,
  `--oss`, a profile), inside tmux or screen, over SSH, or when its own binary is writable by its sandbox.
  The thread id is a UUID (v7). Sources: `codex-rs/tui/src/app/terminal_resume.rs` and its tests,
  `codex-rs/arg0/src/lib.rs` (`OSC7577_TOKEN`, the older `PROGRAM_RESUME_TOKEN`),
  `codex-rs/tui/src/terminal_capabilities.rs` (`can_report_program_resume`),
  `codex-rs/tui/src/startup_orchestration.rs` (which launches skip it), `codex-rs/tui/src/app/startup.rs`
  (clear on `ExitReason::UserRequested`, none on hangup); first in tag `rust-v0.176.0`, absent in
  `rust-v0.175.0`. The protocol: superlogical.com/rex/docs/build/program-resume.
- Codex's hooks (`~/.codex/hooks.json`) also carry `session_id`, but run in Codex's shared background server
  with the first tab's environment (D59), so they could not tell two tabs apart, and installing them means
  writing the user's Codex configuration. No environment variable loads hooks or `notify` for one process.

Sources: code.claude.com/docs/en/hooks, /sessions, /cli-reference, /sub-agents; learn.chatgpt.com codex hooks;
github.com/stablyai/orca docs (session-restore, session-history, agents); github.com/asheshgoplani/agent-deck
docs/session-id-lifecycle.md; github.com/openai/codex codex-rs/rollout/src/list.rs;
superlogical.com/rex/docs/build/program-status.

## Phase 1: resume on reopen (done for Claude Code, D100)

- `dck agent signal` also reads the hook's JSON from stdin (bounded, validated with zod) and sends
  `sessionId` with the state. The plugin's hooks stay the same commands. Old plugin versions send no id and
  keep working as today.
- The window keeps the latest `{ agent, sessionId }` per tab and saves it in `SavedTab.agent`. `SessionEnd`
  with `prompt_input_exit`, `clear` or `logout` while the cockpit runs forgets it: the user ended it.
- On restore, a tab with a saved agent opens its shell in the saved folder and at once runs the agent's resume command
  from a per-agent table in the agent profiles (`claude --resume <id>`). If the conversation is gone, the
  agent's own message shows and the shell stays.
- Codex joins through the terminal's program resume report (OSC 7577, D103) instead of its hooks: each
  terminal gets its own token, the main process checks each signed report, and the tab keeps
  `{ agent: 'codex', id }`; `clear=1` forgets it. Nothing is written to `~/.codex`, so no approval is needed.
- Claude Code's signal names its agent (`DCK_AGENT=claude-code` from the plugin's script); a signal without
  it, from an older plugin, counts as Claude Code.
- Done as: `SavedTab.conversation` (`{ agent, id }`), `conversationAfter` in `core/src/attention`, the stdin
  read in `cli/src/hook-input.ts` and the setting `window.resumeAgents`. The id is saved again only once
  the resumed agent reports it, so a conversation it no longer finds is tried once.
- Not kept: the flags the agent was started with (MCP, `--add-dir`); the user's own command line is not known.

Acceptance criteria:
- [x] A tab running Claude Code, closed with the cockpit, reopens on the same conversation.
- [x] A tab running Codex 0.176 or newer, closed with the cockpit, reopens on the same conversation (D103).
- [x] Two tabs in the same folder reopen their own conversations (Claude Code and Codex).
- [x] A conversation ended with `/exit` does not come back (Claude Code and Codex).
- [x] With the setting off, tabs restore exactly as today.
- [x] Nothing new is read or written while the cockpit is idle.

## Phase 2: past conversations (done, D97)

- [x] A port `AgentHistory` in `core/src/ports` (`TranscriptFiles` lists and slices files) with its logic in
  `core/src/agent-history`: a Claude Code reader (head and tail) and a Codex reader (`session_meta` and the
  first request), cached by path, size and time. The adapter is `createNodeTranscriptFiles` in `node-fs`;
  the shell's main process serves it beside the project catalog, the window being its only client.
- [x] The Agent SDK's `listSessions()` was left out: it covers Claude Code only and reading two slices per
  file is all a row needs.
- [x] Where: a "Past conversations" section of the side panel, closed by default, with a rail button; the
  hold menu's "Resume conversation" and Ctrl+Shift+H open it with the search focused. A page of 20, then
  "Show more"; "This folder" (the tab's repository) or "All".
- [x] No scroll of its own: the panel is the only scrollbar (no nested scrolling in the same direction) and
  only the rows in its view exist.
- [x] Search runs over the cached titles, first requests, folders and branches, not inside transcripts.
- [x] Each row: title, folder, branch, relative time, the agent's command. A click opens a new tab in the
  conversation's folder and types the resume command once the shell shows its prompt.
- [ ] A second action that copies the id (left for later).

Acceptance criteria:
- [x] The list of 1000 conversations scrolls at 60 fps and opens without reading whole transcripts.
- [x] A conversation whose folder no longer exists still opens (the agent finds it by id).
- [x] Transcript text never leaves the machine and never goes to a log.

## Phase 3: subagents (done, D102)

- [x] Keep OSC 7501 child records as children of the tab; add `SubagentStart` and `SubagentStop` to the plugin.
- [x] A session row with subagents gets a count and a toggle; children show type, what they do, state and elapsed time.
- [x] A click opens a read-only, live view of the subagent's transcript over the tab; the parent row goes back.
- Done as: `subagentSignal` in `cli/src/hook-input.ts` (the task from Claude Code's `agent-<id>.meta.json`),
  `subagentsAfter` and `readProgramChild` in `core/src/attention`, the `TranscriptFollower` port with
  `createTranscriptFollower` in `core/src/agent-history`, `subagent-feed.ts` in the shell and
  `ui/src/subagents/` in the window.
- Not done: a subagent interrupted with Esc fires no `SubagentStop`, so it stays listed until the agent
  ends or the shell returns to idle. A child from an OSC 7501 record has no transcript to open.

Acceptance criteria:
- [x] A subagent appears under its session while it runs and leaves when it stops.
- [x] The live view follows the transcript by reading only appended bytes.

## Open questions for the user

1. On reopen: resume at once, or show the tab with a "Resume conversation" action first? **Answered: at once.**
2. Past conversations: a picker (like file search) or a section of its own in the sidebar? **Answered: an entry in the sidebar that loads recent conversations on demand, with search; the shortcut opens the same list.**
3. Codex: offer to install its hooks in `~/.codex/hooks.json`, with approval, as the Claude Code plugin does?
   **Answered: yes, Codex comes in now (its history in phase 2, its hooks in phase 1).** Done without hooks:
   Codex's own resume report needs no install (D103).
4. Which phase first? **Answered: past conversations (phase 2).**

## Decisions to record

The id per tab and the history read from the agents' own files (a new D entry), and the rule that a
conversation ended by the user does not come back.
