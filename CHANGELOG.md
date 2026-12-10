# Changelog

All notable changes to **AetherCore** are documented in this file.

## [Unreleased]

### Security, Reliability & UI Hardening

- **Step-4 Entry Never Blocks (v13):** v12's port-conflict fix never reached users live: `web/index.html` still referenced every script as `?v=1.5.6`, unchanged since v4, so browsers kept serving the cached pre-v12 `wizard.js` and the 3 → 4 hard block stayed. The cache-buster is now `?v=1.5.7` and must move on every script change. v12 also only exempted protocol-port conflicts — the same deadlock applied to every other error whose fix lives on an earlier step (the LE/ACME "fill in a domain" error is only fixable in Step 1, Naive-under-self-signed in Step 2, Argo fixed-tunnel in Step 3), yet those blocked 3 → 4 while 1 → 2 and 2 → 3 never ran the gate at all. Entering Step 4 now never hard-blocks on any validation error: it only warns (first error + count) and lets the user in to fix things. Step 5 / generation still hard-blocks on the full error list. The rail "立即生成部署配置" button also gave no visible feedback on a second click while already on Step 5 — it now toasts "部署配置已生成" / "部署配置已重新生成".
- **Ops-Command Lists Complete & Uninstall Now Thorough (v13):** the Step-5 "部署后常用运维命令" card listed only 6 commands and in a different order from the README — it now lists all 9 in the same order as the README (`status`, `nodes`, `sub`, `sub-reset`, `warp selective`, `update`, `upgrade`, `restart`, `del`), including the previously missing `aether update` and `aether sub-reset`. The README had a stray leading space on the `aether upgrade` line that pushed its `#` comment one column out — removed, all 9 `#` comments now align. `aether restart` (restart all services) was already implemented in the CLI and its help text but missing from both lists — it is now in both; no CLI logic was added for it. `aether del` left three things behind: the `cloudflared` binary, the `~/.acme.sh/` install (which holds the DNS API token and its renewal cron — the cron entry is removed too, otherwise cron keeps calling a deleted script), and the marker dir `/usr/local/share/aethercore/` (removed with `rmdir`, only when empty). Unmarked third-party kernels are still deliberately kept (the `owns-*` guards are untouched).
- **Port-Conflict Deadlock (v12):** entering Step 4 ran the full validation, and a protocol-port conflict blocked it — but the port inputs only exist in Step 4, so the conflict could never be fixed (reported live: VLESS+XHTTP+TCP and VLESS+TCP+Reality both on tcp:443 — the CDN preset puts XHTTP-TLS on 443 and Reality defaults to 443). Protocol-port conflicts are now listed separately (`portConflicts`) and no longer block entering Step 4; Step 4 shows where to fix them, and they stay hard errors at Step 5 / generation. Other errors still block Step 4 entry.
- **P0 — Secret handling:** generated scripts use POSIX-safe single-quote encoding for user-supplied shell values; `AC_CFG` is passed to Python through the environment instead of process arguments; config generation performs server-side schema, type, protocol, mode, version, and port validation before invoking JavaScript.
- **P0 — File permissions:** installers use `umask 077`; AetherCore data/log directories are private; state, raw config, core config, subscription data, private keys, and generated deployment files use restrictive permissions. Subscription tokens are no longer placed in the systemd unit environment.
- **P0 — Subscription transport:** subscription service is HTTPS only when a CA-issued certificate exists and plain HTTP for self-signed deployments (the GPT hardening pack forced HTTPS for self-signed too — reverted in v11: Throne / Clash / SFW have no allow-insecure switch for subscription fetching, and self-signed HTTPS subscriptions failed on all three clients in the 2026-12-10 real-machine test). It disables wildcard CORS, suppresses request-path logging (the URL carries the bearer token), and returns generic server errors. The certificate SAN now supports IPv4 and IPv6 addresses.
- **P1 — WARP:** removed the invalid `ai_stream` shortcut; validates supported modes; added a dedicated Xray SOCKS probe on 127.0.0.1:40001 alongside the Sing-box probe on 127.0.0.1:40000; watchdog selects the active core probe. WARP hot-switch now validates candidate configs, writes atomically, checks service restarts, and attempts rollback on failure.
- **P1 — Deployment lifecycle:** Alpine/OpenRC is rejected explicitly because the current service model requires systemd; required package failures are no longer silently ignored; Xray/Sing-box installs record ownership markers; upgrades stage and validate new binaries and roll back on failed service health checks; uninstall preserves unowned core binaries. Firewall cleanup records which manager created each rule and removes only newly added rules; the detected VPS IP is persisted for reliable IPv4/IPv6 subscription URLs.
- **P1 — Program update (`aether update`, v11, new):** one command upgrades program + cores, the vx one-click model: first the program (CLI + server + JS generators) from the pinned `AC_REPO`/`AC_REF`, with backup before install, staged syntax validation, health check after install, and rollback on failure — then the kernels, by reusing the existing `upgrade_cores` (download → config pre-check → backup → swap → restart → health check → rollback on failure), not a second copy of that logic. It preserves certificates, node configs, subscription token, Argo tunnel and WARP state, never re-issues certificates and never resets the token. Distinct from `aether upgrade`, which only swaps the Xray / Sing-box binaries. Local-ZIP installs must re-run `install.sh` (or set `AC_FORCE_REMOTE=1 AC_REF=<ref>`) — there is no remote to pull from.
- **P0 — acme.sh email quoting (v11):** the `acme.sh` install line no longer puts a shellQuote() value inside double quotes (`email="$acme_email"`); the shellQuoted email is now the bare argument, so a `$(...)` in the value cannot expand.
- **P1 — Source pinning:** `AC_REF` can pin bootstrap and generator downloads to a reviewed branch, tag, or commit SHA. Local ZIP installs now use the bundled JavaScript generators and preserve local-source mode for later CLI operations; `AC_FORCE_REMOTE=1` explicitly switches back to a pinned remote source. The convenience remote default remains `main` and should be overridden for production.
- **P2 — UI:** added protocol search, keyboard operation and pressed-state semantics for protocol cards, tab/step accessibility state, live-region notifications, improved dark-theme contrast, larger supporting text, mobile touch targets, and HTML escaping for imported values rendered into dynamic UI fragments. A full English translation dictionary is not included in this pass; the UI remains Chinese-first.
- **P3 — Engineering:** added GitHub Actions CI, Python validation tests, generated-shell `bash -n` checks, and Python syntax checks for generated heredoc scripts. Existing protocol coverage remains at 18; no new protocols were added.


No GitHub Release has been published yet, so the 1.4.5–1.4.7 entries were never released versions. They are consolidated here until the first release is cut — small fixes no longer bump the version on their own.

### Card Descriptions, Naive Prompt, VMess Dual-Key, Sing-box xhttp & XHTTP-UDP Revert

- **XHTTP-UDP Is UDP/H3 Again (v7 TCP rewrite reverted — it was wrong)**: v7 turned `XR-XHTTP-UDP :21443` into plain TCP XHTTP `stream-one`, claiming Xray's XHTTP inbound only listens on TCP and `finalmask` was never a valid field. That conclusion was wrong: XHTTP-UDP was always UDP/H3, and the user's real-machine retest proved it — Throne 288 ms, Clash 304 ms, both passing on the original UDP/H3 build. The protocol is fully restored to its pre-v7 form: name `VLESS+XHTTP+UDP/H3`, transport `udp`, `H3 UDP` tag, `supportsPortHop: true` (back in the DNAT hop allocation), `brutalUp` field, inbound TLS `alpn: ['h3']` with `finalmask`/`quicParams` `force-brutal`, link `alpn=h3` with `&fm=`, Clash `alpn: ['h3']`, and the original one-line card description. No TCP-only version is kept — there is one XHTTP-UDP, and it is UDP. Two deliberate differences from the pre-v7 original remain: the inbound `serverName` now falls back to `www.cloudflare.com` instead of being dropped (the v7 never-empty fix), and the sing-box client stays excluded (see below). The v7 changelog entry below is corrected accordingly.
- **Card Descriptions**: The long explanatory paragraph v7 added to the XHTTP-UDP card ("XHTTP stream-one 单流传输（TCP）。原 UDP/H3 形态已下线：……根本无人应答。") stretched the card and is deleted; all card descriptions are one short line again (the restored XHTTP-UDP original is the single longer line). The word "无人应答" appears nowhere in any card any more.
- **Naive Card No Longer Repeats Itself, and Now Explains Itself**: The Naive card showed the same hint twice — the registry description already ends with "（需真证书，自签证书不可用）" and `ui.js` appended "（自签证书不可用，需真证书）" on top. The appended copy is removed. Clicking the locked Naive card under self-signed now shows the user's own wording: "搭载此协议需要先到TLS证书管理选真证书再回来勾选此协议。" instead of locking it silently.
- **VMess Links Carry Both `allowInsecure` and `insecure`**: `XR-VMess-WS :2053` failed in Throne even with skip-cert-verify, while the same node passed in Clash (304 ms, YAML `skip-cert-verify`) and `SB-VMess-WS :8880` passed. Root cause, checked in code: the two VMess links are structurally identical (same base64 JSON, same `host`/`sni`, same `allowInsecure: '1'`), and the two servers differ only in that Xray pins WS ALPN `['http/1.1']` and enables sniffing while sing-box sets neither — neither explains a Throne-only failure. The verified difference is in how clients parse the link: v2rayN-style parsers read the `insecure` key, sing-box-style parsers read `allowInsecure`, and the panel wrote only `allowInsecure` — so a client that only knows `insecure` verified the self-signed cert and failed. Both VMess links now write both keys with the same value. No `pcs` field is invented for VMess — no verified equivalent exists. If Throne still fails after this, the next evidence is the VPS `journalctl -u ac-xray` log, not another blind code change.
- **Sing-box Subscription Excludes XHTTP Nodes (supersedes the v2 "added sing-box clients for XHTTP" note)**: SFW 1.14.8 refused the whole subscription with `decode config: outbounds[4].transport: unknown transport type: xhttp`. Verified: sing-box has no `xhttp` transport in any version — its transports are exactly `http`, `ws`, `quic`, `grpc`, `httpupgrade` — so one bad outbound rejects the entire config. The three XHTTP `buildSingboxClient` functions now return `null`, and the subscription generator already skips null outbounds, so XHTTP nodes are simply absent from the sing-box JSON. They stay in the node links (Throne's Xray core supports `type=xhttp`) and in Clash YAML (`network: xhttp`, Mihomo supports it — live-tested passing).
- **Argo Address = SNI, Same as vx (no change)**: The Temp tunnel address (`organic-brussels-authorization-cat.trycloudflare.com`) looks long because cloudflared itself generates that random `*.trycloudflare.com` subdomain, and the edge certificate is issued for it — so the client must dial that hostname and send it as SNI. vx does exactly the same (its Argo nodes use the trycloudflare domain as address and SNI; fixed Argo uses the user's own short domain). Nothing was changed; this only pins the behaviour in tests.

### Subscription

- **Subscription Host/Scheme & Server Hardening**: Subscription server hardening from v2 (trailing-slash/query normalization, readable JSON errors instead of empty 404s, 503 when the token is not ready yet, `Cache-Control: no-store` and CORS headers, HEAD support, atomic `aether sub-reset`) is unchanged. The v2 scheme rule was corrected in v7 — see "Self-Signed Subscriptions Serve HTTP" below.
- **Panel Aggregate = Dynamic Subscription**: The panel Base64 aggregate now applies the same placeholder substitution as the deploy-time render (including inside base64 VMess JSON, all string fields), so the offline copy and the dynamic subscription can no longer disagree and lose nodes on update.
- **Real VPS IP Addressing & Base64 VMess Placeholder Rendering**: Stopped overwriting `VPS_IP` with `CERT_DOM` inside `sub-server.js` and `AC.directHost()`, keeping server addresses unified on the real VPS IP while TLS SNI / Host uses the configured ACME / `sslip.io` / self-signed cert domain. Added Base64-aware `vmess://` rewriting in both `sub-server.js` and `apply_cfg.py` so `add`/`host`/`sni`/`ps` are never left as literal `VPS_IP`.

### Subscription & Node Fixes (real-machine test 2026-12-10)

- **Self-Signed Subscriptions Serve HTTP**: Real-machine test (self-signed P-384, 17 nodes, VPS 192.3.247.22): all three subscription URLs failed — Throne `SSL handshake failed: The host name did not match any of the valid hosts for this certificate`, SFW `fetch failed`, Clash Verge `failed to fetch remote profile`, 0 nodes imported. Root cause: v2 made the subscription server serve HTTPS whenever any certificate existed, but the self-signed cert's SAN is only `DNS:www.cloudflare.com` while the URL is fetched by IP (`https://192.3.247.22:25500/...`), so the hostname check always fails — and none of the three clients offers an "allow insecure certificate" switch for subscription fetching. Fix: HTTPS only when a CA-issued certificate exists (`cert_domain` file present: sslip.io / own-domain ACME / manual with a domain); self-signed serves plain HTTP (96-bit random token path unchanged) in the sub server, `aether sub`, and the Step 5 panel, which all now use the same rule. The deploy script also self-checks the subscription with curl before claiming success.
- **Self-Signed Certificate SAN Now Covers the VPS IP**: The self-signed cert used to carry only `DNS:www.cloudflare.com` in its SAN, so any client checking the hostname against the IP it actually connects to failed the name check before trust was even considered. It now carries `DNS:<domain>,IP:<VPS_IP>` (IPv4 only), and the reuse guard requires the IP SAN too, so an old cert without it is regenerated instead of reused forever.
- **TLS server_name Is Never Empty Any More**: Under self-signed, `AC.certDomain()` is `''`, so Xray `tlsSettings.serverName` and sing-box `tls.server_name` were silently dropped from the generated configs while clients send SNI `www.cloudflare.com` — the one TLS node that explicitly set it (`SB-VMess-WS`, `server_name: www.cloudflare.com`) passed while `XR-XHTTP-TLS`, `XR-VMess-WS`, `TUIC` and `Naive` (all with the field missing) failed. `AC.xrayTlsStream` and `AC.sbCertTls` now fall back to `www.cloudflare.com` (the cert's own CN/SAN) instead of leaving the field empty.
- **XHTTP-UDP Is TCP Now (No UDP/H3)** *(corrected in v10 — this entry was wrong, see "XHTTP-UDP Is UDP/H3 Again" above)*: `XR-XHTTP-UDP :21443` failed in both real-machine runs. Root cause, proven in code: Xray's XHTTP inbound only listens on TCP — there was never a QUIC/UDP listener server-side — and the `finalmask`/`quicParams` block inside `streamSettings` is not a valid Xray field, so `xray run -test` silently ignored it while clients tried H3/QUIC against a TCP-only port and got no answer. The protocol is now plain TCP XHTTP `stream-one` (alpn `h2`, no `fm`, no H3) in the inbound, link, Clash and sing-box client, and no longer claims port hopping (it is TCP).
- **Naive Server Address Stays the Cert Domain or the VPS IP**: Naive's link/client use the cert domain when one is configured (sslip.io / own domain) and the VPS IP otherwise — under self-signed that is the IP, with `server_name` the same IP (now covered by the new IP SAN in the cert), keeping `?insecure=1` on the link and `tls.insecure` in the sing-box subscription. (An earlier draft of this fix pinned Naive to the IP unconditionally; that broke the sslip.io case, where the link must use the sslip.io hostname, and was reverted before testing.)

### Wizard Navigation (live Pages bug 2026-12-10)

- **Wizard Navigation Was Dead on Step 1**: Live test on Pages: Step 1 form controls worked, but Next, the top step tabs, "Generate", and the theme toggle did nothing at all, with no error shown. Root cause, proven by running the real scripts against a stub DOM: v8's `ui.js` used a bare `AC.hasRealCert(...)` in `renderGrid`, but `AC` is only a local variable inside each IIFE — it is not a global. The first render (`UI.syncFormFromState()` inside the `DOMContentLoaded` handler) threw `ReferenceError: AC is not defined` before any click listener was bound, so the whole wizard was frozen on step 1. Fix: the Naive lock now calls `AetherCore.hasRealCert`, and `app.js` now guards `Theme.init()` / `UI.syncFormFromState()` with try/catch (a render error can no longer leave the buttons unbound), while `Wizard.go()` guards `readState()` / `Rail.render()` the same way. A test now forbids bare `AC.` in any file without its own `AC` binding.

### Xray pcs Fingerprint, TUIC/WS ALPN & Naive Real-Cert Gate

- **Xray Self-Signed Trust via Certificate Fingerprint (`pcs=`)**: Xray-core v26 removed `allowInsecure` from TLS (v26.2.6 release notes: use `pinnedPeerCertSha256` instead), so the self-signed `&allowInsecure=1` on Xray VLESS links was rejected outright — that is why `XR-XHTTP-TLS` / `XR-XHTTP-UDP` failed while the sing-box paths (which still honour `insecure`) passed. Self-signed Xray VLESS links (`xr-xhttp-tls`, `xr-xhttp-udp`, `xr-vless-ws`, `xr-vless-grpc`) now carry `&pcs=<SHA-256 fingerprint>` instead; the fingerprint is extracted from `cert.pem` at deploy time (`openssl x509 -fingerprint -sha256`, lowercased, no colons) and written to `cert_sha256`, and the deploy-time render substitutes `__CERT_SHA256__` in links and subscriptions (CA certificates get no `pcs` at all). Sing-box JSON `insecure: true` and Clash `skip-cert-verify` are untouched — those cores still support them. Trojan's `&allowInsecure=1` is also untouched: it passed the live test (232 ms) and is served through Throne's sing-box path. VMess links keep `allowInsecure` — no verified `pcs` equivalent exists for them, so none was invented.
- **Port-Hop 21443 Collision — No Change Needed**: The claim that `XR-XHTTP-UDP :21443` was hijacked by the Hy2 hop range (20000–23332) was checked against `port-hop.js` and is false: both DNAT and `-j RETURN` are inserted with `iptables -I`, and RETURN is inserted after DNAT, so RETURN ends up first in the chain and the port is never diverted. No port was moved; a test now pins that ordering.
- **TUIC Server ALPN `h3` & Xray WS ALPN `http/1.1`**: The `sb-tuic` server TLS block never advertised `alpn: ['h3']` even though the link, Clash and sing-box clients all send it — the server now does too. `AC.xrayTlsStream` likewise left `ws` ALPN unset, letting clients negotiate `h2` and then fail the WebSocket upgrade; WS now pins `alpn: ['http/1.1']` (affects `xr-vless-ws` and `xr-vmess-ws`). The TUIC link keeps its own `&allow_insecure=1` — that is the TUIC protocol's standard spelling, not a typo for Hy2's `&insecure=1`.
- **Naive Requires a Real Certificate (supersedes the v7 Naive note above)**: The v7 note said to keep `?insecure=1` on the Naive link and `tls.insecure` in the sing-box subscription under self-signed — that is wrong: sing-box has no `insecure` field on a naive outbound and rejects the whole config when it is present, and `naive+https://…?insecure=1` is not a standard parameter. Under self-signed Naive is now not generated at all (no link, no sing-box outbound, no server inbound, no firewall port); the protocol card is locked in the UI with a "needs a real certificate" hint, and selecting it is a validation error. It is only enabled with sslip.io / ACME / manual-with-domain certificates.

### Certificates

- **Certificate Reuse**: Re-deploying now reuses an existing certificate (ACME/sslip or self-signed) when it exists, is valid for at least 7 more days, matches the domain and matches the key, instead of re-issuing with `--force` and burning the Let's Encrypt 5-per-7-days limit.
- **Certificate Chain (`fullchain.pem`), Self-Sign Cleanup & Unified Argo Labels**: Installed Let's Encrypt fullchain directly to `cert.pem`/`fullchain.pem` with HTTPS `ac-sub` loading `fullchain.pem`, purged stale `cert_domain` files when switching to `selfsign`, added `alpn: ['h2', 'http/1.1']` + `&allowInsecure=1` where missing (`xr-vless-grpc`, `xr-vmess-ws`, `xr-xhttp-tls`), bumped default `sub.token` entropy to 96-bit, and standardized Argo node names (`-Argo-Temp` / `-Argo-Fixed`).

### Self-Signed

- **Self-Signed Connects Everywhere**: Added the missing sing-box clients for `xr-xhttp-tls`, `xr-xhttp-udp` and `xr-xhttp-reality` (with `tls.insecure` under self-signed, ALPN `h2`/`h3`); verified in tests that every TLS protocol link, Clash entry and sing-box client carries the self-signed allowance. Naive links still cannot carry an insecure flag in the URI itself (no standard parameter); use the sing-box subscription for Naive under self-signed.

### Node Connectivity

- **Sing-box Node Connectivity (`prefer_ipv6`) & Port-Hop Collision Fix**: Scoped Sing-box WARP resolve optimization from global `gstatic.com`/`google.com` `ipv6_only` to Gemini domains using `prefer_ipv6` so IPv4-only VPS nodes pass real-delay health checks cleanly; split `port-hop.js` across multiple UDP hop protocols with `-j RETURN` exclusions for active primary ports so `21443` and other inbounds are never hijacked.
- **Generator Cache**: `ensure_node_and_js()` always re-downloads the generator modules and the deploy tail always re-downloads `apply_cfg.py` / `aether-cli.sh`, so fixes can no longer be shadowed by a stale `/opt/aethercore/web/js` on re-run.

### Reliability

- **Service Start Retry & Wait (no more re-run)**: The deploy script now starts every service (`ac-xray`, `ac-singbox`, `ac-argo`, `ac-sub`, `ac-warp-watchdog`) through a shared `start_service` helper that retries `systemctl enable --now` up to 3 times and then polls `systemctl is-active` for up to 60 seconds. A transient start failure no longer kills the whole deploy under `set -euo pipefail` — previously one failed `enable --now` (e.g. cloudflared's first start racing systemd while the Temp tunnel was still being created, even though the service came up seconds later via `Restart=always`) aborted the script and forced the user to re-run the one-line command. Temp Argo now also waits up to 40 seconds for the tunnel domain file instead of reading it once immediately. If a service still does not become active, the deploy fails with a clear message pointing at `systemctl status` / `journalctl` instead of silently returning to the shell.

### UI

- **Footer Telegram Icon Only**: The footer Telegram link is now just the paper-plane icon — the visible `@Velox95` text after it was removed. Clicking the icon still opens https://t.me/Velox95. The GitHub icon and the rest of the footer (blue V, `Copyright © 2026 VeloxSpace`, AetherCore, GPL-3.0) are unchanged.
- **Argo Tag Highlighted in Both Themes**: The grey outlined `Argo 可选` / `Argo 可选 · 仅固定` protocol-card tag now uses the amber highlight (amber soft background, amber text, amber-tinted border) in both light and dark themes, matching the existing `.ptag-cdn` tag. Size, padding, border-radius and card layout are unchanged — no extra row, no taller cards.

### Cleanup

- **Dead Code Removed**: Removed the never-called `AC.effectiveHost` in `web/js/state.js` (superseded by `directHost`) and the unused `copy` / `download` / `refresh` icon paths in `web/js/icons.js`.

## [1.4.4] - 2026-12-10

- **WARP Registration SIGPIPE Fix**: Replaced `tr -dc "a-f0-9" </dev/urandom | head -c 16` and `yes | wgcf register` inside `web/js/features/warp.js` with `python3 -c 'import secrets; print(secrets.token_hex(8))'` and `<<< "y"`, eliminating silent `SIGPIPE` (`exit 141`) script aborts under `set -euo pipefail` during native WARP registration.
- **Pipefail & Fallback Hardening**: Replaced remaining `grep -q` / `; exit` early-close pipes in `cert.js`, `argo.js`, and `bash.js`, added graceful `xray.json` WARP outbound/rule stripping if Cloudflare registration is temporarily unavailable, and made `iptables` DNAT failures non-fatal warnings in `port-hop.js`.

## [1.4.3] - 2026-12-10

- **VPS Bootstrap Self-Overwrite Fix**: Moved Node.js runtime installation and `web/js/` fetch inside `server/apply_cfg.py`'s `ensure_node_and_js()` before writing `/etc/aethercore/deploy.sh` atomically, eliminating the `line 15: syntax error near unexpected token ')'` crash caused when the old bash bootstrap overwrote its own script file while running.
- **Standalone Dependency & Cert Hardening**: Added `socat`, `cron`, `iptables`, `ca-certificates` to system dependency installs, added non-ECC RSA fallback for `--install-cert`, and resolved `python3` dynamically via `$(command -v python3)` in `ac-sub.service`.

## [1.4.2] - 2026-12-10

- **Step 2 Tag & Naming Clarity**: Removed `/Argo` from `VLESS+XHTTP+TCP` protocol title and separated colored primary transport tags (`TCP / CDN`, `WS / CDN`, `gRPC / CDN`) from neutral gray-outlined optional capability tags (`Argo 可选`, `Argo 可选 · 仅固定`) on the same single tag line without changing card height.

## [1.4.1] - 2026-12-10

- **UUID Validation & Non-Blocking Toast**: Added strict 36-char UUID validation (`validator.js` + live Step 4 `input` event feedback) rejecting malformed UUIDs before Step 5 generation; cleared Step 5 output panels whenever validation errors exist; added `pointer-events: none` to `.toast` so notifications never block clicks on underlying buttons.
- **Argo Importer, Core Tags & Switch Feedback**: Updated `AC_PROTOS` (and legacy `AC_CFG`) importer in `cmdline.js` to always restore an eligible `targetProto` and sync `argo.port`; added toast notification when switching to Temp Argo auto-reassigns away from XHTTP/gRPC; added `[Xray]` / `[Sing-box]` / `[Argo]` core badges in Step 3 picker and right rail, plus higher-contrast `.ptag-locked` styling.

## [1.4.0] - 2026-12-10

- **Explicit Argo Target Selector & Strict Wizard Gate**: Replaced implicit port-matching guesswork with an explicit single-select target protocol picker inside Step 3 (`#argo-target-list`) synced directly to `#f-argo-port`. When **Temp Tunnel** is chosen, XHTTP and gRPC are physically disabled and blocked with inline guidance; under **Fixed Tunnel**, users can pick any WS/XHTTP/gRPC node while unselected nodes automatically retain TLS. Added Step 3 -> 4/5 validation blocking so red errors prevent advancing until fixed.

## [1.3.2] - 2026-12-09

- **Temp Argo Guard for XHTTP & gRPC**: Marked `xr-xhttp-tls` and `xr-vless-grpc` as `argoFixedOnly` and added validation blocking Temp Argo (`trycloudflare.com`) on those ports, clearly explaining single-instance Argo routing limits.
- **Complete `sslip.io` Numeric-Domain Support + Auto Port-80 Open/Close**: Extended `AC.certDomain()` SNI/host resolution to Trojan, AnyTLS, NaiveProxy, and Sing-box VMess-WS, suppressed false missing-domain warnings under `sslip.io`, and wrapped HTTP-01 ACME issuance with temporary firewall port-80 allow/cleanup.

## [1.3.1] - 2026-12-09

- **sslip.io SNI Alignment & Multi-Argo Hint**: Added `AetherCore.certDomain()` and `__CERT_DOMAIN__` substitution so `sslip.io` deployments without a custom domain automatically align TLS SNI (`x-x-x-x.sslip.io`) across Hysteria2, TUIC, and XHTTP-UDP even when `serverIp` is filled; added clear diagnostic hint when multiple Argo-capable protocols are selected together.

## [1.3.0] - 2026-12-09

- **XHTTP Full Trio + gRPC Fixed Argo**: Added `VLESS+XHTTP+UDP/H3` (`force-brutal` + ALPN `h3` + server DNAT port hopping), added `security` mode (`auto`/`tls`/`none`) to `VLESS+XHTTP+TCP/CDN/Argo` for plain TCP direct / TLS / Argo, and enabled Argo tunnel support (`supportsArgo: true`) on `VLESS+gRPC+TLS`.
- **Step 4 Close-Node Button & Port-Hop UX**: Added `×` close button with inline confirm/cancel bar on every Step 4 parameter card, added a random-range generator button for UDP port hopping (covering Hysteria2, TUIC v5, and XHTTP-UDP with clear client-compatibility hints), and synced card notes.
- **Temp Argo Reboot Auto-Refresh**: Added `ac-argo-sync.sh` (`ExecStartPost`) and `apply_cfg.py --refresh-argo-sub` so VPS/Argo restarts automatically capture the new `trycloudflare.com` domain and refresh `nodes.txt`, Clash, Sing-box, and Base64 subscriptions with zero background RAM overhead.

## [1.2.0] - 2026-12-09

- **Footer Icon Safety & Cache Busting**: Added explicit HTML `width`/`height` attributes on the Velox copyright mark (`width="16" height="15"`) and social SVG icons (`width="14" height="14"`), plus `?v=1.2.0` cache-busting on CSS/JS assets so cached stylesheets never cause oversized footer icons.
- **Stronger Foolproof Validation**: Added strict hostname, IPv4/IPv6, Argo Tunnel Token, manual cert path, WARP endpoint, subscription port-80 conflict, and UDP port-hopping overlap checks, plus instant mobile alert banners (`#diag-mobile`) and real-time `input` validation.
- **Thorough Cleanup & `vx`-Style Argo TLS Auto-Toggle**: Re-deploying cleanly replaces prior configs, closes previously opened firewall ports (`opened_ports.txt`), cleans all old `aethercore-hop` DNAT rules across IPv4/IPv6 even when disabled or ported elsewhere, stops/removes `ac-argo`, `ac-warp-watchdog`, or unused cores cleanly, and aligns both `xr-vmess-ws` and `sb-vmess-ws` + `aether argo off` to automatically strip TLS under Argo and restore TLS when Argo is disabled.

## [1.1.2] - 2026-12-09

- **Copyright Mark**: Added the clean geometric V copyright mark (`web/assets/velox-mark.png`, without wordmark text) directly inside the centered Web UI attribution footer alongside GitHub and Telegram `@Velox95` badges.

## [1.1.1] - 2026-12-09

- **Footer Centering & Polaris-Style Attribution**: Spanned `.ui-copyright` across the full workbench grid (`grid-column: 1 / -1`) so it centers relative to the entire page rather than only the left column; added Polaris-style GitHub & Telegram (`@Velox95`) SVG pill links and removed click focus outlines.
- **Mobile Responsive Polish**: Refined `<= 640px` breakpoints in `layout.css` and `components.css` for header truncation, stepper scrolling, import bar stacking, single-column parameter/protocol grids, and compact aggregate link rows.

## [1.1.0] - 2026-12-09

- **Copyright & Repository Metadata**: Added `SPDX-License-Identifier: GPL-3.0-only` and `Copyright (C) 2026 VeloxSpace` headers across all shell, Python, and JavaScript source files; added `SECURITY.md`, `CHANGELOG.md`, and author/Telegram links in `README.md` and the Web UI footer.
- **UI & Brand Polish**: Redesigned the AetherCore geometric dual-core hexagonal SVG logo and favicon; refined dark mode ("Obsidian Slate") background/card contrast so panels separate cleanly without looking pitch black.

## [e6d0735] - 2026-12-09

- Removed legacy embedded `aether` CLI override in `sub-server.js` so `server/aether-cli.sh` (`aether warp`, `aether upgrade`, `aether sub-reset`) remains the single canonical CLI.
- Added Argo `http2` / `quic` edge protocol switch (`--protocol`) and aligned the Argo preset port (`8880`).
- Clarified TUIC server-only DNAT port hopping (client URI uses primary port), added Clash Meta `xhttp-opts` generation for XHTTP, and added Sing-box `naive` client outbound generation.

## [6314d22] - 2026-12-09

- Standardized all command encoding/importing on pure AetherCore variables (`AC_CFG`, `AC_PROTOS`, `AC_REPO`) with zero external script references.

## [39d03ac] - 2026-12-09

- Added GNU GPL-3.0 `LICENSE` and bilingual Chinese/English `README.md`.

## [ef703a9] - 2026-12-09

- Integrated direct Cloudflare API native WARP registration, 11-app split routing with `ipv6_only` DNS resolve for Google/Gemini, `ac-warp-watchdog`, memory-tiered BBR, 1GB SWAP OOM guard, DNAT UDP port hopping, optional post-quantum `ML-KEM-768`, `sslip.io` auto-TLS, and HTTPS-capable subscription server.

## [b784b2d] - 2026-12-09

- Split CSS, protocol definitions, UI controllers, and generator modules into focused small files.

## [b4482a9] - 2026-12-09

- Initial **AetherCore** unified dual-core (`Xray-core` + `Sing-box`) orchestration console with dual Light/Dark themes and 17 supported protocols.
