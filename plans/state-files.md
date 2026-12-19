# State files behind a port

## Status

Done. The views cache keeps its private mode; the recent and favorite project lists, written in place
before, are now written beside the file and renamed like the others.

## Goal

The shell, the daemon and the CLI read and write their own small files (settings, open tabs, recent and
favorite projects, the dismissed update, themes, the views cache) with `node:fs` directly, and the project
list scans the disk the same way. That breaks the rule that everything touching the system is a port with
an adapter (D2), and it is the whole of the `DIRECT_FILE_ACCESS` exception list in
`packages/core/src/conventions.test.ts`. This plan moves them behind ports so that list is empty.

## Shape

- `StateFiles` in `core/src/ports/state-files.ts`: `read` (undefined when there is no file), `write`
  (creates the folder, writes beside the file with a name of its own and renames over it; `private`
  limits the file and the folder to the user), `list` (file names in a folder, empty when it is missing)
  and `size`. Failures are `DCK-FIL-002` (read) and `DCK-FIL-003` (save) with the OS code in the detail,
  the codes the file store already uses. No new error code.
- `createNodeStateFiles()` in `adapters/node-fs`. Each write gets its own temporary name, so two writes
  to the same file never rename each other's away; the callers that need order keep their queue.
- `ProjectScanner` beside `ProjectCatalog` in `core/src/ports/projects.ts`, with the scan moved to
  `adapters/node-walk` as `createNodeProjectScanner()`.
- Callers keep their behavior: the same defaults, warnings and log messages, and the same file contents.

## Tasks

- [x] ST-T1. The `StateFiles` port and its node adapter, with tests (missing file, missing folder, atomic
  write, private mode, concurrent writes to one file, list and size).
- [x] ST-T2. Settings, open tabs, path lists (recent and favorite projects), the dismissed update and the
  theme store take `StateFiles`; `main.ts` passes the adapter.
- [x] ST-T3. The daemon's views cache and the CLI's extension files take `StateFiles`.
- [x] ST-T4. `ProjectScanner` port, the scan moved to `adapters/node-walk`, the catalog takes it.
- [x] ST-T5. `DIRECT_FILE_ACCESS` emptied and removed; architecture doc updated; the gate passes.

## Acceptance criteria

| Id | Criterion | Verification |
| --- | --- | --- |
| S1 | No module outside adapters, platform folders and entry points imports `node:fs` or `fs/promises` | `conventions.test.ts` with no exception list |
| S2 | A missing file reads as none, an unreadable one warns and falls back to the default, as before | Existing tests of each store |
| S3 | A write never leaves half a file, and two writes to one file at once both finish with one of them whole | Adapter test |
| S4 | The views cache and its folder stay readable only by the user | Adapter test |
