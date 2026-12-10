# Changelog

All notable changes to **AetherCore** are documented in this file.

## [Unreleased]

No GitHub Release has been published yet, so the 1.4.5–1.4.7 entries were never released versions. They are consolidated here until the first release is cut — small fixes no longer bump the version on their own.

### Subscription

- **Subscription Host/Scheme & Server Hardening**: Subscription server now serves HTTPS whenever a certificate and key exist (any cert type, including self-signed) instead of gating HTTPS on `cert_domain`; `aether sub` and the Step 5 panel show the same scheme/host as the server. The server now normalizes trailing slashes and query strings, returns readable JSON errors instead of empty 404s (503 when the token is not ready yet), sends `Cache-Control: no-store` and CORS headers, and supports HEAD. `aether sub-reset` writes the new token atomically and warns if `ac-sub` does not come back up.
- **Panel Aggregate = Dynamic Subscription**: The panel Base64 aggregate now applies the same placeholder substitution as the deploy-time render (including inside base64 VMess JSON, all string fields), so the offline copy and the dynamic subscription can no longer disagree and lose nodes on update.
- **Real VPS IP Addressing & Base64 VMess Placeholder Rendering**: Stopped overwriting `VPS_IP` with `CERT_DOM` inside `sub-server.js` and `AC.directHost()`, keeping server addresses unified on the real VPS IP while TLS SNI / Host uses the configured ACME / `sslip.io` / self-signed cert domain. Added Base64-aware `vmess://` rewriting in both `sub-server.js` and `apply_cfg.py` so `add`/`host`/`sni`/`ps` are never left as literal `VPS_IP`.

### Certificates

- **Certificate Reuse**: Re-deploying now reuses an existing certificate (ACME/sslip or self-signed) when it exists, is valid for at least 7 more days, matches the domain and matches the key, instead of re-issuing with `--force` and burning the Let's Encrypt 5-per-7-days limit.
- **Certificate Chain (`fullchain.pem`), Self-Sign Cleanup & Unified Argo Labels**: Installed Let's Encrypt fullchain directly to `cert.pem`/`fullchain.pem` with HTTPS `ac-sub` loading `fullchain.pem`, purged stale `cert_domain` files when switching to `selfsign`, added `alpn: ['h2', 'http/1.1']` + `&allowInsecure=1` where missing (`xr-vless-grpc`, `xr-vmess-ws`, `xr-xhttp-tls`), bumped default `sub.token` entropy to 96-bit, and standardized Argo node names (`-Argo-Temp` / `-Argo-Fixed`).

### Self-Signed

- **Self-Signed Connects Everywhere**: Added the missing sing-box clients for `xr-xhttp-tls`, `xr-xhttp-udp` and `xr-xhttp-reality` (with `tls.insecure` under self-signed, ALPN `h2`/`h3`); verified in tests that every TLS protocol link, Clash entry and sing-box client carries the self-signed allowance. Naive links still cannot carry an insecure flag in the URI itself (no standard parameter); use the sing-box subscription for Naive under self-signed.

### Node Connectivity

- **Sing-box Node Connectivity (`prefer_ipv6`) & Port-Hop Collision Fix**: Scoped Sing-box WARP resolve optimization from global `gstatic.com`/`google.com` `ipv6_only` to Gemini domains using `prefer_ipv6` so IPv4-only VPS nodes pass real-delay health checks cleanly; split `port-hop.js` across multiple UDP hop protocols with `-j RETURN` exclusions for active primary ports so `21443` and other inbounds are never hijacked.
- **Generator Cache**: `ensure_node_and_js()` always re-downloads the generator modules and the deploy tail always re-downloads `apply_cfg.py` / `aether-cli.sh`, so fixes can no longer be shadowed by a stale `/opt/aethercore/web/js` on re-run.

### UI

- **Footer Telegram Icon Only**: The footer Telegram link is now just the paper-plane icon — the visible `@Velox95` text after it was removed. Clicking the icon still opens https://t.me/Velox95. The GitHub icon and the rest of the footer (blue V, `Copyright © 2026 VeloxSpace`, AetherCore, GPL-3.0) are unchanged.
- **Argo Tag Highlighted in Both Themes**: The grey outlined `Argo 可选` / `Argo 可选 · 仅固定` protocol-card tag now uses the amber highlight (amber soft background, amber text, amber-tinted border) in both light and dark themes, matching the existing `.ptag-cdn` tag. Size, padding, border-radius and card layout are unchanged — no extra row, no taller cards.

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
