# Docker section: published ports

**Status:** Done (D21, Since then).

## Goal

The side panel's Docker section shows the ports each running container publishes to the host, after the
service's name, and opens one in the browser or copies its address. Nothing new runs: the ports come from
the `docker compose ps --all --format json` the section already reads.

## Decisions (the maintainer's, 2026-12-18)

- **Source.** Each `ps` line carries `Publishers` (`{URL, TargetPort, PublishedPort, Protocol}`, one per
  binding) and the table's `Ports` text. `Publishers` is read when it is a list; otherwise the `Ports` text
  (`0.0.0.0:8080->80/tcp, [::]:8080->80/tcp`), ranges up to 64 ports.
- **What counts.** Only published ports (`PublishedPort` 1 to 65535), tcp and udp; the IPv4 and IPv6
  bindings of a port count once; ascending. A port bound to one address (127.0.0.1) keeps it; every
  interface (`0.0.0.0`, `::`) reads as `localhost`. An address that is not an IP drops the port.
- **Display.** After the name, mono and muted: `api  :8080 :8443`; udp adds `/udp`. Past three, the first
  two and `+N`, whose tooltip lists every address. A container that is not running shows none.
- **Menu.** A port is a button (tooltip: its address; label: port and service). A click or Enter opens the
  window's small menu (`tabs/tab-menu.ts`): Open in browser (`http://<address>` through the terminal
  links' path, `external.openLink`, which accepts only http and https) and Copy address (the clipboard,
  with the copied notice). udp offers only Copy. `+N` lists the hidden ports, each opening its own menu.

## Acceptance criteria

| Id | Criterion | Check |
| --- | --- | --- |
| P1 | Publishers parsed: v4/v6 merged, udp kept apart, unpublished and malformed skipped, text fallback | `compose-ports.test.ts` |
| P2 | Ports after the name, `+N` with every address in its tooltip, none while stopped | `environment-ports.test.ts`, e2e, screenshots |
| P3 | Open and Copy in the menu, only Copy for udp, the bound address kept | `environment-ports.test.ts`, e2e |
| P4 | Interface text in both catalogs | translator test |
| P5 | Nothing new runs: the only docker command is `compose ps` | e2e |
