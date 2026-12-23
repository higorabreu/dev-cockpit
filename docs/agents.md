# Agents

How a coding agent running in a tab tells the cockpit that it needs you. The cockpit knows three states,
one command and one terminal report; it does not know which agent sent them. The design is in
[plans/agent-attention.md](../plans/agent-attention.md) and, for the terminal report,
[plans/codex.md](../plans/codex.md).

## The marks

| State | When | Shown |
| --- | --- | --- |
| Working | The agent is busy | Nothing new: the tab looks as it does without an agent |
| Needs you | The agent stopped to ask (a permission, a question) | A mark on the tab and in the tab list, and a notification when the tab is not on screen |
| Your turn | The agent finished answering | The usual "finished" mark and notification of a long command |

"Needs you" stays on the tab while the agent waits, even after a look at it, and is notified only when
the tab is out of sight. Typing in the tab, a new `working` signal or the agent leaving the terminal clears
it. While any tab carries a mark, the Sessions button in the side panel's rail shows a dot (D73); the
screen reader hears how many. "Next waiting for you" visits the tabs that need you first. Without an integration nothing changes:
the tabs, marks and notifications behave as they always did.

## Connecting

There is nothing to do. Every terminal the cockpit opens loads the cockpit's Claude Code plugin by itself
(D99), and Codex reports its own state. **Connect agents automatically** in Settings, System turns it off
for the tabs opened after it.

## Claude Code

The integration is a Claude Code plugin in this repository, `integrations/claude-code/`, shipped inside the
app. Every cockpit terminal starts with `CLAUDE_CODE_PLUGIN_DIRS` naming it, after any folders you set
there yourself, so a `claude` started in that terminal loads it for that session, the way `--plugin-dir`
does: no install, no shell function and nothing written to `~/.claude` by the cockpit (Claude Code itself
counts the plugin's use in `~/.claude.json` and keeps an empty data folder for it, as for any plugin). The
variable needs Claude Code v2.1.280 or later; an older one ignores it and the tab shows the agent as running
without signals. Turned off in Settings, new terminals get no variable.

Outside the cockpit, or with an older Claude Code, the same plugin installs with Claude Code's own
commands; it then signals only inside a cockpit terminal:

```sh
claude plugin marketplace add higorabreu/dev-cockpit && claude plugin install dck@dev-cockpit
```

Each hook runs `sh "${CLAUDE_PLUGIN_ROOT}/bin/signal" <state>` in the background. The script does nothing
outside a cockpit terminal (no `DCK_PTY_ID`); inside one it runs the cockpit's own CLI, named by the
terminal's `DCK_NODE` and `DCK_CLI`, or `dck` on PATH when they are missing, and prints nothing.

| Claude Code hook | State |
| --- | --- |
| `SessionStart` (`startup`, `resume`) | your-turn, which only tells the cockpit the tab is connected |
| `UserPromptSubmit`, `PostToolUse` | working |
| `PermissionRequest`, `Notification` (`permission_prompt`, `elicitation_dialog`) | needs-you |
| `Stop`, `Notification` (`idle_prompt`) | your-turn |
| `SubagentStart`, `SubagentStop` | none: they list the tab's subagents (below) |
| `SessionEnd` | ended |

**The terminal's word comes first.** Claude Code also writes its state to its own terminal, as Codex does
below (seen in 2.1.356), and a hook's signal lands 0.3 to 0.5 s after it. A late
`working` from the tool before would take the mark off a question just asked, and the question's own hook
would announce it a second time. So once an agent reports in its terminal, the tab takes its state from there
until it ends; the hooks still tell the conversation to resume, the subagents and the end, and say the turn is
the user's when the terminal only says the agent rests.

**Esc fires no hook.** An interrupted turn would stay "working", so a working tab whose terminal has been
quiet for 5 s goes back to "your turn": while Claude Code works it redraws its spinner several times a
second, and when it waits it writes nothing. This is silent, with no mark and no notification, because the
user who pressed Esc is looking and a quiet agent may still be working.

**Resume on reopen (D100).** The signal script passes the hook's JSON on stdin to `dck agent signal`, with
`DCK_AGENT=claude-code` in its environment, and the CLI reads at most 256 KB for 300 ms and keeps two fields:
`session_id` (only a UUID) and the `SessionEnd` `reason`. The window keeps the latest id per tab and saves it
with the tab. A conversation the user ended (`prompt_input_exit`, `clear`, `logout`) is forgotten; any other
end, such as the cockpit quitting (`other`), keeps it. When the tabs reopen, a tab with a saved conversation
types `claude --resume <id>` at its first prompt. The tab saves it again only once Claude Code reports it, so
a conversation it no longer finds is not tried on every start. **Resume agent conversations** in Settings,
General turns it off.

## Codex

Codex 0.163 or newer needs nothing installed. Its interactive TUI writes its state to its own terminal as
an OSC 7501 report (the draft [Program Status Protocol](https://www.superlogical.com/rex/docs/build/program-status),
written in Codex by `codex-rs/tui/src/terminal_program_status.rs`), and each cockpit terminal reads it.
The report comes from the tab's own terminal, so it always marks the right tab, also while Codex runs its
sessions in its shared background server. Nothing is written to `~/.codex`.

| OSC 7501 report from Codex | State |
| --- | --- |
| `working` | working |
| `blocked` (`kind` `permission`, `question` or `auth`) | needs-you |
| `done`, `error` | your-turn |
| `idle` after a turn, as after Esc | the turn ends with no mark and no notification |
| `clear`, written on `/exit` | ended |

Verified with Codex 0.169.0 against a local stand-in for the model API: a prompt, an approval, an answer,
Esc and `/exit`, with the shared server on and off. Sessions shows `codex` in the foreground as Codex.

**Resume on reopen (D103).** Codex 0.176 or newer also tells its terminal how to bring its conversation
back, through the draft [Program Resume Protocol](https://www.superlogical.com/rex/docs/build/program-resume)
(OSC 7577, written by `codex-rs/tui/src/app/terminal_resume.rs`). Each cockpit terminal starts with its own
random token in `OSC7577_TOKEN`; Codex keeps it, removes it from what it runs, and signs each report with it:

| OSC 7577 report from Codex | The tab |
| --- | --- |
| `pid`, `time`, `argv` = `<codex>`, `resume`, `<id>` (and `--no-daemon` when started so), `cwd`, `mac` | keeps the conversation `<id>` |
| `clear=1`, written when the user quits Codex (`/exit`) or before a new conversation is saved | forgets it |
| nothing, when the terminal hangs up (the tab or the cockpit closed) | keeps it |

The main process holds the tokens and checks each report: the SHA-256 of the body and the token, a time
within 60 s of the clock and not older than the same process's last report. The cockpit never runs the
reported command: it takes only the id (a UUID) of a known agent's resume and, when the tabs reopen, types
`codex resume <id>` at the tab's first prompt, as it does for Claude Code. A report from another program
changes nothing. Nothing is written to `~/.codex`. With **Resume agent conversations** off, new terminals
get no token, so Codex does not report.

Codex reports only what a plain `codex resume <id>` can bring back: started with `-c` overrides, another
`CODEX_HOME`, `--add-dir`, a sandbox or approval flag, `--oss` or a profile, it reports nothing. It also
reports nothing inside tmux or screen, over SSH, or when the Codex program sits in a folder its sandbox may
write to. The `--no-daemon` flag is not typed back; the resumed Codex uses its shared server.

Verified with Codex 0.179.0 against a local stand-in for the model API, its shared server on: a tab's
conversation saved, the cockpit quit and reopened on `codex resume <id>`, the resumed Codex reporting the
same id, `/exit` forgetting it, and two tabs in one folder reopening their own conversations.

What the cockpit cannot know:

- Codex before 0.163 writes no report: its tab shows only that a program runs, as any command.
- Inside tmux or screen the multiplexer drops the report.
- Only the thread on screen reports: not another thread in Codex's agents view, `codex exec`, the desktop
  app or an IDE.
- A report with an `id` is a child record, such as a subagent: it lists under the tab (see Subagents) and
  never changes the tab's own state. Codex 0.169 was not seen writing one.
- Started by Node older than 22.15, Codex runs under a `node` process, so Sessions shows `node`; the marks
  still work.

Codex's `notify` setting and its lifecycle hooks are not used. Both run inside the shared background
server with the environment of the terminal that started it, so every session would signal that first
tab, and `notify` also fires when Codex's title generator finishes, before the real answer.

## A program that reports its own state

Any program can mark its tab the way Codex does, with no `dck` in its path, by writing an OSC 7501 report
to its terminal: `ESC ] 7501 ; state=<state> ESC \` (or ending in BEL), with `idle`, `working`,
`blocked`, `done`, `error` or `clear` mapped as in the table above. Other keys (`app`, `kind`, `msg`,
`progress`) are read and ignored. A report with an `id` (a path such as `review/lint`) is a child record:
while its `state` is `working` or `blocked` it lists under the tab with its `title` as the type and its
`msg` as the task (both base64 UTF-8), any other state removes it, and `clear` also removes the records
beneath it. A program that asks with
`ESC ] 7501 ; ? ESC \` gets the same `?` back.

## Subagents

A session row in the side panel's Sessions with running subagents is folded by default and shows their
count before its folder; on hover or keyboard focus a toggle takes the folder's place. Unfolded, each child shows its type, what it was asked (when known), its state and how long it
has run. A child appears when it starts and leaves when it stops; all of them leave when the agent ends or
the tab's shell returns to idle. Right and Left on the row or the toggle unfold and fold it.

From Claude Code, `SubagentStart` and `SubagentStop` run `bin/signal subagent`, which calls `dck agent
signal subagent`. It keeps `agent_id` and `agent_type` (events with an empty type are Claude Code's own
helpers and are skipped) and, on start, reads the `description` from the `agent-<id>.meta.json` Claude Code
writes beside the subagent's transcript, `<session>/subagents/agent-<id>.jsonl` next to the parent's
transcript. A subagent often outlives its parent's turn (it runs in the background), so `Stop` does not
clear the list. Esc fires no hook: a subagent interrupted with Esc stays listed until the agent ends.

A click on a child with a transcript opens a read-only live view over the tab: the request, each tool with
its command or path, a short tool result and the subagent's text. The window asks the shell's main process
to follow the file, which accepts only an `agent-<id>.jsonl` under a `subagents` folder of a conversation
in Claude Code's projects folder. It reads the last 256 KB once (older steps are marked as omitted), then
only the bytes appended after it, on a file watch, and stops when the view closes; at most four files are
followed at once. The text stays on the machine and goes to no log. Esc or the back button returns to the
parent tab, and switching tabs closes the view. A child from an OSC 7501 record has no transcript and does
not open.
A record with the id of a subagent the hooks reported (Claude Code writes both for each subagent) is the
same child: it shows once, with the hook's details and the record's state.

## Another agent

Any agent that can run a command on its own events can be wired without code in the cockpit. From the
agent's own hook or notification setting, run:

```sh
dck agent signal <working|needs-you|your-turn|ended>
```

`working` when it starts or resumes work, `needs-you` when it waits for an answer, `your-turn` when it
finishes, `ended` when the session closes. The command finds its tab through `DCK_PTY_ID`, which every
cockpit terminal sets, and it is silent and exits 0 outside the cockpit, with the cockpit closed or with
a bad argument. For a configuration that is shared with people who do not use the cockpit, guard it as
the Claude Code plugin does:

```sh
[ -n "$DCK_PTY_ID" ] && command -v dck >/dev/null 2>&1 && dck agent signal your-turn || true
```

The tab reopens on a conversation only for an agent whose resume command the cockpit knows (Claude Code,
Codex): its hook passes its event's JSON (with `session_id`) on stdin and names itself in `DCK_AGENT`
(`claude-code`, `codex`), as the Claude Code plugin does.
