# Lumen VPN — notes for Claude

VLESS client for Windows: Electron UI (plain HTML/CSS/JS, no bundler) over the sing-box core run as a child process.
The user writes in Russian; answer in Russian. UI strings exist in both `ru` and `en`.

## Layout
- `src/main/main.js` — app entry: window (frameless), tray, single-instance lock, IPC handlers, connect/disconnect flow, subscriptions.
- `src/main/config.js` — builds the sing-box JSON config from app state. **Format is sing-box 1.12+** (new DNS server objects, route `action`s, `default_domain_resolver`, tun `address`).
- `src/main/vless.js` — `vless://` parser and `toOutbound()`. Unsupported servers get `unsupported` = code (`transport:<t>`, `reality-nopbk`), translated in the renderer.
- `src/main/core.js` — spawns `sing-box check` then `run`, waits for Clash API, streams `/traffic`, `delay()` via API.
- `src/main/system.js` — Windows system proxy via PowerShell + WinINet refresh, `net session` admin check, elevated relaunch.
- `src/main/net-utils.js` — rule-set download/cache (`%APPDATA%/Lumen VPN/rule-sets`), subscription fetch, TCP ping. Uses Electron `net.fetch` in the app (follows system proxy).
- `src/main/store.js` — JSON state in `%APPDATA%/Lumen VPN/state.json`, defaults + migrations (old `preset: 'ru-direct'` → `global` + `ruDirect`).
- `src/i18n.js` — shared ru/en dictionaries (UMD: `require` in main, `<script>` in renderer). Main uses `src/main/lang.js` `t()`. Main may return message keys (e.g. `err.noServer`); renderer translates via `tm()`.
- `src/renderer/app.js` — whole UI, re-renders a page from state; pages: home, servers, routing, settings, logs.
- `scripts/preview/` — `index.html` + `mock.js` (fake `window.vpn`) to view the UI in a browser. Regenerate `index.html` from `src/renderer/index.html` if that changes (adjust paths, drop CSP).
- `scripts/fetch-core.js` — downloads sing-box into `core/` (gitignored). `scripts/make-icons.js` — generates PNG icons.

## Routing model (`state.routing`)
Each preset uses only its own lists (the other preset's lists stay saved but are ignored):
- `preset: 'global'` — final `proxy`; exceptions only: `directDomains` + `sets.direct`, `directProcesses`, `ruDirect` (geoip-ru + geosite-category-ru + .ru/.su/.рф). Direct sites resolve via local DNS.
- `preset: 'direct'` ("only list via VPN") — final `direct`; `proxyDomains` + `sets.proxy` and `proxyProcesses` go via VPN; DNS final is local, listed sites resolve via remote DoH.
- Both: `blockAds` switch, private/LAN IPs direct (`ip_is_private` + explicit CIDRs, first rules), `sing-box.exe` direct in TUN. There is no user block list (removed by request; store migration deletes old `blockDomains`/`sets.block`).
- Don't add `route_exclude_address` with private ranges to the TUN inbound: the TUN's own DNS address (172.19.0.x) is inside 172.16/12, and a router DNS in 192.168/16 would bypass DNS hijacking.
- `sets` — picked rule sets from **KaringX/karing-ruleset** (branch `sing`, the lists Karing uses): `geosite-<x>` → `geo/geosite/x.srs`, `geoip-<x>` → `geo/geoip/x.srs` (countries and services, e.g. `geoip-telegram`, `geoip-blocked@ru`), `acl-<X>` → `ACL4SSR/X.srs`. Names are validated by `isRuleSetName` (they become file paths); URLs from `ruleSetUrl`. geoip sets only match reliably in TUN mode (system-proxy traffic arrives as domain names). DNS rules use only non-geoip sets.
- Apps are matched with `process_path_regex` like `(?i)(^|[\\/])telegram\.exe` + end anchor, built by `processRule()` — sing-box `process_name` is case-sensitive.
- **No automatic extras**: the user explicitly rejected hidden behaviour (e.g. auto-adding Telegram.exe or Telegram IPs when a service is picked). Only what the user picked/typed is routed. Desktop messengers connect by IP, so the picker hint tells the user to also add the `geoip-` list or the app.
- Catalog of all set names: `net-utils.fetchRuleCatalog` (one GitHub API call: `repos/KaringX/karing-ruleset/git/trees/sing?recursive=1`, ~2500 names, cached 24 h in `rule-sets/catalog.json`). UI: "+ Сервис" button on list cards opens `openPicker()` in `app.js`; `POPULAR` there is the list shown before typing.

## Site availability panel (home screen)
- List in `state.checks` (`[{id, url}]`, defaults: youtube, telegram, chatgpt); results only in memory (`checkResults` in main.js), pushed to the renderer on the `check` channel.
- `runChecks()` uses a dedicated Electron session (`site-check` partition): proxy `127.0.0.1:<mixedPort>` when connected in system-proxy mode, otherwise direct (in TUN mode the tunnel captures it). So results follow the user's routing rules.
- GET with `redirect: 'manual'`, 10 s timeout, body cancelled after headers. Any HTTP answer = reachable (4xx/5xx shown as a warning). `net-utils.normalizeCheckUrl` / `checkErrorCode` (Chromium `net::ERR_*` → `timeout|dns|reset|refused|tls|proxy|offline|<raw>`), translated as `check.err.*`.
- Checks run only when the user asks (button, per-row refresh, or right after adding a site).

## Commands
- Run: `start.bat` (double-click) or `npm.cmd start`. **PowerShell script execution is disabled on this machine** → `npm` fails in PowerShell; use `npm.cmd`.
- Tests: `npm.cmd test` (node:test, `test/core.test.js`; includes a ru/en key-parity test).
- Core: `npm.cmd run fetch-core`. Installer: `npm.cmd run dist` (electron-builder; not yet built successfully here).

## Verifying changes
- Validate generated configs with `core/sing-box.exe check -c <file>`.
- End-to-end without a real server: run a local sing-box VLESS server (Reality via `sing-box generate reality-keypair`, WS with `max_early_data` 2048 + `Sec-WebSocket-Protocol`), generate a client config with `buildConfig`, run it on spare ports and `curl -x socks5h://127.0.0.1:<port>`. Use `log.level: info` to see which outbound each host used.
- Don't call `connect()` in the real app during tests — proxy mode changes the user's Windows proxy settings.
- To see the user's current settings, read `%APPDATA%/Lumen VPN/state.json` (routing + settings; don't print server links/UUIDs).

## Gotchas
- Only one app instance runs (single-instance lock). After code changes, quit the old one (tray → Выход) or new launches just focus the stale window. Before restarting it yourself, check no `sing-box.exe` is running (the user may be connected).
- In this environment, direct GitHub release downloads return 504. Use the API asset URL with `Accept: application/octet-stream` (see `fetch-core.js`). Electron was installed with `ELECTRON_SKIP_BINARY_DOWNLOAD=1`, then its zip was extracted into `node_modules/electron/dist` + `path.txt` written manually.
- Git Bash's GNU `tar` can't extract zip with `C:` paths; use `%SystemRoot%\System32\tar.exe`.
- Bash heredocs here may eat backslashes in JS/test code; use the Edit tool for strings with `\\`. In JS `String.replace`, `$` sequences in the replacement are special — use a function replacement.
- Windows has no flag emoji, so flags in server names show as letters (NL, DE).
- sing-box does not support the `xhttp` transport.

## Open items
- Installer build (`npm run dist`) not done; it was blocked in a previous session (it downloads NSIS/winCodeSign).
- Not yet tested against the user's real server or in TUN mode with admin rights.
