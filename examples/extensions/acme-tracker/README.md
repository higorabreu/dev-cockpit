# Acme Tracker, an example extension with code

A connector for a made-up issue tracker: the open issues assigned to you, in the Work screen. It shows
everything a code extension uses: `main` and `permissions` in the manifest, a connector whose texts come
from `l10n/`, and one JavaScript file that registers the connector with the `Dck` object it is given.
[docs/extensions.md](../../../docs/extensions.md#code-extensions) is the reference.

| File | What it holds |
| --- | --- |
| `dck-extension.json` | The manifest: the connector, `main` and the one host it may reach (`connection`, the address of the account) |
| `extension.mjs` | The code: `currentUser` reads `/api/me`, `items` reads `/api/issues`, each answer mapped to the API's shapes and failure kinds |
| `l10n/en.json`, `l10n/pt-BR.json` | The connector's texts, named in the manifest as `%key%` |

The code imports nothing: an extension with dependencies bundles them into its main file. The types of
the `Dck` object and of each answer are in `packages/extension-api`.

## Try it

A fake tracker runs on this computer, on `127.0.0.1` only, and accepts the token `example-token`:

```bash
node examples/extensions/fake-tracker-service.mjs
```

It prints its address (`http://127.0.0.1:4317` by default). In another terminal, install and approve the
extension:

```bash
dck ext install ./examples/extensions/acme-tracker --approve
```

Acme Tracker now shows in Settings, Connections. Enter the address the service printed and the token
`example-token`, then open Work: its Issues tab lists three issues. To take it away:

```bash
dck ext remove acme.tracker
```
