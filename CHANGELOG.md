# Changelog

All notable changes to **AetherCore** are documented in this file.

## [Unreleased]

No GitHub Release has been published yet, so the 1.4.5–1.4.7 entries were never released versions. They are consolidated here until the first release is cut — small fixes no longer bump the version on their own.

### Subscription

- **Subscription Host/Scheme & Server Hardening**: Subscription server hardening from v2 (trailing-slash/query normalization, readable JSON errors instead of empty 404s, 503 when the token is not ready yet, `Cache-Control: no-store` and CORS headers, HEAD support, atomic `aether sub-reset`) is unchanged. The v2 scheme rule was corrected in v7 — see "Self-Signed Subscriptions Serve HTTP" below.
- **Panel Aggregate = Dynamic Subscription**: The panel Base64 aggregate now applies the same placeholder substitution as the deploy-time render (including inside base64 VMess JSON, all string fields), so the offline copy and the dynamic subscription can no longer disagree and lose nodes on update.
- **Real VPS IP Addressing & Base64 VMess Placeholder Rendering**: Stopped overwriting `VPS_IP` with `CERT_DOM` inside `sub-server.js` and `AC.directHost()`, keeping server addresses unified on the real VPS IP while TLS SNI / Host uses the configured ACME / `sslip.io` / self-signed cert domain. Added Base64-aware `vmess://` rewriting in both `sub-server.js` and `apply_cfg.py` so `add`/`host`/`sni`/`ps` are never left as literal `VPS_IP`.

### Subscription & Node Fixes (real-machine test 2026-12-10)

- **Self-Signed Subscriptions Serve HTTP**: Real-machine test (self-signed P-384, 17 nodes, VPS 192.3.247.22): all three subscription URLs failed — Throne `SSL handshake failed: The host name did not match any of the valid hosts for this certificate`, SFW `fetch failed`, Clash Verge `failed to fetch remote profile`, 0 nodes imported. Root cause: v2 made the subscription server serve HTTPS whenever any certificate existed, but the self-signed cert's SAN is only `DNS:www.cloudflare.com` while the URL is fetched by IP (`https://192.3.247.22:25500/...`), so the hostname check always fails — and none of the three clients offers an "allow insecure certificate" switch for subscription fetching. Fix: HTTPS only when a CA-issued certificate exists (`cert_domain` file present: sslip.io / own-domain ACME / manual with a domain); self-signed serves plain HTTP (96-bit random token path unchanged) in the sub server, `aether sub`, and the Step 5 panel, which all now use the same rule. The deploy script also self-checks the subscription with curl before claiming success.
- **Self-Signed Certificate SAN Now Covers the VPS IP**: The self-signed cert used to carry only `DNS:www.cloudflare.com` in its SAN, so any client checking the hostname against the IP it actually connects to failed the name check before trust was even considered. It now carries `DNS:<domain>,IP:<VPS_IP>` (IPv4 only), and the reuse guard requires the IP SAN too, so an old cert without it is regenerated instead of reused forever.
- **TLS server_name Is Never Empty Any More**: Under self-signed, `AC.certDomain()` is `''`, so Xray `tlsSettings.serverName` and sing-box `tls.server_name` were silently dropped from the generated configs while clients send SNI `www.cloudflare.com` — the one TLS node that explicitly set it (`SB-VMess-WS`, `server_name: www.cloudflare.com`) passed while `XR-XHTTP-TLS`, `XR-VMess-WS`, `TUIC` and `Naive` (all with the field missing) failed. `AC.xrayTlsStream` and `AC.sbCertTls` now fall back to `www.cloudflare.com` (the cert's own CN/SAN) instead of leaving the field empty.
- **XHTTP-UDP Is TCP Now (No UDP/H3)**: `XR-XHTTP-UDP :21443` failed in both real-machine runs. Root cause, proven in code: Xray's XHTTP inbound only listens on TCP — there was never a QUIC/UDP listener server-side — and the `finalmask`/`quicParams` block inside `streamSettings` is not a valid Xray field, so `xray run -test` silently ignored it while clients tried H3/QUIC against a TCP-only port and got no answer. The protocol is now plain TCP XHTTP `stream-one` (alpn `h2`, no `fm`, no H3) in the inbound, link, Clash and sing-box client, and no longer claims port hopping (it is TCP).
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
