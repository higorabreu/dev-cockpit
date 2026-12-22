# Extensions

The reference for the extension foundation (phase 0 of [plans/extensions.md](../plans/extensions.md),
decision D35 in [decisions.md](decisions.md)). It describes what the code does today and marks what is
planned.

## What an extension is today

An extension is a folder with a manifest, `dck-extension.json`, that declares what it contributes. Most
extensions are data. An **installed** extension may also bring code (`main`), which runs only after the
user approves it, in one extension host process the daemon starts when one of its connectors is first
used (D112, [Code extensions](#code-extensions)). The app reads the manifests, validates them, decides
which ones win and reports the rest.

| Shipped | Planned, not in the code |
| --- | --- |
| The manifest (version 1) and its validation | Interface contributions and a shared index (phases 4 and 5) |
| Contribution points as a mechanism, with two registered: `connectors` and `themes` | An MCP server (roadmap) |
| Four sources with precedence and shadowing | |
| The built-in extensions: `dck.built-in` (empty), `dck.github`, `dck.gitlab` and `dck.jira` | |
| Installed extensions with code, in one extension host after the user's approval (D112) | |
| Connectors from installed extensions with code, with texts from their `l10n` files | |
| The `extensions.disabled` and `extensions.registry` settings | `dck ext update` and `dck ext dev <folder>` |
| `dck ext list`, `dck ext enable`, `dck ext disable`, `dck ext approve` | More contribution points an installed extension can use (`sections` is a candidate) |
| `dck ext install` from a folder, a git address or an npm package, without running npm or git hooks, and `dck ext remove` (D77, D111) | |

## The manifest

```json
{
  "id": "acme.conventional-commits",
  "name": "Conventional commits",
  "version": "1.0.0",
  "description": "Commit message rules",
  "apiVersion": 1,
  "engines": { "dck": ">=0.3.0" },
  "contributes": {}
}
```

| Field | Required | Rule |
| --- | --- | --- |
| `id` | yes | `owner.name`: two parts joined by one dot, each starting with a lowercase letter and then lowercase letters, digits or hyphens; up to 100 characters |
| `name` | yes | Text, 1 to 100 characters |
| `version` | yes | `major.minor.patch`, with an optional pre-release suffix (`1.2.0-beta.1`) |
| `description` | no | Text, up to 300 characters |
| `apiVersion` | yes | A positive integer, equal to the manifest API version of the running app (today `1`) |
| `engines.dck` | yes | A version range the running app must satisfy (syntax below); `engines` takes no other key |
| `contributes` | no | An object keyed by contribution point id (a lowercase letter, then lowercase letters, digits or hyphens); defaults to `{}` |
| `main` | no | Only for an installed extension: the file its code starts from, a `.js`, `.mjs` or `.cjs` path inside the folder (`/` between folders; no `..`, root, drive or backslash), which the package must hold. See [Code extensions](#code-extensions) |
| `permissions` | no | Only with `main`: `{ "network": [...] }`, the hosts its code may reach. `connection` stands for the address the user enters for its account; any other entry is a host name |

The owner `dck` is reserved for what ships with the app: an installed extension whose `id` starts with
`dck.` is refused (`DCK-EXT-001`), so it cannot replace the built-in extension.

The manifest is strict: a field that is not in this table is an error, not ignored. The fields `run` and
`activationEvents` are refused with their own error (`DCK-EXT-002`): the host activates an extension when
one of its connectors is first used, so no trigger needs declaring. `main` from any source but
`installed` is `DCK-EXT-002` too, and `permissions` without `main` is `DCK-EXT-001`.

### `apiVersion` and `engines.dck`

`apiVersion` is the version of the manifest format. It must be exactly the one the app supports
(`EXTENSION_API_VERSION`, today `1`); there is no range.

`engines.dck` is a range over the app version:

- A comparator is an optional operator (`>=`, `<=`, `>`, `<`, `=`) followed by `major.minor.patch`. With no
  operator it means `=`.
- Several comparators separated by spaces must all hold: `>=0.3.0 <1.0.0`.
- Nothing else is supported: no `^`, `~`, `||`, `x` or `*`, no partial version (`>=0.3`) and no pre-release
  suffix inside the range.
- A pre-release suffix on the app version is ignored when comparing, so the app `0.3.0-beta` counts as
  `0.3.0`.

## Contribution points

A contribution point is a named place an extension can contribute to: an id plus a schema for what an
extension declares under that id in `contributes`. The loader validates each declaration with the schema of
its point and hands the valid ones to whoever consumes the point, from the lowest to the highest
precedence.

A point can also limit the sources whose extensions may contribute to it. A declaration from another
source refuses the whole extension (`DCK-EXT-002`), with the point and the allowed sources in the detail.

Two points are registered: `connectors` and `themes`. Any other key in `contributes` is refused as unknown;
`sections` is a candidate.

### `connectors`

A connector brings the developer's work from a service (GitHub, GitLab and Jira Cloud ship with the app)
into the Work screen. A connector needs code: **a built-in extension or an installed extension with
`main` may declare one**. A connector from a global or repository extension, or from an installed one
without `main`, is refused with `DCK-EXT-002`. An installed connector may not take the id of a built-in
one, even while that one is disabled.

`contributes.connectors` is a list of 1 to 4 connectors:

```json
{
  "id": "gitlab",
  "name": "GitLab",
  "connection": {
    "address": { "placeholder": "https://gitlab.example.com" },
    "token": { "label": "connections.gitlab.token", "hint": "connections.gitlab.token.hint" }
  },
  "views": [
    {
      "id": "review",
      "kind": "mergeRequest",
      "title": "views.review",
      "description": "views.review.description",
      "empty": "views.empty.review",
      "badge": "review"
    },
    {
      "id": "mine",
      "kind": "mergeRequest",
      "title": "views.mine",
      "description": "views.mine.description",
      "empty": "views.empty.mine",
      "badge": "attention"
    }
  ]
}
```

| Field | Rule |
| --- | --- |
| `id` | A lowercase letter, then up to 31 lowercase letters, digits or hyphens. It names the settings entry `connections.<id>` and the keyring key `<id>.token` (`ext.<extension id>.<id>.token` for an installed connector) |
| `name` | The product name, 1 to 60 characters, the same in every language |
| `ciTerm` | Optional: the service's word for the CI state of a merge request, `pipeline` (the default) or `checks`; the Work rows say "Pipeline failed" or "Checks failed" |
| `connection.address` | Always asked; `placeholder` is shown in the empty field |
| `connection.email` | Optional; when present the account e-mail is asked too, with its `placeholder` |
| `connection.token` | Always asked; `label` and `hint` are keys of the text catalogs; `permissions`, optional, is a list of 1 to 6 keys shown under a "Permissions" disclosure below the hint |
| `views` | 1 to 8 views. `id` is unique across connectors; `kind` is `mergeRequest` or `issue`; `title`, `description` and `empty` are catalog keys (the tab's name, its tooltip saying what the list holds, and the text of an empty list); `badge`, optional, is what the view counts toward the dot on the Work button: `review` every item, `attention` only the merge requests whose CI failed or whose open discussion changed since the user last saw the tab |
| `issueLink` | Optional, only with an `issue` view: the web page of an issue. `path` goes after the root of the account address's host, starts with one `/` and has `{key}` once, for at most 100 characters; `tip` is the catalog key of the text that offers to open it, with `{key}`. The Git section links a branch named after an issue of the user's tasks to that page |

Jira declares the e-mail too, a view of the other kind and the page of an issue:

```json
{
  "id": "jira",
  "name": "Jira",
  "connection": {
    "address": { "placeholder": "https://acme.atlassian.net" },
    "email": { "placeholder": "ana@example.com" },
    "token": { "label": "connections.jira.token", "hint": "connections.jira.token.hint" }
  },
  "views": [
    {
      "id": "tasks",
      "kind": "issue",
      "title": "views.tasks",
      "description": "views.tasks.description",
      "empty": "views.empty.tasks"
    }
  ],
  "issueLink": { "path": "/browse/{key}", "tip": "connections.jira.ticketTip" }
}
```

GitHub declares the same two lists as GitLab under view ids of its own, since a view id names one view
across the product. Its address may be left empty, which means github.com:

```json
{
  "id": "github",
  "name": "GitHub",
  "ciTerm": "checks",
  "connection": {
    "address": { "placeholder": "https://github.com" },
    "token": {
      "label": "connections.github.token",
      "hint": "connections.github.token.hint",
      "permissions": [
        "connections.github.permission.pulls",
        "connections.github.permission.statuses",
        "connections.github.permission.metadata",
        "connections.github.permission.classic"
      ]
    }
  },
  "views": [
    {
      "id": "github-review",
      "kind": "mergeRequest",
      "title": "views.review",
      "description": "views.github.review.description",
      "empty": "views.empty.github.review",
      "badge": "review"
    },
    {
      "id": "github-mine",
      "kind": "mergeRequest",
      "title": "views.mine",
      "description": "views.github.mine.description",
      "empty": "views.empty.github.mine",
      "badge": "attention"
    }
  ]
}
```

The Work button shows a dot while the connected views that declare a `badge` count anything, whatever
service they come from; the screen reader hears the total ("Work, 4 items waiting").

Every text of a built-in connector is a key of the text catalogs (`core/src/i18n`), checked when the
declaration is read, so a connector is translated like the rest of the interface. An installed connector
may use those keys or its own texts: a `%key%` is read from the extension's `l10n/en.json` and, when the
language is Portuguese, from `l10n/pt-BR.json`, falling back to English (`package.nls.json` style). A
missing `l10n/en.json`, a key it does not hold or a text with a control character refuses the extension
(`DCK-EXT-001`). The declaration is strict: an unknown field is an error.

A connector or view id that an extension loaded before already uses refuses the later extension
(`DCK-EXT-001`, with the id and its owner in the detail), so a view id always names one view. A built-in
extension and one with `main` keep their ids while disabled, so the window and the daemon always name the
same extension for a connector and a token typed for one never reaches another's code. A code extension
that waits for approval takes no id, so installing one never takes a connector away from an approved one.

A built-in connector is one entry of the connector registry (`packages/connectors`, D109): its declaration
and extension, the rules and error codes of its address (and e-mail), its client, which list each view
shows and its cache file. The window, the daemon and `dck ext` derive everything from that list, so a
declaration never comes without its code. What a connector has in the product:

| Where | What |
| --- | --- |
| Settings, Connections | One section per enabled connector, with the fields it declares; the ones with an account come first |
| `settings.json` | `connections.<id>` with `url` and, when declared, `email` (the token never) |
| System keyring | `<id>.token`, prefixed with the profile in development (`dev:gitlab.token`); `ext.<extension id>.<id>.token` for an installed connector |
| Daemon | One views service and one cache file per connector; an installed connector's calls go to the extension host |
| Work screen | One tab per view, only while the connector's account is connected, grouped under the connector's `name` in the declared order |

### `themes`

An installed extension can bring color themes (D110, after D108). They join the built-in themes and the
user's own files of the `themes` folder beside `settings.json`, which stays as it is (D93): the theme picker
in Settings lists all of them.

`contributes.themes` is a list of 1 to 20 entries, each the path of one theme file inside the extension's
folder:

```json
{
  "id": "acme.themes",
  "name": "Acme Themes",
  "version": "1.0.0",
  "apiVersion": 1,
  "engines": { "dck": ">=0.18.0" },
  "contributes": {
    "themes": [{ "path": "themes/dusk-dark.json" }, { "path": "themes/dusk-light.json" }]
  }
}
```

| Field | Rule |
| --- | --- |
| `path` | Relative to the extension's folder, `/` between folders, up to 200 characters, ending in `.json`. Each folder or file name starts with a letter or a digit and then has letters, digits, `.`, `_` or `-`, so a path cannot leave the folder (`..`), name a hidden file or start at the root. The same path twice is an error |

Each file is a theme file in the format of the user's folder ([plans/themes.md](../plans/themes.md): JSON with
comments, `name`, `type`, `colors`, `terminal`, `syntax`), with one difference: it must give its own `name`
and `type`, since the manifest does not repeat them. A declaration that breaks a rule refuses the whole
extension (`DCK-EXT-001`).

**Only installed extensions may declare themes**; any other source is refused with `DCK-EXT-002`:

- The built-in themes ship inside the window, so the first paint has them.
- The global folder is the config directory, whose `themes` folder already holds the user's own themes;
  they stay outside the loader, so disabling `dck.global` could never hide them.
- A repository's `.dck/` may not: a theme restyles the whole cockpit, every tab and every repository, and
  a cloned repository must never do that by itself.

The app reads each declared file of an enabled extension when it starts. A file over 256 KB, missing, not
valid JSON with comments or without a valid `name` and `type` is left out and logged with its extension
and path, never with its content. At most 100 themes from extensions are read in all, in the order below.

A theme is known by its name and type, and the first one to take them keeps them: the built-in themes,
then the user's files, then the extensions' themes by extension id, each in its declared order. A theme
whose name and type are taken is left out and named under the picker of its type. So the user's own file
always wins over an extension's, and installing an extension never changes a theme the user picked.

An extension's theme is read-only. Its option in the picker shows the extension's name at the right and,
in its tooltip, "From the extension Acme Themes (acme.themes)". Beside the picker it has Copy (New theme
from this one), which writes the whole theme into the user's `themes` folder as `<name> copy`, and no Edit:
the app never writes into an extension's folder.

The themes follow the extensions as they change: the app watches the extensions folder (or the config
directory until that folder exists) and `extensions.disabled`, so installing, updating, removing,
disabling or enabling an extension updates the picker and, when its theme is in use, the colors. A mode
whose theme came from an extension that is gone or disabled uses dck and says so. An edit inside an
installed extension's folder applies at the next start or the next change to the extensions folder.

## Sources and precedence

An extension comes from one of four sources, from the lowest to the highest precedence:

| Source | Where it comes from |
| --- | --- |
| `built-in` | Shipped with the app |
| `installed` | A subfolder of `<config directory>/extensions/` that holds a `dck-extension.json` |
| `global` | The user's own files in the app's config directory |
| `repository` | The `.dck/` folder at the root of the current repository (the folder that holds `.git`), or of the current directory outside a repository |

The config directory is `~/.config/dev-cockpit` on Linux (or under `XDG_CONFIG_HOME`),
`~/Library/Application Support/Dev Cockpit` on macOS and `%APPDATA%\\Dev Cockpit` on Windows. The window and
the CLI use the same folder; `DCK_CONFIG_DIR` overrides it.

When the same `id` comes from more than one source, the highest source wins and the others are
**shadowed**: they contribute nothing and are listed with the source that replaced them. Two extensions with
the same `id` in the same source are an error: the first by location is kept and the other is refused
(`DCK-EXT-001`).

In the extensions folder a subfolder without a manifest is skipped, so is a hidden one (its name starts
with a dot, like the `.staging` folder an install uses), and a linked folder counts as a folder.
A manifest that cannot be read or is not valid JSON is still listed, as refused.

### The built-in extensions

The app ships its extensions as data, and each takes the version of the running app and goes through the
same loader as an installed extension: it can be disabled or refused by the same rules.

| Id | Contributes |
| --- | --- |
| `dck.built-in` | Nothing yet |
| `dck.github` | The GitHub connector (github.com or GitHub Enterprise Server): pull requests waiting for your review and the ones you opened |
| `dck.gitlab` | The GitLab connector: merge requests waiting for your review and the ones you opened |
| `dck.jira` | The Jira Cloud connector: the open issues assigned to you, read only, in the Tasks tab |

### Implicit extensions

The global folder and a repository's `.dck/` have no manifest. Each is treated as one implicit extension,
`dck.global` and `dck.repository`, whose `contributes` lists the contribution points it has a folder for
(for example `.dck/standards/` for `standards`). A folder that holds nothing this version knows is not
listed. `connectors` has no folder, because a connector needs code, and neither has `themes`, which only
installed extensions bring, so **neither shows up today**.

## Disabling an extension

The setting `extensions.disabled` in `settings.json` is a list of extension ids, empty by default. A
disabled extension is still loaded and listed, and contributes nothing. An entry that is not a valid id is
dropped when the settings are read, and the list holds up to 200 ids.

```json
{ "extensions": { "disabled": ["dck.gitlab"] } }
```

`dck ext disable <id>` adds an id to the list and `dck ext enable <id>` takes it out. Both change only
that list in `settings.json` and keep the rest of its text, comments included; the id must be one `dck ext list`
shows, or one already in the list (so an extension that was removed can still be enabled). A file that is
not valid JSON (comments and trailing commas are fine) is left as it is and the command fails with 1. A
running window watches the file and applies the new list at once, as it does with any field saved by hand
(D65).

Disabling a connector hides its section in Connections and its tabs in the Work screen, and stops its views
in the daemon. Its address and its token stay where they are, so enabling it again finds the account still
connected. A disabled built-in connector is listed at the end of Settings, Connections, as a row with an
Enable button, which takes its extension out of `extensions.disabled` through the settings model, with no
restart. Disabling has no button: it stays in the CLI.

```
$ dck ext disable dck.gitlab
dck.gitlab disabled
$ dck ext enable dck.gitlab
dck.gitlab enabled
```

A disabled extension still shadows a lower source with the same `id`.

## Installing and removing

`dck ext install <source>` copies an extension into `<config directory>/extensions/<id>/`, and
`dck ext remove <id>` takes it out. Nothing from the package runs: no npm, no lifecycle script, no git hook,
no checkout. What is installed is data, written without an executable mode.

### Sources

The shape of the argument says what it is:

| Source | Written as | Read how |
| --- | --- | --- |
| Folder | A path: it starts with `.`, `/`, `~` or a drive letter (`./nord`, `~/src/nord`, `C:\src\nord`); a bare word is never a folder | Read as it is, links never followed; a `.git` folder at its root is left out |
| git | `https://host/path` or `ssh://user@host/path` or `user@host:path`, with an optional `#branch` or `#tag` | Cloned shallow, with nothing checked out, into a temporary folder removed in every case; the commit's tree is read as a tar archive |
| npm | `name`, `@scope/name`, with an optional `@1.2.0` or `@dist-tag` (`latest` by default) | The registry's abbreviated metadata, then the tarball, checked against its SHA-512 before it is opened |

A git address may only use `https` or `ssh`: plain `http`, `git://`, `file://` and `ext::` are refused by
the CLI and again by git (`-c protocol.allow=never` with only `https` and `ssh` allowed); a local path is
read as a folder, never cloned.
Hooks, templates and fsmonitor are off for the clone. An address with a password, or an `https` address
with a user, is refused, so no secret reaches the source record. git uses the user's own ssh keys and
credential helpers. A missing git is `DCK-GIT-005`.

An npm package is read from the registry in the `extensions.registry` setting, `https://registry.npmjs.org`
by default (an `https` address, or `http` on the local machine, with no user, query or fragment; an invalid
value goes back to the default). The setting has no row in the settings screen, like `extensions.disabled`:
it is edited in `settings.json`. A package with `dependencies`, `optionalDependencies` or
`bundleDependencies` is refused before the download (`DCK-EXT-002`); the tarball address must be `https`
(or `http` on the local machine) and carry a `sha512-` integrity (`DCK-EXT-007`); the first folder of the
tarball (`package/`) is dropped; and the manifest's `version` must equal the npm version (`DCK-EXT-001`). A registry that needs a token is not
supported yet. Node's `fetch` does not use `HTTPS_PROXY`, so the npm source does not go through a proxy;
git keeps its own proxy settings.

### What makes a package unsafe

Every source goes through the same checks before anything is written, and any of them refuses the whole
package with `DCK-EXT-006`:

- a link (symbolic or hard), a device or a pipe;
- an absolute path, a `..` or `.` segment, a backslash, a character Windows forbids (`<>:"|?*`), a control
  character, a name ending in a dot or a space, or a Windows device name (`CON`, `NUL`, `COM1`, ...);
- two paths that differ only in case or Unicode normalization;
- more than 500 files, 10 MB in all, 16 nested folders or 255 characters in one path; an npm download over
  10 MB or a tar archive over 12 MB;
- a file named `.dck-source.json`, which the install writes itself;
- in a tar archive: an entry type other than a file, a folder or a pax `path`/`size` record (GNU long names,
  pax global headers, links and devices are refused), a bad header checksum, an impossible size, or an
  archive that is truncated or does not end where it should.

Then the manifest goes through the same loader as `dck ext list`, with the extensions already found, so an
install is refused exactly as the listing would refuse it: the `dck` owner, an unknown contribution point, a
connector without `main`, a `main` the package does not hold, an incompatible version or a view id already
used. An npm package with dependencies is refused with a detail that says to bundle them into the main
file.

### The summary and the question

```
$ dck ext install ./nord
acme.nord 1.3.0  Nord
  Nord colors
  From  folder /home/ana/src/nord
  Adds  nothing
  Into  /home/ana/.config/dev-cockpit/extensions/acme.nord
  Upgrade from 1.2.0
Replace acme.nord 1.2.0 with 1.3.0? [y/N] y
acme.nord 1.3.0 installed
```

"Adds" names each contribution point with its number of entries, as the last column of `dck ext list`
does. Over an installed copy of the same id, the summary says "Reinstall of the same version",
"Upgrade from 1.2.0" or "Downgrade from 1.4.0" and the question changes to match. `y`, `yes`, `s` and `sim`
answer yes in both languages; anything else, an empty line or Ctrl+C writes nothing and exits with 1.
`--yes` (or `-y`) installs without asking; without a terminal on stdin and without `--yes`, nothing is
written and the command exits with 64. A disabled extension stays disabled after a reinstall, and the last
line says so. A git source shows `git <address> <ref> at <commit>` and an npm source
`npm <name>@<version> (<registry host>)`. An extension with code is covered in
[Approving code](#approving-code): its summary adds the permissions, and its question asks to allow it to
run code.

### On disk

The files are written into `extensions/.staging/install-<pid>-<random>`, then the current copy, if any, is
renamed to `.staging/remove-<pid>-<random>`, the staged folder is renamed to `extensions/<id>`, and the old
copy is deleted inside `.staging`. A failure before the last rename puts the old copy back, so the folder
always holds the old or the new extension, never half of one. Every install, upgrade and removal changes
the extensions folder itself with one rename of `<id>` as its last step, so a non-recursive watch on that
folder sees each one. Two installs at once use their own staging folders; the final rename is the only step
they share. A staging folder left by a process that is gone is deleted by the next install or remove.

Beside the manifest, the install writes `.dck-source.json`: where the extension came from (`kind`
`folder` with its `path`; `git` with `url`, `ref` and `commit`; `npm` with `name`, `version`,
`integrity` and `registry`). The loader and `dck ext list` ignore it; a later `dck ext update` will read it.

### Removing

`dck ext remove <id>` renames the extension's folder into `.staging` and deletes it there, without a
question, like `npm uninstall`. It also deletes the extension's approval and the keyring token of each of
its connectors. It also takes the folder name of an installed extension the loader refused,
so a broken one can be removed. A built-in id is a usage error that points to `dck ext disable`, and so is
an id no installed extension has. `extensions.disabled` is left as it is, so an id there can still be
enabled later.

```
$ dck ext remove acme.nord
acme.nord removed
```

### Exit codes

0 installed or removed; 1 declined, refused (`DCK-EXT-001` to `004`, `006`, `007`) or not written
(`DCK-EXT-008`); 64 a usage error; 69 the source could not be reached (`DCK-EXT-005`, `DCK-GIT-005`).
A running window picks up an installed, upgraded or removed extension's themes and connectors at once
(D110, D112); `install`, `approve` and `remove` also tell a running daemon to read the extensions again.

## What is refused

A refused extension is never half-loaded: it contributes nothing, the others still load, and it is
reported with its location, an error code and a detail.

| Code | Message | When |
| --- | --- | --- |
| `DCK-EXT-001` | Invalid extension manifest | The manifest is not a JSON object; an installed extension uses the reserved `dck` owner; a field is missing, has the wrong shape or is not known (up to three problems are named, each with its field); a declaration does not fit the schema of its contribution point; the same `id` twice in one source |
| `DCK-EXT-002` | Extension feature not supported by this version | The manifest has `run` or `activationEvents`; `main` outside an installed extension; `contributes` names a contribution point this version does not know; it contributes to a point its source may not contribute to (a connector outside a built-in extension or an installed one with `main`, themes outside an installed one); an npm package declares dependencies |
| `DCK-EXT-003` | Extension not compatible with this version | `apiVersion` differs from the supported one; the app version is outside `engines.dck` |
| `DCK-EXT-004` | Extension source not found | The folder does not exist or is not a folder; the package, version or tag is not in the registry; the package has no `dck-extension.json` |
| `DCK-EXT-005` | Could not fetch the extension | The registry did not answer or answered with an error other than 404; git could not clone (network, authentication, unknown branch or tag), with git's last line in the detail |
| `DCK-EXT-006` | Unsafe extension package | Any rule of "What makes a package unsafe"; a malformed archive |
| `DCK-EXT-007` | Extension package failed its integrity check | No `sha512-` integrity or an insecure tarball address in the registry; the downloaded tarball does not match its integrity |
| `DCK-EXT-008` | Could not write the extensions folder | Staging, renaming or removing failed (the detail has the operating system's code); the old copy stays in place |

An installed connector's account and views can also show these, under the connector's name:

| Code | Message | When |
| --- | --- | --- |
| `DCK-EXT-009` | Extension could not start | Its code is missing or threw while activating, or the host could not start |
| `DCK-EXT-010` | Extension host stopped after repeated failures | The host crashed for the fourth time in 5 minutes; the next `dck ext install`, `approve` or `remove`, or a restart, tries again |
| `DCK-EXT-011` | Extension call timed out | A call passed its deadline; the host cancels it |
| `DCK-EXT-012` | Invalid data from an extension | Its code threw, or answered something that is not what the API says |
| `DCK-EXT-013` | Request outside the extension's declared permissions | Its code asked for a host its `permissions` do not name; the request is not sent and the call fails |
| `DCK-CON-001` to `007` | The service rejected the token; denied access; address not found; rate limit reached; is not responding; unexpected response; invalid address | The failure kind its code returned (`unauthorized`, `forbidden`, `notFound`, `rateLimited`, `unavailable`, `invalidResponse`, `invalidAddress`) |
| `DCK-CON-008` | Invalid account e-mail | The e-mail of a connector that asks one is not an e-mail |

## `dck ext list`

Prints what was found, one row per extension: id, version, source, state (`active`, `disabled`, or
`needs approval` for an extension with code the user has not approved as it is) and, for an active,
waiting or disabled extension, what it contributes (each point with its number of entries). The rows go from the lowest to
the highest source, then the shadowed copies with the source that replaced them and their location, then
the refused ones with their location, source and reason. The labels and the error message follow the
system language; the detail after the message is always in English.

```
$ dck ext list
dck.built-in  0.3.0  built-in   active
dck.github    0.3.0  built-in   active    connectors (1)
dck.gitlab    0.3.0  built-in   active    connectors (1)
dck.jira      0.3.0  built-in   active    connectors (1)
acme.commits  1.0.0  installed  active
acme.reviews  0.4.1  installed  disabled

Rejected:
  /home/ana/.config/dev-cockpit/extensions/acme.old      installed  Extension not compatible with this version: acme.old needs dck <0.2.0, this is 0.3.0
  /home/ana/.config/dev-cockpit/extensions/acme.runner   installed  Extension feature not supported by this version: this version does not support: run
  /home/ana/.config/dev-cockpit/extensions/acme.tracker  installed  Extension feature not supported by this version: acme.tracker contributes connectors, which needs code of its own (main)
  /home/ana/.config/dev-cockpit/extensions/broken        installed  Invalid extension manifest: the manifest must be a JSON object
```

A shadowed copy is one more row, with the source that replaced it and its own location. No pair of today's
sources can repeat an `id` (the built-in and implicit ids are reserved), so this row only shows the format:

```
acme.commits  0.9.0  built-in  shadowed by installed  built-in
```

Control characters in a manifest or in a folder name are printed as `?`.

With nothing installed, only the built-in extensions show:

```
$ dck ext list
dck.built-in  0.3.0  built-in  active
dck.github    0.3.0  built-in  active  connectors (1)
dck.gitlab    0.3.0  built-in  active  connectors (1)
dck.jira      0.3.0  built-in  active  connectors (1)
```

The command reads files and never talks to the daemon. It exits with 0 even when an extension is refused,
because the listing is a report; an unknown subcommand prints
`Usage: dck ext list | install <folder|git address|npm package> [--yes] [--approve] | approve <id> [--yes] | remove <id> | enable <id> | disable <id>`
and exits with 64, and so does `enable` or `disable`
with an id no extension has.

## Code extensions

An installed extension with `main` runs code (D112). Its code is a JavaScript module whose `activate`
receives the `Dck` object (the types are in `@dck/extension-api`) and registers the connectors the manifest
declares. It imports nothing from the app at run time, so an extension with dependencies bundles them into
its main file. The repository's example is [examples/extensions/acme-tracker](../examples/extensions/acme-tracker).

```json
{
  "id": "acme.tracker",
  "name": "Acme Tracker",
  "version": "1.0.0",
  "apiVersion": 1,
  "engines": { "dck": ">=0.18.0" },
  "main": "extension.mjs",
  "permissions": { "network": ["connection"] },
  "contributes": { "connectors": [{ "id": "acme-tracker", "name": "Acme Tracker" }] }
}
```

(The connector is cut short here; the example holds the whole declaration.)

- **Where it runs.** All code extensions share one extension host, a separate process the daemon starts
  the first time one of their connectors is used, with the environment cut to what it needs (no tokens of
  the daemon's own), and stops after 10 minutes without a call. With no approved code extension, or none
  used yet, no host runs. A host that crashes starts again on the next call, and stays stopped after the
  fourth crash in 5 minutes (`DCK-EXT-010`).
- **What it can reach.** Only through `dck.http`, and only the hosts its `permissions.network` names:
  `connection` is the address of the account the call runs for. A request elsewhere is not sent and fails
  the call (`DCK-EXT-013`). The token reaches its code only as the call's `account.token`, read from the
  keyring for each call.
- **What it shows.** Its connectors join Settings, Connections and the Work screen like the built-in ones,
  under their own names; their accounts live in `settings.json` and the keyring as any connector's.

### Approving code

Code from an extension never runs until the user approves it. The approval is kept in
`extension-approvals.json` beside `settings.json`, per extension, with the version, the permissions and
where it came from. An update keeps its approval while it asks for nothing more: a new host, code where
there was none or another source asks again, and until then the extension `needs approval` and its
connectors are not listed.

```
$ dck ext install ./acme-tracker --yes
acme.tracker 1.0.0  Acme Tracker
  An example connector with code: the open Acme Tracker issues assigned to you
  From         folder /home/ana/src/acme-tracker
  Adds         connectors (1)
  Into         /home/ana/.config/dev-cockpit/extensions/acme.tracker
  Permissions  Runs code on this computer with your user's rights
               Connects to the address you enter for its account
acme.tracker 1.0.0 installed
acme.tracker does not run until it is approved. Approve it with dck ext approve acme.tracker.
$ dck ext approve acme.tracker
acme.tracker 1.0.0  Acme Tracker
  Permissions  Runs code on this computer with your user's rights
               Connects to the address you enter for its account
Allow acme.tracker to run code? [y/N] y
acme.tracker approved
```

On a terminal, the install question itself asks to allow the code ("Install acme.tracker 1.0.0 and allow
it to run code?") and a yes approves it. `--yes` alone installs without approving; `--approve` installs
and approves without asking. `dck ext approve <id>` asks on a terminal and takes `--yes` elsewhere; when
an update asks for more, it lists what is new under "New since the last approval:". An extension without
code needs no approval.

The window and the daemon read the extensions folder and the approvals file again when either changes, so
an install, an approval or a removal shows in a running cockpit at once.

