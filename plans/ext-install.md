# Installing extensions

**Status:** Approved on 2026-12-19, done (D111). The deviations from the approved text are at the end.

## Goal

`dck ext install <source>` puts an extension in the user's extensions folder from a local folder, a git
repository or an npm package (D77), and `dck ext remove <id>` takes it out. An extension is still data: the
install never runs code (no npm, no lifecycle script, no git hook, no executable bit), validates the
manifest with the same loader as `dck ext list` before anything is written, shows what the extension adds
and asks before writing. Phase 1b of `plans/extensions.md` installed "standards packs"; those went with
D36, so this plan installs extensions in general, whatever contribution points they use.

Today only built-in extensions may contribute (`connectors`), so an installed extension can contribute
nothing yet or is refused. The `themes` point, added in parallel, is the first one an installed
extension can use; this plan does not depend on it and tests with an empty `contributes` and with refused
points.

## Decisions (approved, with the rulings in "Open questions")

- **Scope of the first PR.** `install` from the three sources and `remove`. `dck ext dev <folder>` and
  `dck ext update` come in a later PR (see "Out of scope").
- **How the source is read from the argument** (`parseInstallSource`, pure):
  - a folder when it starts with `.`, `/`, `~`, `\`, or a drive letter (`C:\`, `C:/`), as npm does: a
    bare word is never a folder;
  - a git repository when it starts with `https://`, `ssh://` or `user@host:` (the scp form), with an
    optional `#<branch or tag>`; no user or password inside an `https` address, no ref starting with `-`;
  - an npm package for anything that fits npm's name grammar, `name` or `@scope/name`, with an optional
    `@<exact version>` or `@<dist tag>`; a range (`^1.0.0`, `1.x`) is a usage error in this cut;
  - anything else is a usage error (64).
- **One pipeline for every source.** Each source becomes a list of entries (`file`, `directory`, `link`,
  `other`) in memory; the core checks it (`checkPackage`), parses `dck-extension.json` at its root, runs
  the loader over the built-in, the found and this new candidate together (so a reserved owner, an unknown
  point, a point the `installed` source may not use, a duplicate view id and an incompatible version are
  refused exactly as `dck ext list` would refuse them), and only then asks and writes.
- **What makes a package unsafe** (`DCK-EXT-006`, checked in the core for every source): an absolute
  path, a `..` or empty segment, a backslash, a control character, a character Windows forbids (`<>:"|?*`)
  or a segment ending in a dot or a space, a Windows device name (`con`, `nul`, `com1`, ...), two paths
  equal once case and Unicode normalization (NFC) are folded, a symbolic or hard link, a device or any
  other non regular entry, more than 500 files, more than 10 MB unpacked, a path over 255 characters or
  deeper than 16 folders, and the reserved name `.dck-source.json`. Every limit is enforced while reading,
  not only after: the folder walk stops at the limit, the download stops at 10 MB, gzip is inflated with
  a maximum output, git has a time limit.
- **Written files carry no mode or time from the source:** files `0644`, folders `0755` (the umask
  applies), so nothing installed is executable.
- **Folder.** Read with `lstat`, links never followed (a link inside the folder refuses it). `.git` at the
  root is skipped, since a git source never brings it either; nothing else is skipped.
- **Git.** Through a new `GitSnapshot` port in `@dck/adapter-node-git` (its `runGit` fits: fixed
  arguments, no shell, a time limit, `GIT_TERMINAL_PROMPT=0`). In a new temporary folder, removed in every
  case:
  `git -c core.hooksPath=<empty folder> -c core.fsmonitor=false -c protocol.allow=never
  -c protocol.https.allow=always -c protocol.ssh.allow=always clone --template= --depth 1
  --single-branch --no-checkout --no-tags [--branch <ref>] -- <url> repo`, then `rev-parse --verify HEAD`
  for the commit and `archive --format=tar -o snapshot.tar 'HEAD^{tree}'` in `repo`, with the same `-c`
  options. A tree, unlike a commit, is archived without the pax global header, which the reader refuses.
  With `--no-checkout` nothing is checked out, so no hook, filter, `.gitattributes` smudge or link ever
  touches the disk; the tar goes through the same reader and checks as an npm tarball. `file://`, `ext::`
  and every other transport are refused by git itself through the protocol list. A submodule comes out of
  `archive` as an empty folder and a committed link as a link entry, which refuses the package (both
  checked by hand with git 2.x before writing this plan). Time limit 120 s for the clone and the
  archive, and an archive over 12 MB is `DCK-EXT-006`. A missing git is `DCK-GIT-005`.
- **npm (D77).** The registry is `extensions.registry` in the settings, `https://registry.npmjs.org` by
  default, an `https` address (or `http` on the local machine) without user, query or fragment, the same
  rule as a connection address (`parseServerUrl`); an invalid value goes back to the default. The CLI
  reads `<registry>/<name>` (scoped names as `@scope%2fname`) through the existing `HttpClient` with the
  abbreviated metadata (`accept: application/vnd.npm.install-v1+json`), picks the version (exact, or the
  dist tag, `latest` by default) and refuses before any download:
  - a version or tag the package does not have, or a 404 (`DCK-EXT-004`);
  - `dependencies`, `optionalDependencies` or `bundleDependencies` that are not empty (`DCK-EXT-002`, like
    any feature this version cannot run; `peerDependencies` and `devDependencies` are ignored);
  - no `sha512-` hash in `dist.integrity`, or a `dist.tarball` that is not `https` (or `http` on the local
    machine) (`DCK-EXT-007`).
  The tarball is downloaded through a new `TarballDownload` port in `@dck/adapter-node-fetch` (at most
  10 MB), its SHA-512 compared with the registry's before it is decompressed (`DCK-EXT-007` on a
  mismatch), inflated with zlib's `maxOutputLength`, and its first path segment (`package/`) dropped. The
  `version` of `dck-extension.json` must equal the npm version (`DCK-EXT-001`), so `dck ext list` and the
  registry never disagree. A private registry that needs a token is out of this cut.
- **The tar reader is pure and in the core** (`readTar`): ustar files and folders and pax `x` records,
  honouring only `path` and `size`; GNU long names, global pax records, links, devices and any other type
  are refused; header checksums checked; a truncated or malformed archive is `DCK-EXT-006`. Both git and npm feed it, so one tested reader guards both.
- **Where it goes.** `<config dir>/extensions/<id>/`. The files are written into a hidden staging folder
  beside it (`.staging/install-<pid>-<random>`), then: the current copy, if any, is renamed to
  `.staging/remove-<pid>-<random>`, the staging folder is renamed to `<id>`, and the old copy is deleted. A failure before the second rename
  puts the old copy back, so the folder always holds either the old or the new extension. The finder skips
  hidden folders (a name starting with `.`), so a staging folder is never listed; leftovers from a killed
  process (its pid no longer alive) are deleted and logged by the next install or remove. If the installed copy of that id lives in a folder
  with another name (copied by hand), that folder is the one replaced.
- **Provenance.** The install writes `.dck-source.json` inside the extension folder (part of the same
  rename): the source kind, what the user typed (folder path, git url and ref, npm name), the resolved
  version, the npm integrity or the git commit, and the registry. Nothing reads it in this cut; `update`
  will. A package that ships that name is refused.
- **Reinstall, upgrade, downgrade.** Compared with the installed copy of the same id, by manifest version:
  the summary says "Install", "Reinstall" (same version), "Upgrade from 1.1.0" or "Downgrade from 1.2.0"
  (an explicit word, not a refusal). A disabled extension stays disabled, and the last line says so.
- **Confirmation.** After the summary, `Install? [y/N]` (Portuguese `[s/N]`, `y`, `yes`, `s` and `sim`
  accepted, anything else declines). `--yes` (or `-y`) skips the question for scripts. Without a terminal
  on stdin and without `--yes`, nothing is written and the command exits with 64 and says to add `--yes`.
- **Remove.** `dck ext remove <id>` deletes an installed extension's folder (renamed to `.staging/remove-*`,
  then deleted, so a half deletion is never listed). It also accepts the folder name of an installed extension
  the loader refused, so a broken one can be removed. A built-in id says it ships with the app and points
  to `dck ext disable` (64); an unknown id is 64 like `enable`. No question asked, like `npm uninstall`.
  `extensions.disabled` is left as it is (an id there can still be enabled after a removal, as today).
- **Exit codes** (sysexits, `EXIT` in `cli/src/exit-codes.ts`): 0 installed or removed; 1 declined by the
  user, a refused package (`DCK-EXT-001`, `002`, `003`, `004`, `006`, `007`) or a failed write
  (`DCK-EXT-008`), like `enable` with an unwritable settings file; 64 a usage error; 69 the source could
  not be reached (`DCK-EXT-005`, `DCK-GIT-005`); 70 a bug.
- **A running window.** It does not read installed extensions today: the connectors catalog reads only the
  built-in ones, and the settings watch covers `settings.json` only. So an install or a remove changes
  nothing in a running window, and that is correct while no point consumed by the window accepts installed
  extensions. Since every install and remove ends with one rename inside `extensions/`, the `themes`
  work can pick changes up with a non-recursive watch on that folder; that belongs to the themes plan and
  is noted here for the merge.

### Text

```
$ dck ext install @acme/dck-nord
acme.nord 1.2.0  Nord
  Nord color themes for the cockpit
  From  npm @acme/dck-nord@1.2.0 (registry.npmjs.org)
  Adds  themes (2)
  Into  /home/ana/.config/dev-cockpit/extensions/acme.nord
Install acme.nord 1.2.0? [y/N] y
acme.nord 1.2.0 installed

$ dck ext install ./nord --yes
acme.nord 1.3.0  Nord
  From  folder /home/ana/src/nord
  Adds  themes (2)
  Into  /home/ana/.config/dev-cockpit/extensions/acme.nord
  Upgrade from 1.2.0
acme.nord 1.3.0 installed

$ dck ext install https://git.example.com/acme/nord.git#v1.3.0
...
  From  git https://git.example.com/acme/nord.git v1.3.0 at 4f2c9e1a0b3d

$ dck ext remove acme.nord
acme.nord removed
```

"Adds" lists each contribution point with the number of entries when the declaration is a list; an
extension with nothing declared says "Adds nothing yet". Third-party text (name, description) goes through
the same `printable` filter as `dck ext list`. The usage becomes
`Usage: dck ext list | install <folder|git address|npm package> [--yes] | remove <id> | enable <id> | disable <id>`
and the `ext` line of `dck --help` names install and remove.

## Error codes

| Code | rpc | Category | Message | When |
| --- | --- | --- | --- | --- |
| `DCK-EXT-004` | -32059 | not_found | Extension source not found | The folder does not exist or has no `dck-extension.json` at its root; the npm package, version or tag does not exist |
| `DCK-EXT-005` | -32060 | unavailable, retryable | Could not fetch the extension | No answer from the registry or an error status other than 404; git could not clone (network, authentication, unknown ref; git's stderr goes to the detail, the address never carries a password) |
| `DCK-EXT-006` | -32061 | invalid_argument | Unsafe extension package | Any rule of "What makes a package unsafe"; a malformed archive |
| `DCK-EXT-007` | -32062 | invalid_argument | Extension package failed its integrity check | No SHA-512 in the registry, a tarball address that is not secure, or a hash that does not match |
| `DCK-EXT-008` | -32063 | unavailable | Could not write the extensions folder | Creating, writing, renaming or deleting in `extensions/` failed (the OS code in the detail) |

Dependencies reuse `DCK-EXT-002`, a version mismatch with npm reuses `DCK-EXT-001`, a missing git reuses
`DCK-GIT-005`. Each code gets `error.<code>` in both catalogs.

## Shape

- `core/src/extensions/install/` (a new folder, so `extensions/` stays small): `source.ts`
  (`parseInstallSource`), `tar.ts` (`readTar`), `package.ts` (`checkPackage`, the limits, the manifest
  from the entries), `npm.ts` (registry address, packument schema with zod, version pick and refusals),
  `plan.ts` (`planInstall`: loader run, change kind, the summary's data; `planRemove`).
- `core/src/ports/extension-install.ts`: `PackageEntry`, `ExtensionFolders` (read a folder, write a
  staged install, remove), `GitSnapshot` (url and ref to tar bytes), `TarballDownload` (url and integrity
  to verified, inflated tar bytes). Fakes in `core/src/testing/fakes.ts`.
- Adapters: `extension-files` gets the folder reader, the store and the hidden folder rule in the finder;
  `node-git` gets `createGitSnapshot({ run, tempRoot })`; `node-fetch` gets
  `createTarballDownload({ fetch })`. No new package and no new dependency (zlib, crypto and tar parsing
  need none).
- `cli/src` already holds 12 sources, so the extension commands move to `cli/src/ext/` (`commands.ts`,
  `deps.ts`, `install.ts`, `remove.ts`, `prompt.ts`) in a refactor commit first.
- `extensions.registry` in `settingsSchema` beside `disabled`, with no row on the settings screen, as
  `disabled` has none: it is read only by the CLI.

## Acceptance criteria

| Id | Criterion | Check |
| --- | --- | --- |
| I1 | A folder, a git address and an npm name are told apart as above; a range, a bare word with `:` or an address with a password is a usage error | `source.test.ts` |
| I2 | `install ./folder` copies the extension into `extensions/<id>/`, it shows in `dck ext list` as installed, and nothing else in the folder changed | `install.test.ts` (cli, temp dir) and the adapter test |
| I3 | An invalid manifest, the `dck` owner, an unknown point, a `connectors` declaration, a code field, an incompatible `apiVersion` or `engines.dck`, or a view id already used is refused with the loader's code and nothing is written | `plan.test.ts`, `install.test.ts` |
| I4 | Every unsafe rule refuses the package with `DCK-EXT-006` and nothing is written: `..`, absolute path, backslash, Windows names, case or NFC collision, symlink, hard link, device, over 500 files, over 10 MB, depth, path length, `.dck-source.json` | `package.test.ts`, `tar.test.ts`, folder reader test |
| I5 | The tar reader handles ustar and pax paths, and refuses every other entry type, a bad checksum, an impossible size or a truncated archive | `tar.test.ts` with archives built in the test |
| I6 | npm: the version or tag is picked from the registry; a missing one is `DCK-EXT-004`; dependencies are refused before the download; a missing SHA-512, an insecure tarball address or a wrong hash is `DCK-EXT-007` and nothing is decompressed or written; the manifest version must equal the npm version | `npm.test.ts`, `tarball-download.test.ts` (fake fetch), `install.test.ts` |
| I7 | npm reads the registry from `extensions.registry`, the public one by default; an invalid value falls back to the default | `settings.test.ts`, `install.test.ts` |
| I8 | git is called with exactly the arguments above, in a temporary folder that is gone afterwards, success or failure; a missing git is `DCK-GIT-005`, a failed clone `DCK-EXT-005` | `git-snapshot.test.ts` (fake run) |
| I9 | Nothing runs: no npm, no lifecycle script, no hook, no checkout; written files are not executable | `git-snapshot.test.ts` argument check, store test on modes, code review |
| I10 | The summary shows id, version, name, description, source, contributions and destination, and says Install, Reinstall, Upgrade from or Downgrade from; a disabled extension is reported as still disabled | `install.test.ts` |
| I11 | Declining writes nothing and exits 1; `--yes` writes without asking; no terminal and no `--yes` writes nothing and exits 64 | `install.test.ts` |
| I12 | Replacing is atomic: a failure at any step leaves the old copy in place; a staging folder is never listed and leftovers are deleted by the next run | store test with a failing fake |
| I13 | `remove` deletes an installed extension, also a refused one by folder name; a built-in or unknown id is 64 and nothing changes | `remove.test.ts`, store test |
| I14 | Usage text and `dck --help` name install and remove, in both languages | `ext-commands.test.ts`, `cli.test.ts`, translator tests |
| I15 | Every new text in both catalogs, formal; every new code registered with its message | Translator and error code tests |
| I16 | The boundaries hold with no new exception: `core` pure, file and process access only in adapters, adapters independent, no folder over 12 sources | `conventions.test.ts` |

## Tasks

One commit each, in this order, the gate green after every one (the orchestrator's ruling on Q1).

- [x] XI-T1. Refactor: the `ext` commands move to `cli/src/ext/` with their tests, and the finder skips
  hidden folders. No other change in behavior.
- [x] XI-T2. The folder source and the shared pipeline: `parseInstallSource` (folders), `checkPackage`,
  `manifestOf`, `planInstall`, `contributionCounts` (also the last column of `dck ext list`), the
  `ExtensionFolders` port and its adapter (folder reader, staged store, stale staging cleanup), the
  prompt, `dck ext install <folder>`, codes `DCK-EXT-004`, `006` and `008`. (I1 to I4, I10 to I12, I14 to
  I16)
- [x] XI-T3. npm: the source shape, `readTar`, the packument, `extensions.registry`, `TarballDownload` in
  `node-fetch`, codes `DCK-EXT-005` and `007`. (I5 to I7)
- [x] XI-T4. git: the source shape and `GitSnapshot` in `node-git`. (I8, I9)
- [x] XI-T5. `dck ext remove`. (I13)
- [x] XI-T6. Docs and D111. (I16)

## Out of scope

- **`dck ext dev <folder>`.** The finder already treats a linked folder as a folder, so `ln -s` works
  today; a command adds little until someone authors an extension, and on Windows it needs a junction and
  its own tests. Proposed for the next PR, once `themes` gives authors a reason.
- **`dck ext update`.** Needs a version policy (D77 wants "the newest within `engines.dck`", which is in
  `dck-extension.json` inside the tarball, so the registry cannot answer it without downloading each
  version or without the author repeating `engines.dck` in `package.json`). The provenance file written
  now is what it will read. Next PR.
- A private registry that needs a token (it would go to the system secret store, never the settings),
  `.npmrc`, npm version ranges, a commit hash as a git ref, a subfolder of a git repository, and
  `https://` tarball addresses as a source.
- A proxy for the npm source: Node's `fetch` ignores `HTTPS_PROXY` (checked with a bogus proxy: the request
  went out directly; only `NODE_USE_ENV_PROXY=1` makes Node use it). git keeps its own proxy settings.
- Any change to a running window (see "A running window").

## Open questions

All answered by the orchestrator on 2026-12-19: Q1 one PR in six commits; Q2 later; Q3 `https` and `ssh` only,
explicitly, with fsmonitor off and the clone in a fresh temporary folder; Q4 yes, named in the docs and
ignored by the loader; Q5, Q6, Q7 and Q9 as proposed; Q8 deferred, noted in `plans/extensions.md`.

| Id | Question | Proposal |
| --- | --- | --- |
| Q1 | First PR: all three sources plus remove, or a smaller cut? | All three: once the pipeline exists each source is one small adapter, and D77 promises the three. If a smaller PR is wanted, git goes second |
| Q2 | `dev` and `update` now or later? | Later, as above |
| Q3 | Should `git` accept `ssh` and the scp form, or `https` only? | Both: a company's private repositories are usually reached over ssh; ssh's own prompts go to the terminal |
| Q4 | Write `.dck-source.json` now, with nothing reading it yet? | Yes: it is one small file in the same rename, and `update` and a source column in `list` need it |
| Q5 | Limits: 500 files, 10 MB unpacked, 10 MB download, path 255, depth 16? | Yes; themes are small JSON files and a bigger extension can wait for a reason |
| Q6 | Must the manifest version equal the npm version? | Yes, refused otherwise |
| Q7 | `remove` without a question? | Yes, like `npm uninstall` and `code --uninstall-extension`; it only touches the app's own folder |
| Q8 | Official `@devcockpit` packages cannot use the reserved `dck` owner. Reserve an owner (for example `devcockpit`) for packages from that scope? | Not in this PR; decide when the first official extension is published |
| Q9 | Which yes words in Portuguese? | `s` and `sim`, with `y` and `yes` also accepted in both languages |

## Deviations from the approved plan

- The staging folders live in one hidden `extensions/.staging/` folder (`install-<pid>-<random>`,
  `remove-<pid>-<random>`) instead of `.install-*` and `.remove-*` beside the extensions. A non-recursive
  watch on `extensions/` then sees only the creation of `.staging` once and the rename of `<id>`, and the
  pid in the name lets a later run delete only what a dead process left.
- The port fakes are inline in the tests (each rejects with `invariant:` when a test should not reach it),
  not in `core/src/testing/fakes.ts`; `core/src/testing/tar.ts` (`tarOf`) is the one shared helper.
- git archives `HEAD^{tree}`, not `HEAD`: a commit's archive starts with a pax global header, which the
  hardened tar reader refuses; a tree's has none. Time limit 120 s instead of 60 s, for slow ssh remotes.
- A link and a special file are named apart in the `DCK-EXT-006` detail, found by the smoke test.
