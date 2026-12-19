# Extensions

The reference for the extension foundation (phase 0 of [plans/extensions.md](../plans/extensions.md),
decision D35 in [decisions.md](decisions.md)). It describes what the code does today and marks what is
planned.

## What an extension is today

An extension is a folder with a manifest, `dck-extension.json`, that declares what it contributes. It is
data: **no code from an extension is loaded or run**, and a manifest that asks for code is refused. The
app reads the manifests, validates them, decides which ones win and reports the rest.

| Shipped | Planned, not in the code |
| --- | --- |
| The manifest (version 1) and its validation | Extensions with code in a dedicated host process (phase 3) |
| Contribution points as a mechanism, with two registered: `connectors` and `themes` | Connectors from installed extensions (phase 3) |
| Four sources with precedence and shadowing | Interface contributions and a shared index (phases 4 and 5) |
| The built-in extensions: `dck.built-in` (empty), `dck.github`, `dck.gitlab` and `dck.jira` | |
| The `extensions.disabled` setting | `dck ext install` from a folder, a git URL or an npm package, without running npm (D77) |
| `dck ext list`, `dck ext enable`, `dck ext disable` | |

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

The owner `dck` is reserved for what ships with the app: an installed extension whose `id` starts with
`dck.` is refused (`DCK-EXT-001`), so it cannot replace the built-in extension.

The manifest is strict: a field that is not in this table is an error, not ignored. The fields `run`,
`main`, `permissions` and `activationEvents` are refused with their own error (`DCK-EXT-002`), because they
would need code.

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

A connector brings the developer's work from a service (GitHub, GitLab and Jira Cloud today) into the Work
screen.
Its code still ships with the app, because extensions cannot run code yet: **only built-in extensions may
declare a connector**, and a connector from an installed, global or repository extension is refused with
`DCK-EXT-002` until the extension host exists (phase 3). The contract below is internal until then; the
second and third connectors, Jira and GitHub, fitted it without a change.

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
| `id` | A lowercase letter, then up to 31 lowercase letters, digits or hyphens. It names the settings entry `connections.<id>` and the keyring key `<id>.token` |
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

Every text is a key of the text catalogs (`core/src/i18n`), checked when the declaration is read, so a
connector is translated like the rest of the interface. The declaration is strict: an unknown field is an
error.

A connector or view id that an extension loaded before already uses refuses the later extension
(`DCK-EXT-001`, with the id and its owner in the detail), so a view id always names one view.

A built-in connector is one entry of the connector registry (`packages/connectors`, D109): its declaration
and extension, the rules and error codes of its address (and e-mail), its client, which list each view
shows and its cache file. The window, the daemon and `dck ext` derive everything from that list, so a
declaration never comes without its code. What a connector has in the product:

| Where | What |
| --- | --- |
| Settings, Connections | One section per enabled connector, with the fields it declares; the ones with an account come first |
| `settings.json` | `connections.<id>` with `url` and, when declared, `email` (the token never) |
| System keyring | `<id>.token`, prefixed with the profile in development (`dev:gitlab.token`) |
| Daemon | One views service and one cache file per connector |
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

In the extensions folder a subfolder without a manifest is skipped, and a linked folder counts as a folder.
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
listed. `connectors` has no folder, because a connector only comes built in, and neither has `themes`,
which only installed extensions bring, so **neither shows up today**.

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

## What is refused

A refused extension is never half-loaded: it contributes nothing, the others still load, and it is
reported with its location, an error code and a detail.

| Code | Message | When |
| --- | --- | --- |
| `DCK-EXT-001` | Invalid extension manifest | The manifest is not a JSON object; an installed extension uses the reserved `dck` owner; a field is missing, has the wrong shape or is not known (up to three problems are named, each with its field); a declaration does not fit the schema of its contribution point; the same `id` twice in one source |
| `DCK-EXT-002` | Extension feature not supported by this version | The manifest has `run`, `main`, `permissions` or `activationEvents`; `contributes` names a contribution point this version does not know; it contributes to a point its source may not contribute to (a connector outside a built-in extension, themes outside an installed one) |
| `DCK-EXT-003` | Extension not compatible with this version | `apiVersion` differs from the supported one; the app version is outside `engines.dck` |

## `dck ext list`

Prints what was found, one row per extension: id, version, source and state. The rows go from the lowest to
the highest source, then the shadowed copies with the source that replaced them and their location, then
the refused ones with their location, source and reason. The labels and the error message follow the
system language; the detail after the message is always in English.

```
$ dck ext list
dck.built-in  0.3.0  built-in   active
dck.github    0.3.0  built-in   active
dck.gitlab    0.3.0  built-in   active
dck.jira      0.3.0  built-in   active
acme.commits  1.0.0  installed  active
acme.reviews  0.4.1  installed  disabled

Rejected:
  /home/ana/.config/dev-cockpit/extensions/acme.old      installed  Extension not compatible with this version: acme.old needs dck <0.2.0, this is 0.3.0
  /home/ana/.config/dev-cockpit/extensions/acme.runner   installed  Extension feature not supported by this version: this version cannot run code: main
  /home/ana/.config/dev-cockpit/extensions/acme.tracker  installed  Extension feature not supported by this version: acme.tracker contributes connectors, which only built-in extensions can do in this version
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
dck.github    0.3.0  built-in  active
dck.gitlab    0.3.0  built-in  active
dck.jira      0.3.0  built-in  active
```

The command reads files and never talks to the daemon. It exits with 0 even when an extension is refused,
because the listing is a report; an unknown subcommand prints
`Usage: dck ext list | enable <id> | disable <id>` and exits with 64, and so does `enable` or `disable`
with an id no extension has.
