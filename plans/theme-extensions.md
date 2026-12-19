# Themes from extensions

**Status:** Done (D110, after D108).

## Goal

D108 (option C, chosen by the maintainer on 2026-12-19) keeps the `themes` folder beside `settings.json` as
the place of the user's own themes and lets extensions bring themes too. This plan adds the `themes`
contribution point: an installed extension declares theme files inside its own folder, the host reads them
with the same reader as the user's files, and the theme picker in Settings lists the built-in themes, the
user's and the extensions' together, each saying where it comes from. An extension's theme is read-only:
"New theme from this one" copies it into the user's folder, as it does for a built-in theme. Nothing
changes for a user with no extension installed and no theme file: the picker is pixel for pixel the same.

`dck ext install` is built in parallel by another branch; this plan is tested with extension folders
placed by hand and with fixtures, and does not depend on the installer.

## Decisions (approved by the maintainer on 2026-12-19)

- **The declaration.** `contributes.themes` is a list of 1 to 20 objects, each `{ "path": "<file>" }`:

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

  An object, not a bare string, leaves room for a later field without a new manifest version (phase 2 of
  `plans/themes.md`, a VS Code theme file, would add a `format`). Each file is a theme file as in the
  user's folder (D93), and must give its own `name` and `type`, since the manifest does not repeat them.
- **Confined paths.** `path` is relative to the extension's folder and checked by the schema in `core`
  (no I/O): 1 to 200 characters, segments joined by `/`, each segment starting with a letter or a digit and
  then letters, digits, `.`, `_` or `-` (so no `..`, no `.`, no hidden segment, no empty segment, no
  backslash, no drive letter, no leading `/`), ending in `.json`. Two entries with the same path are an
  error. The host joins the segments onto the extension's folder with `node:path`. A declaration that
  breaks a rule refuses the whole extension (`DCK-EXT-001`). The confinement is lexical: the installer
  (other branch) refuses links when it installs.
- **No content leaks.** A read or parse failure is logged with the extension id, the declared path and the
  reason (the OS code, a line and column), never the file's content. The values a theme does not use are
  not kept in its issues (only the key and the kind), so nothing of a file reaches a note, a log or the
  window. A linked file pointing at a key or at a JSON file outside the extension is left out quietly with
  a warning (test).
- **Bounds.** At most 20 themes per extension (the schema); a file over 256 KB is left out and logged, the
  limit of the user's folder; at most 100 extension themes in all, in the loader's order, the rest left out
  and logged once. A declared file that is missing, unreadable, never valid JSON with comments, or without
  a valid `name` and `type` is left out and logged (`warn`).
- **Which sources may contribute: `installed` only** (`sources: ['installed']` on the point).
  - `built-in`: the app's themes ship in the window from `packages/design`, so the first paint has them
    with no host round trip (D93); routing them through the loader would add a step and buy nothing.
  - `global`: the global source is the config directory, whose `themes/` folder is already the user's
    folder (D93). An implicit `themes` contribution would list the user's themes twice and let
    `extensions.disabled: ["dck.global"]` hide them, which D108 rules out. So the implicit folders get no
    `themes` entry, and the user's folder stays outside the loader.
  - `repository`: a theme restyles the whole cockpit, every tab and every repository at once, and the
    cockpit has no single "current repository". A cloned repository must never restyle the cockpit by
    itself (a contrast below AA is applied anyway, by D93).
- **Precedence and names.** A theme is known by its name and type (D93), and `colorTheme` stores only the
  name. The catalog takes, in order: the built-in themes, then the user's files, then the extensions' themes
  in the loader's order (installed extensions by id), each extension's in its declared order. A theme whose
  name and type are already taken is left out and named under the picker of its type. So the user's own
  file wins over an extension's: installing an extension never changes the colors of a theme the user
  picked. A name collision only drops that one theme; the extension's other themes still load.
- **Disabled extensions contribute nothing.** A mode whose theme came from an extension that is disabled or
  removed uses dck with the existing note ("No theme is named Dusk; dck is used"), live.
- **Read-only.** An extension's theme has "Copy" (New theme from this one), which writes the whole theme
  into the user's folder as `<name> copy` and makes it the mode's theme. It has no "Edit".
- **Where it runs.** The host (`shell`) finds the installed extensions with the `ExtensionFinder` port
  (`@dck/adapter-extension-files`, now a dependency of `shell`), loads them with the built-in ones and
  `extensions.disabled`, takes `contributionsFor(report, themesPoint)` and reads each declared file through
  `StateFiles` and `SettingsText` with the reader shared with the user's folder (`theme-reader.ts`, out of
  `theme-store.ts`). The window gets `ThemeFiles` (`UserThemes` plus `extensions`) on `themes:list` and
  `themes:changed`; the theme store keeps `UserThemes`, which is still only the user's folder. An extension
  theme is a `UserTheme` plus `extension: { id, name }`, its `file` being the declared path.
- **Live reload, the lighter way.** The host watches the `extensions` folder, not recursively (or the config
  directory until it exists, as the themes folder is watched), and reloads on `extensions.disabled`.
  Installing, updating and removing land as a rename into that folder, so they apply at once. An edit inside
  an installed extension applies at the next start or the next change to the folder; there are no watches
  inside extensions.
- **`dck ext list`** is left as it is: the installer branch owns its output, including a summary of
  contributions.

### How the picker shows where a theme comes from

Settings, Appearance, group Theme: the same picker per mode (D93, D95), the design system's select.

- **Order**, in each mode's list: the built-in themes of the type in the order they ship (dck first); the
  user's themes by name; the extensions' themes grouped by extension (by the extension's name, then its
  id), each group by theme name.
- **Detail**, the secondary text at the right of an option (`select-detail`), never in the closed control:
  nothing for a built-in theme; the file's name for the user's (`dusk.json`, as today); the extension's
  `name` from its manifest for an extension's (`Acme Themes`). A long detail is cut with an ellipsis at
  `size.selectDetail` (a new token, 160 px); the kit's tooltip then shows the cut text whole by itself
  (`isTruncated` reads the text, so no `data-tip-full` is needed: the visible text is the whole name).
- **Tooltip** (`data-tip` on the option; the closed control shows the chosen option's tip):

  | Origin | English | Portuguese |
  | --- | --- | --- |
  | Built-in | none | none |
  | The user's | Your theme, in themes/dusk.json | Seu tema, em themes/dusk.json |
  | An extension's | From the extension Acme Themes (acme.themes) | Da extensão Acme Themes (acme.themes) |

- **Beside the picker** while an extension's theme is in use: "Copy" only.
- **Notes under the picker:** an extension's theme in use with issues or broken after a reload uses the
  existing texts with `acme.themes/themes/dusk-dark.json` as the file; an extension's theme left out for
  its name mirrors the user file's note, with the extension added:

  | English | Portuguese |
  | --- | --- |
  | themes/dusk.json from Acme Themes is left out: a theme of its type already has the name Dusk | themes/dusk.json, da extensão Acme Themes, ficou de fora: um tema do mesmo tipo já se chama Dusk |

## Acceptance criteria

1. The `themes` point accepts 1 to 20 `{ path }` entries with confined relative `.json` paths and refuses
   absolute paths, `..`, `.`, hidden or empty segments, backslashes, drive letters, duplicates, unknown
   fields, too long paths and more than 20 entries, refusing the whole extension with `DCK-EXT-001` (core
   test `themes-point.test.ts`).
2. Only installed extensions may contribute themes: a built-in, global or repository candidate declaring
   `themes` is refused with `DCK-EXT-002` (core test); the implicit folders are given no `themes` folder
   (`main.ts`, the CLI's `ext-deps.ts` unchanged).
3. The host reads each declared file of an active extension through `StateFiles` and `SettingsText`; a
   missing, unreadable, too large, never valid or nameless file is left out and logged; past 100 themes the
   rest is left out (shell test `extension-themes.test.ts`).
4. A disabled extension contributes no theme (shell test).
5. No file content reaches a log, a note or the window: a linked file to a key or a JSON file outside the
   extension is left out with a warning holding only the extension and the path, and the issues keep no
   value (shell tests).
6. The catalog orders built-in, then the user's, then the extensions' themes; a name and type already
   taken leaves the later theme out and names it; the user's file wins over an extension's (ui test
   `theme-catalog.test.ts`).
7. The picker shows the detail and the tooltip of each origin in both languages, nothing for a built-in
   theme, and "Copy" without "Edit" for an extension's theme (ui test `theme-section.test.ts`, real app).
8. "New theme from this one" on an extension's theme writes the copy into the user's folder and never into
   the extension's (ui test, real app).
9. Adding or removing an extension folder and changing `extensions.disabled` update the picker and the
   colors live; a mode whose extension goes away falls back to dck with the note (shell tests for the
   watch and the reload, real app).
10. With no extension and no theme file the picker is identical to `main` (ui test, real app screenshots
    compared pixel by pixel).
11. Interface text in both catalogs, formal and neutral (catalog test).
12. No cost beyond noise at start and at idle (measured below).

## Tasks

- [x] T1. core: `themesPoint` (`core/src/themes/themes-point.ts`) with the path rules and the 20 limit,
  `sources: ['installed']`, registered in `CONTRIBUTION_POINTS`; `ExtensionTheme` and `ThemeFiles` in
  `theme-file.ts`, the host API typed with `ThemeFiles`; tests (AC 1, 2).
- [x] T2. shell: `theme-reader.ts` (one file read, size limit, last good version, a declared file must name
  itself) shared by the theme store and the extensions; `extension-themes.ts` (find, load with
  `extensions.disabled`, read, bounds, log, no values kept); `theme-files.ts` joining both for
  `themes:list` and `themes:changed`; `@dck/adapter-extension-files` as a dependency of `shell` with only
  its importer lines added to the lockfile; tests (AC 3, 4, 5).
- [x] T3. shell: `themes-watch.ts` generalized to `folder-watch.ts` with a name filter, the `extensions`
  folder watched with it (hidden names skipped, so the installer's `.staging` work reloads nothing until
  its final rename), the reload on `extensions.disabled`; wired in `main.ts`; tests (AC 9).
- [x] T4. ui: the catalog with the extensions' entries, the order and the taken rule; the picker's detail,
  tooltips and notes; the `size.selectDetail` token and the ellipsis in `select.css`; both catalogs; tests
  (AC 6, 7, 8, 10, 11).
- [x] T5. docs: `docs/extensions.md` (the `themes` point, its sources, the shipped table, the reload),
  `plans/themes.md`, D110 in `docs/decisions.md`.
- [x] T6. Real app QA under Xvfb, in pt-BR, on the build merged with `main` (D111): a hand-placed
  `acme.themes` extension (Dusk and Ember dark, Dusk light, and a Midnight dark that collides with the
  user's `midnight.json`), an `acme.long` extension with a long name, and `acme.forest` installed with
  `dck ext install ./fixture --yes` while the window is open. 22 of 22 checks passed: order, detail and
  tooltips, no tooltip on built-in options, Copy without Edit, the taken note, the closed picker's tip,
  disabling and enabling through `settings.json`, removing and adding a folder, the CLI install showing
  Forest live, the copy written to the user's folder only, and the long name cut with its whole text on
  hover. The picker with no extension compared with `main` at `a6381ca`: identical pixel by pixel
  (`/tmp/claude-0/s/171507044630/scratchpad/qa/themes/`).
- [x] T7. Measure start and idle against `main` (AC 12) and write the numbers here.

## Measured

`scripts/perf/measure.cjs`, 3 runs each, `main` at `4e2c18c` and this branch at `b8a44d6`, both built
from an archive copy in the same folder so the path does not weigh on the start. Medians unless named.

| Metric | main | branch |
| --- | --- | --- |
| First prompt, median (ms) | 353 | 412 |
| First prompt, fastest (ms) | 349 | 347 |
| First prompt, slowest (ms) | 413 | 444 |
| Main script starts (ms) | 46 | 50 |
| App ready (ms) | 152 | 161 |
| Page loaded (ms) | 261 | 300 |
| Key to echo, median / p95 (ms) | 3.8 / 6.4 | 4.0 / 8.1 |
| Hotkey, socket warm (ms) | 8.5 | 7.6 |
| Hotkey, CLI warm (ms) | 58.9 | 56.4 |
| Idle memory, 1 tab shown / hidden (MB) | 281 / 269 | 281 / 268 |
| Idle memory, 5 tabs shown / hidden (MB) | 279 / 279 | 279 / 280 |

App ready to page loaded per run: main 141, 116 and 109 ms; branch 153, 139 and 113 ms. The fastest
first prompts match (349 and 347 ms); the medians differ within the spread of three runs, which is wide on
this machine (main alone goes from 349 to 413 ms). Finding and
reading the extensions takes 0.25 ms with none installed and 1.66 ms with one extension of four themes
(median of a Node loop).

The first measure was not noise: the window waits for `themes:list` before it paints, and the extensions
were found only after the settings were read (first prompt 426 against 546 ms, page loaded 316 against
390 ms). The extensions are now found beside the settings and wait for them only to know which are
disabled (`b8a44d6`).

## Out of scope

- `dck ext install`, `update` and `remove`, and the contributions in `dck ext list` (the installer branch).
- Themes from a repository's `.dck/` or as an implicit global contribution (see Decisions).
- Built-in themes through the loader.
- Watching inside an installed extension's folder.
- A VS Code theme file as an extension's theme (phase 2 of `plans/themes.md`).
- Group headings inside the select's list (the kit has none; the order and the detail say the origin).
- A note naming the disabled extension of a missing theme (the generic note stays).
