# Docker actions in the side panel

**Status:** Done (D104).

## Goal

The Docker section of the side panel stops being read-only: each container can be restarted, stopped or
started, and the project can be brought up or down, without leaving the cockpit and without a terminal
command.

## Decisions (the maintainer's, 2026-12-18)

- **Access.** Icons at the right of the row on hover or keyboard focus, over the state text, the same
  pattern as the Sessions section's subagent toggle; a right click (and the Menu key or Shift+F10) opens the
  same actions in the app's context menu.
- **Scope.** Restart, Stop and Start per container; Compose Up and Compose Down per project. Down never
  removes volumes or images and asks first. `unpause`, logs and exec are out.
- **Words.** "Compose Up" and "Compose Down" stay in English in both languages; Restart, Stop and Start are
  "Reiniciar", "Parar" and "Iniciar" in Portuguese.

## Acceptance criteria

| Id | Criterion | Check |
| --- | --- | --- |
| K1 | A running or starting row offers Restart and Stop, a stopped one Start, a paused one nothing | `compose-actions.test.ts`, `environment-section.test.ts`, e2e |
| K2 | The project row offers Up while a container is stopped or none exists and Down while one exists | `compose-actions.test.ts`, `environment-section.test.ts`, e2e |
| K3 | Down asks first; Esc and Cancel cancel it; the confirm runs it | `environment-section.test.ts`, e2e |
| K4 | The commands are exactly `compose -f <file> restart\|stop\|start <service>`, `up -d` and `down`, in the file's folder, never with `-v`, `--volumes` or `--rmi` | `compose-control.test.ts`, e2e argv log |
| K5 | A service the project does not list, or one starting with `-`, never reaches docker; nor does another project than the one shown | `compose-control.test.ts`, `host-bridge.test.ts` |
| K6 | One action at a time per row; Up and Down run alone on their project | `compose-actions.test.ts`, `compose-control.test.ts`, `environment-section.test.ts` |
| K7 | While an action runs the row shows the activity glyph and its text, its buttons disabled; the new state shows at once after | `environment-section.test.ts`, e2e |
| K8 | A timeout or a non-zero exit shows its catalog message on the row for a few seconds; stderr only in the log | `compose-control.test.ts`, `host-bridge.test.ts`, `environment-section.test.ts`, e2e |
| K9 | Icons are buttons with a design system tooltip and a label naming the action and the service; rows take the keyboard focus, which shows the icons | `environment-section.test.ts`, e2e |
| K10 | Every text in both catalogs, formal | Translator and error code tests |
| K11 | Nothing new runs at rest | Code review: docker runs only from a click or a menu item |

## Tasks

- [x] DA-T1. `ComposeControl` port, `compose-actions.ts` in core (actions per state, service check, locks), with tests. (K1, K2, K5, K6)
- [x] DA-T2. `compose-control.ts` in `@dck/adapter-docker-cli` with the injected executor; a fresh read past the inspector's cache. (K4, K5, K6, K8)
- [x] DA-T3. Error codes `DCK-DKR-001` to `005` and their messages in both catalogs. (K8, K10)
- [x] DA-T4. The `environment:act` channel with zod in the host bridge; preload and host API. (K5, K8)
- [x] DA-T5. Buttons, busy state, failure, Down confirmation and context menu in `environment-section.ts`. (K1 to K3, K7 to K9)
- [x] DA-T6. D104; e2e under Xvfb with a stand-in docker, screenshots in both themes. (K4, K7, K8)
