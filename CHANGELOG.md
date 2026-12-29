# Changelog

All notable changes to **AetherCore** are documented in this file.

## [Unreleased]

- **Firewall WARN hint + single-core docs:** when neither UFW nor firewalld is detected, deploy now prints one extra yellow line telling cloud-VPS users to open the listed ports in the provider console security group/firewall (ignore if already open), proven needed on GCP 2026-12-30. README, guide, and docs page now state that only the selected core is downloaded/installed and `aether update`/`upgrade` skip the other. Added `§75` assertions. Stamp `?v=1.5.52`.

- **Port-hop DNAT survives reboot:** hop rules are runtime iptables state and were lost on reboot while clients kept hopping (Hysteria2 dead after restart, proven on a real VPS 2026-12-27). Deploy now installs an `ac-porthop` oneshot unit that reapplies the DNAT rules at boot; disabling port-hop or `aether del` removes it. Stamp `?v=1.5.51`.

## [1.5.1] - 2026-12-26

- **Socks5 aggregate link format:** node link now uses plain `socks://user:pass@host:port` instead of base64 userinfo, which Throne could not parse (Clash/sing-box subscriptions were unaffected). Guide FAQ notes V2rayN shows -1 skip-test for SOCKS. Stamp `?v=1.5.50`.

- **Tier table stealth-first:** Tier 1 renamed and reordered with XHTTP first, then Naive, Reality (direct-scene pick), AnyTLS, Hysteria2 last; TUIC/Hy2 noted as direct UDP with exposed IP but still strong at evening peak. Guide, docs page, and blog synced.

- **Manual-cert guidance:** the wizard now warns under the manual cert/key path fields that paths (not pasted PEM) are required and the cert must be publicly issued (e.g. Let's Encrypt) — Cloudflare Origin CA certs are only trusted by CF itself. Guide and docs page expand the manual-cert entry with file placement steps and the consequences of a non-public cert (clients need allow-insecure; Clash/sing-box subscriptions, Naive, and XHTTP cannot use it). Added `§74` assertions. Stamp `?v=1.5.50`.

- **HTTP-01 opens port 80 via iptables too:** cert issue already opened 80 through ufw/firewalld; hosts whose firewall is raw iptables rules blocking 80 now also get `iptables`/`ip6tables -I INPUT ... --dport 80 -j ACCEPT` before issue and the matching `-D` delete after. Added `§73` assertions. Stamp `?v=1.5.48`.

- **Naive card no longer locked:** NaiveProxy can be picked in Step 2 regardless of the current cert; the card lock forced Step 1 -> Step 3 cert -> back to Step 2 and its toast blamed a missing domain even when one was filled (cert still self-signed). Picking Naive under self-signed now surfaces the validator error pointing to Step 3 cert management; nothing is auto-selected. Card tag now says a real cert is required. Added `§72` assertions. Stamp `?v=1.5.47`.

- **Domain-cleared cert notice:** deleting the bound domain (typical right after a reverse import) while the cert is ACME/manual now shows a persistent notice under the domain field with sslip.io / self-signed choice buttons (nothing auto-selected; Naive kept under sslip, dropped under self-signed) instead of two unexplained red errors; sslip cert domain now wins over a bound domain in generated links; the ACME-without-domain validator error now points to Step 3 cert management. Added `§71` assertions. Stamp `?v=1.5.46`.

- **VLESS+gRPC+TLS copy/dead-Argo cleanup, console rail spacing, and docs table wrap:** removed dead Argo helper calls and updated `xr-vless-grpc` card tags/description to reflect direct TLS only (`gRPC / TLS`); clarified Tier-2 WS vs. non-Argo `gRPC` / `Trojan` wording in `docs/GUIDE.md` and `docs/index.html`; added `gap: 12px` / `flex-shrink: 0` on `.rail-row` / `.rail-k` so long right-rail values stay clear of labels; prevented mid-word line breaks inside `.cmd-cell code` tables in `docs/index.html`; added `§70` assertions. Stamp `?v=1.5.45`.

- **Subscription WebRTC blocking, Clash Meta / Mihomo DNS (`fake-ip` + DoH/DoT), and Section 5 docs:** added targeted WebRTC rejection (`protocol: "stun"`, `domain_keyword: ["stun"]`, UDP `3478`, avoiding broad `turn` keywords) to `singbox.json` and `clash.yaml`; added an explicit leak-resistant `dns:` section (`fake-ip`, CN DoH, `proxy-server-nameserver`, non-CN `fallback`) to `clash.yaml`; documented subscription capability differences in Section 5 of `docs/GUIDE.md` and `docs/index.html`; added `§69` regression assertions. Stamp `?v=1.5.44`.

## [1.5.0] - 2026-12-16

### Security, Reliability & UI Hardening

- **Step 5 deliverables vs. previews (v20.23):** the last four Step 5 tabs (node links / Clash Meta / Mihomo / Sing-box / aggregate) are now labelled `(preview)` with a notice that real links come from the terminal or `aether nodes` / `aether sub` after deployment; the one-line command and standalone script remain the deliverables. Guide synced; desktop rail scrolling, dark `color-scheme`, Step 4 UUID field width, and docs search/table polish. Cache stamp `?v=1.5.42`.
- **Four edge cases (v20.22):** `aether del` now deletes the `vm.swappiness` line from `/etc/sysctl.conf` before `sysctl -p` (runtime 60 no longer reverts to 10); WARP deploy wait wording matches the 3 × 60s logic; manual-cert → ACME same-domain switch-back triggers archive restore + renewal re-registration when renewal was deregistered; Argo XHTTP `security=none` gets a validator warning explaining the link correctly stays `security=tls`. Stamp `?v=1.5.41`.
- **Xray-only WARP key fallback + guide restructure (v20.21):** WireGuard key generation falls back to a pure-Python RFC 7748 X25519 implementation (deploy script and `apply_cfg.py`), so Xray-only installs register WARP directly without sing-box or wgcf; `aether status` only probes cores holding their own credentials. Guide: reverse import is now its own section (8 sections total), Socks5 password FAQ added, docs page regenerated. Stamp `?v=1.5.40`.
- **Usage guide in repo + Pages docs site (v20.20):** `docs/GUIDE.md` is the single source of truth, with a static docs page at https://veloxspace.github.io/AetherCore/docs/ (dual theme, sidebar, copy buttons, zero external dependencies); README and console header link to it; a sync guard fails CI if guide and page drift. Stamp `?v=1.5.39`; repo files 60 → 62.
- **CLI service checks without pipes (v20.19):** `status` / `update` / `restart` no longer use `systemctl list-unit-files | grep -q` (SIGPIPE + pipefail randomly skipped services); new pipe-free `unit_exists()` via `LoadState`. Same fix for the `crontab -l | grep -q` check in `del`. Stamp `?v=1.5.38`.
- **Test suite split by topic (v20.18):** `tests/verify.mjs` (3788 lines) split into `tests/harness.mjs` plus 12 topic files (protocols / subscriptions / cert / warp / argo / import / deploy / cli / ui / ui-dom / validation / docs-guards) with a thin runner; assertions and order unchanged, production code untouched. Repo files 47 → 60.
- **`aether del` cleans swap and sysctl residue (v20.17):** uninstall now removes `/swapfile`, its fstab line, restores `vm.swappiness` to 60, and deletes the five BBR/TFO keys from `/etc/sysctl.conf`. Stamp `?v=1.5.37`.
- **Socks5 loopback export, AC_SUB validation, Mihomo wording (v20.16):** Socks5 on `127.0.0.1` no longer opens firewall ports and exports `127.0.0.1` in all links/subscriptions; reverse-import `AC_SUB` accepts only `off` / `on` / 1–65535; remaining bare "Clash Meta" labels become "Clash Meta / Mihomo". Stamp `?v=1.5.36`.
- **Archive restore re-registers renewal (v20.15):** archive restore moves `.conf.removed` back to `.conf` before `--install-cert` (only when the current conf is missing or minimal), so `acme.sh --list` and the renewal cron come back. Stamp `?v=1.5.35`.
- **Ownership markers removed, thorough uninstall (v20.14):** the `owns-xray` / `owns-singbox` / `owns-cloudflared` / `owns-acme` markers are gone; deploy overwrites same-name binaries and `aether del` unconditionally removes Xray, Sing-box, cloudflared, acme.sh (with renewal cron and DNS token), and the old marker directory. Do not deploy where those components are shared.
- **Certificate gaps (v20.14):** switching to self-signed/manual always runs `acme.sh --remove` for the old domain (no marker gate); archive restore re-runs `--install-cert` to re-register renewal; archive restore also triggers when the current cert domain differs from the target. Stamp `?v=1.5.34`.
- **Reverse-import gates (v20.13):** import now checks origin (install URL / `AC_REPO` must be VeloxSpace/AetherCore or the configured fork), validates `AC_CFG` against a whitelist schema (rejecting `__proto__` / `constructor` / `prototype` keys anywhere), and strictly enumerates env vars (`AC_WARP` / `AC_ARGO` / `AC_PROTOS` ports / `AC_HOP`). Rejected imports write no state. Stamp `?v=1.5.33`.
- **Socks5 guardrails (v20.13):** red plaintext warning label, clearer description, Step 4 and diagnostic warnings, and a listen-address dropdown (default `0.0.0.0`, optional `127.0.0.1`).
- **Clash label includes Mihomo (v20.13):** UI labels updated to "Clash Meta / Mihomo"; no logic change.
- **Sing-box empty subscription DNS (v20.13):** with no exportable nodes, the sing-box subscription drops the remote DNS server instead of routing it direct.
- **Stop acme.sh renewal on self-signed/manual (v20.13):** switching away from ACME deregisters the domain's renewal so the 60-day cron cannot overwrite the live cert; archive reuse avoids re-issuance when switching back.
- **Preset deselect + Naive wording (v20.13):** Step 1 scenario presets can be deselected without rolling back applied settings; Naive locked-card hint reworded.
- **Per-core WARP credentials (v20.12):** sing-box and Xray register separate WARP credentials (`warp_sb.json` / `warp_xr.json`, `warp.json` kept as a compatibility copy), staggered restarts, loopback probes on 40000/40001. Fixes same-key handshake contention on hot switch.
- **WARP hot-switch self-heal (v20.12):** after a mode switch each core is probed for 25s; on failure it restarts, then re-registers fresh credentials, then warns — never rolls back or fails the switch.
- **`aether warp off` disables watchdog (v20.12):** off uses `systemctl disable --now`, on uses `enable --now`; watchdog idles while WARP is disabled; `aether status` reads state and shows both core probes. Stamp `?v=1.5.32`.
- **ACME certificate archive (v20.12):** issued certs are archived under `/etc/aethercore/certs/acme/<domain>/`; switching back restores from archive instead of re-issuing against Let's Encrypt rate limits.
- **Step 5 link line-breaking (v20.11-fix3):** node links break only at `<wbr>` points (segments over 16 chars chunked); `overflow-wrap: normal` on `.node-uri`. Stamp `?v=1.5.31`.
- **Step 5 link break points (v20.11-fix2):** `<wbr>` inserted after `/ & ? =` in node links. Stamp `?v=1.5.30`.
- **Stable card-summary id, search empty state, WARP matrix (v20.11-fix):** Step 4 summaries refresh via `cfg-note-<protocol>` id; protocol search empty state is a standalone element; the app matrix follows the actually selected WARP mode radio. Stamp `?v=1.5.29`.
- **Random-port button refreshes card summary (v20.11); XHTTP `security=none` hides SNI in summary (v20.11); AC_PROTOS import clears Argo when no carrier remains (v20.11).**
- **Step 1 field errors + ACME domain gate (v20.11):** invalid Step 1 inputs get red borders and `aria-invalid`; ACME without a domain blocks Step 1 → 2.
- **Search empty state, matrix collapse, subscription link wrapping (v20.11):** zero-match protocol search shows a hint; global/dual-stack WARP modes collapse the app matrix; `.agg-v` wraps at natural break points. Stamp `?v=1.5.27`.
- **WARP readiness waits 60s per round (v20.10):** deploy probes 12 × 5s before restarting, up to two restarts (three rounds), warning only on final failure.
- **Watchdog per-core probes (v20.10):** watchdog probes both 40000 and 40001, restarts only the failing core (3 failures + 10-minute cooldown each); `aether warp` hot switch verifies egress after restart. Stamp `?v=1.5.26`.
- **WARP hot-switch validation temp file (v20.9):** `_atomic_json_temp` now uses a `.json` suffix so `xray run -test` accepts the candidate config.
- **Deploy verifies WARP egress (v20.9):** before reporting completion, deploy probes both cores for `warp=on`, restarting a core once if needed; warning only, never fails the deploy.
- **Reality flow fixed to Vision (v20.8):** the empty flow option is removed from both Reality protocols; `xtls-rprx-vision` everywhere, including imports with empty flow.
- **Step 4 summary updates on edit (v20.8); VMess cards show cipher and Argo carriers disable the SNI field (v20.8); switching Argo back to temp clears fixed domain/token (v20.8).**
- **`aether update` rollback fix (v20.7):** rollback no longer deletes its own backup before restoring.
- **Server APP_RULES aligned with frontend (v20.7):** `apply_cfg.py` Gemini and Google/Play domain lists match `warp.js`, so hot switches no longer strip rules.
- **Self-signed reuse `-checkip` grep guard (v20.7); XR-Reality excluded from sing-box subscription when ML-KEM is on (v20.7); early error when `vlessenc` fails with XHTTP Vision nodes (v20.7).**
- **Latest core version without GitHub API (v20.7):** version lookup follows the releases redirect; fallbacks raised to Xray v26.11.9 and sing-box 1.14.9.
- **WARP registration failure cleanup (v20.7):** fallback also removes the `warp-probe-in` inbounds on both cores.
- **Second AC_CFG import wins (v20.7):** re-importing replaces protocol/feature config instead of merging leftovers from the first import; hand-typed Step 1 fields are still preserved.
- **Port-hop card ranges (v20.7); SS-2022 counted as UDP listener in hop validation (v20.7); explicit `encoding="utf-8"` on template/config reads (v20.7); README/HARDENING wording synced (v20.7); Windows `bash -n` discovery for tests (v20.7).** Stamp `?v=1.5.23`.
- **XR-VMess-WS cipher back to aes-128-gcm (v20.6):** Xray VMess outputs use `aes-128-gcm` again; sing-box VMess stays `auto`. Stamp `?v=1.5.22`.
- **Port-hop rules always marked (v20.6):** DNAT creation only inserts `aethercore-hop`-marked rules, warning instead of leaving unmarked ones.
- **`apply_cfg.py` file handling (v20.6):** JSON reads use `with open(...)`.
- **VMess cipher back to auto (v20.5):** both VMess protocols output `auto` again (superseded for Xray by v20.6). Stamp `?v=1.5.20`.
- **SB-VMess-WS SNI alignment (v20.5):** sing-box VMess-WS gets a domain/SNI field; inbound `server_name` uses the same resolution chain as clients; `needsCert: true`.
- **Port-hop cleanup by marker only (v20.5):** cleanup deletes only `aethercore-hop`-marked DNAT rules, never other services' rules by port.
- **`aether del` ownership guards (v20.5):** uninstall only removes cloudflared/acme.sh it installed (superseded by the v20.14 marker removal).
- **Local ZIP deploys stay local (v20.5):** local-source installs use the bundled server/CLI instead of downloading from remote main; `AC_FORCE_REMOTE=1` overrides.
- **Preset switch resets feature config (v20.5):** switching presets resets warp/argo/portHop/cert to defaults before applying the preset.
- **`install.sh` error helpers defined first (v20.5); subscription 429 response adds `retry_after_seconds: 60` (v20.5).** Stamp `?v=1.5.21`.
- **Redeploy keeps live subscription token (v20.4):** server preserves the existing `sub.token` across redeploys; only `aether sub-reset` rotates it.
- **Reverse import takes the last command (v20.4):** pasting multiple commands restores the newest; `aether cmd` fallback hint reads shell history memory.
- **Argo validation wording drops gRPC (v20.4).** Stamp `?v=1.5.19`.
- **Any-Reality excluded from Clash subscription (v20.3):** Mihomo AnyTLS has no reality-opts; the node stays in links and other subscriptions.
- **gRPC is not an Argo carrier (v20.3):** carriers are SB-VMess-WS, XR-VMess-WS, XR-VLESS-WS, and fixed-only XR-XHTTP-TLS; gRPC direct TLS unchanged.
- **Sing-box subscription `default_domain_resolver` (v20.3):** fixes sing-box 1.12+/1.14 import failure; deprecated `dns.independent_cache` removed.
- **Step 5 shortcut buttons (v20.3):** `update` / `sub-reset` / `restart` added.
- **CDN preset renamed Argo preferred IP (v20.3); summary rail IP-preference row and one-line tuning row (v20.3); rail error title renamed and subscription rate limit 60/min per IP (v20.3).**
- **Reality public-key derivation via `xray x25519 -i` only (v20.3).**
- **Deploy command saved server-side (v20.3):** `install.sh` writes `/etc/aethercore/last_command.txt` (600); `aether cmd` prints it for reverse import.
- **Fixed-tunnel Service URL shown with copy button (v20.3).** Stamp `?v=1.5.18`.
- **Subscription self-check retries (v20.3); cert reuse reads the old domain first (v20.3); cert reuse `-checkhost` grep guard (v20.3).**
- **Gemini and Google/Play WARP domain lists completed (v20.3):** Gemini 20 entries, Google/Play 30 suffixes plus keywords.
- **Redeploy restarts services (v20.2):** `start_service` uses `systemctl enable` + `restart` so running cores pick up new configs. Stamp `?v=1.5.17`.
- **Clash VLESS `encryption` field (v20.1):** Clash outputs carry the ML-KEM encryption string when enabled. Stamp `?v=1.5.16`.
- **VMess `scy` pinned, link `allowInsecure` only, Clash Any-Reality ML-KEM flag removed (v20).** Stamp `?v=1.5.15`.
- **Clash Reality `support-x25519mlkem768` (v19.1):** added to all Clash Reality outputs. Stamp `?v=1.5.14`.
- **Reality key self-check and persistence (v19):** keys are derived-checked at deploy, stored in `/etc/aethercore/xr_reality.key` / `sb_reality.key` (600) and reused; subscription refresh re-derives public keys from live configs. Stamp `?v=1.5.13`.
- **VMess `allowInsecure` as boolean (v19); XHTTP links add `vcn=` alongside `pcs=` (v19).**
- **Reverse import merges instead of resetting (v18):** filled Step 1 fields survive import; `AC_PROTOS` applies only present keys. Stamp `?v=1.5.12`.
- **Step 4 read-only rows completed (v18):** direct mode lists VPS IP and listen port; Argo SNI shows a label instead of the placeholder.
- **XHTTP Vision + ML-KEM tier (v17):** per-node Vision + ML-KEM-768 option for all three XHTTP forms; plain XHTTP keeps Vision only when ML-KEM is effective. Stamp `?v=1.5.11`.
- **Port-hop default range 20000-21000 (v16):** default and random range narrowed to ~1,000 ports. Stamp `?v=1.5.10`.
- **Preferred IP lands on Argo only (v15):** other TLS nodes stay direct with self-signed allowances restored. Stamp `?v=1.5.9`.
- **Step 1 validation blocks Next (v14):** Step 1 field errors hard-block 1 → 2; CDN box format-validated; theme label names the current theme; `AC_PROTOS` examples and intuitive names; summary rail expanded. Stamp `?v=1.5.8`.
- **Step 4 entry never blocks (v13):** entering Step 4 warns only; Step 5 still hard-blocks. Stamp `?v=1.5.7`.
- **Ops-command lists completed (v13):** Step 5 and README list all commands in the same order; `aether del` also removes cloudflared, acme.sh, and the marker dir.
- **Port-conflict deadlock (v12):** protocol-port conflicts no longer block entering Step 4.
- **P0 — Secret handling:** POSIX-safe quoting, `AC_CFG` via environment, server-side schema validation before generation.
- **P0 — File permissions:** `umask 077`, private data/log dirs, restrictive modes; subscription token kept out of the systemd unit.
- **P0 — Subscription transport:** HTTPS with a CA cert, HTTP for self-signed; no wildcard CORS, no request-path logging, generic errors; cert SAN covers IPv4/IPv6.
- **P1 — WARP:** mode validation, per-core SOCKS probes (40000/40001), watchdog probe selection, validated atomic hot-switch with rollback.
- **P1 — Deployment lifecycle:** Alpine/OpenRC rejected; package failures fatal; ownership markers; staged core upgrades with rollback; firewall cleanup removes only own rules.
- **P1 — `aether update` (v11):** upgrades program + cores with backup, validation, health check, and rollback; preserves certs, configs, token, Argo, and WARP state.
- **P0 — acme.sh email quoting (v11); P1 — source pinning via `AC_REF`; P2 — UI accessibility and escaping; P3 — CI and generated-shell checks.**

No GitHub Release has been published yet, so the 1.4.5–1.4.7 entries were never released versions. They are consolidated here until the first release is cut — small fixes no longer bump the version on their own.

### Card Descriptions, Naive Prompt, VMess Dual-Key, Sing-box xhttp & XHTTP-UDP Revert

- **XHTTP-UDP is UDP/H3 again:** the v7 TCP rewrite was wrong and is fully reverted (name, transport, port hopping, `finalmask`/`quicParams`, `alpn=h3`); sing-box subscription still excludes XHTTP.
- **Card descriptions** are one short line again; **Naive card** no longer repeats its hint and explains the real-cert requirement when clicked.
- **VMess links carry both `allowInsecure` and `insecure`** for parser compatibility.
- **Sing-box subscription excludes XHTTP nodes** (sing-box has no xhttp transport); they remain in node links and Clash.
- **Argo address = SNI** (no change; behaviour pinned in tests).

### Subscription

- **Subscription host/scheme and server hardening** from v2 unchanged; scheme rule corrected in v7 (self-signed serves HTTP).
- **Panel aggregate = dynamic subscription:** same placeholder substitution, including inside base64 VMess JSON.
- **Real VPS IP addressing:** server addresses use the VPS IP, SNI/Host uses the cert domain; base64 VMess fields never left as placeholders.

### Subscription & Node Fixes (real-machine test 2026-12-10)

- **Self-signed subscriptions serve HTTP** (clients have no allow-insecure switch for subscription fetching).
- **Self-signed cert SAN covers the VPS IP** (`DNS:<domain>,IP:<VPS_IP>`); reuse guard requires the IP SAN.
- **TLS `server_name` never empty:** falls back to `www.cloudflare.com`.
- **XHTTP-UDP is TCP now** *(corrected above — this entry was wrong)*.
- **Naive server address** stays the cert domain or VPS IP.

### Wizard Navigation (live Pages bug 2026-12-10)

- **Wizard navigation dead on Step 1:** bare `AC.` reference threw before listeners bound; fixed to `AetherCore.hasRealCert` with try/catch guards; test forbids bare `AC.`.

### Xray pcs Fingerprint, TUIC/WS ALPN & Naive Real-Cert Gate

- **Xray self-signed trust via `pcs=`:** Xray VLESS links carry the cert SHA-256 fingerprint instead of removed `allowInsecure`.
- **Port-hop 21443 collision:** checked, no change needed; ordering pinned in tests.
- **TUIC ALPN `h3`, Xray WS ALPN `http/1.1`** pinned server-side.
- **Naive requires a real certificate:** not generated under self-signed; card locked with a hint.

### Certificates

- **Certificate reuse:** valid certs (7+ days, matching domain/key) are reused instead of re-issued.
- **Fullchain install, self-sign cleanup, unified Argo labels;** token entropy raised; missing ALPN/`allowInsecure` filled in.

### Self-Signed

- **Self-signed connects everywhere:** sing-box clients added for the XHTTP trio with self-signed allowances.

### Node Connectivity

- **Sing-box `prefer_ipv6`** scoped to Gemini domains; **port-hop split** with RETURN exclusions.
- **Generator cache:** generators and server files always re-downloaded on deploy.

### Reliability

- **Service start retry & wait:** shared `start_service` retries and polls `is-active` up to 60s; temp Argo waits up to 40s for the domain file.

### UI

- **Footer Telegram icon only; Argo tag highlighted** in both themes.

### Cleanup

- **Dead code removed:** `AC.effectiveHost`, unused icon paths.

## [1.4.4] - 2026-12-10

- **WARP registration SIGPIPE fix** and pipefail/fallback hardening in cert/argo/bash/port-hop generators.

## [1.4.3] - 2026-12-10

- **VPS bootstrap self-overwrite fix;** standalone dependency and cert hardening (`socat`, `cron`, `iptables`, RSA fallback, dynamic `python3`).

## [1.4.2] - 2026-12-10

- **Step 2 tag and naming clarity:** `/Argo` removed from the XHTTP-TCP title; transport vs. capability tags separated.

## [1.4.1] - 2026-12-10

- **UUID validation and non-blocking toast; Argo importer, core tags, and switch feedback.**

## [1.4.0] - 2026-12-10

- **Explicit Argo target selector** in Step 3 with strict wizard gating; temp tunnel disables XHTTP/gRPC carriers.

## [1.3.2] - 2026-12-09

- **Temp Argo guard for XHTTP and gRPC; complete `sslip.io` support** with temporary port-80 open/close for HTTP-01.

## [1.3.1] - 2026-12-09

- **sslip.io SNI alignment** across protocols and a multi-Argo diagnostic hint.

## [1.3.0] - 2026-12-09

- **XHTTP full trio + gRPC fixed Argo; Step 4 close-node button and port-hop UX; temp Argo reboot auto-refresh** via `ac-argo-sync.sh`.

## [1.2.0] - 2026-12-09

- **Footer icon safety and cache busting; stronger validation; thorough cleanup and Argo TLS auto-toggle.**

## [1.1.2] - 2026-12-09

- **Copyright mark** added to the Web UI footer.

## [1.1.1] - 2026-12-09

- **Footer centering and attribution; mobile responsive polish.**

## [1.1.0] - 2026-12-09

- **Copyright and repository metadata:** SPDX headers, `SECURITY.md`, `CHANGELOG.md`, author links.
- **UI and brand polish:** dual-core hexagonal logo/favicon, dark-theme contrast.

## [e6d0735] - 2026-12-09

- Removed legacy embedded CLI override; Argo `http2`/`quic` switch; TUIC hop clarification, Clash `xhttp-opts`, sing-box `naive` outbound.

## [6314d22] - 2026-12-09

- Standardized command encoding/import on `AC_CFG`, `AC_PROTOS`, `AC_REPO`.

## [39d03ac] - 2026-12-09

- Added GNU GPL-3.0 `LICENSE` and bilingual `README.md`.

## [ef703a9] - 2026-12-09

- Integrated Cloudflare API WARP registration, 11-app split routing, watchdog, BBR, SWAP guard, DNAT port hopping, ML-KEM-768, sslip.io TLS, HTTPS subscription server.

## [b784b2d] - 2026-12-09

- Split CSS, protocol definitions, UI controllers, and generators into focused files.

## [b4482a9] - 2026-12-09

- Initial **AetherCore** dual-core (Xray-core + Sing-box) orchestration console, dual themes, 17 protocols.
