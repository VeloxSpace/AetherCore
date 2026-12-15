# AetherCore Hardening Notes

## v11 corrections on top of this pack (Muse, 2026-12-10, local only)

- **Self-signed subscriptions serve HTTP again.** The pack forced HTTPS for
  self-signed deployments (`sub-server.js`, `wizard.js`, `aether sub`, and
  the `verify.mjs` assertions). Reverted to the v7/v10 rule — HTTPS only
  when a CA-issued certificate exists (`cert_domain` file present), plain
  HTTP for self-signed — because Throne / Clash Verge / SFW have no
  allow-insecure switch for subscription fetching and self-signed HTTPS
  subscriptions failed on all three clients in the 2026-12-10 real-machine
  test. The pack's other subscription hardening (no wildcard CORS, HSTS /
  security headers, no token in the systemd unit, no request-path logging,
  generic errors, atomic 0600 writes) is kept.
- **acme.sh email quoting.** The pack's `sh -s email="$acme_email"` put a
  shellQuote() value back inside double quotes, where `$(...)` in the value
  can still expand. The email is now the shellQuote() bare argument.
- **`aether update` (new, not in this pack).** Upgrades the program
  (CLI + server + JS generators) from the pinned `AC_REPO`/`AC_REF`, with
  backup, staged validation, health check and rollback; preserves certs,
  node configs, subscription token, Argo and WARP. Distinct from
  `aether upgrade`, which only swaps the Xray / sing-box binaries.


**Source baseline:** `main` ZIP supplied by the user, commit `4ca7ce80`  
**Architecture:** preserved; no new protocols; all existing 18 protocol definitions remain in place.

## Modified files (24)

1. `CHANGELOG.md`
2. `README.md`
3. `SECURITY.md`
4. `install.sh`
5. `server/aether-cli.sh`
6. `server/apply_cfg.py`
7. `tests/verify.mjs`
8. `web/css/components.css`
9. `web/css/tokens.css`
10. `web/index.html`
11. `web/js/app.js`
12. `web/js/features/argo.js`
13. `web/js/features/cert.js`
14. `web/js/features/kernel.js`
15. `web/js/features/warp.js`
16. `web/js/generators/bash.js`
17. `web/js/generators/cmdline.js`
18. `web/js/generators/sub-server.js`
19. `web/js/rail.js`
20. `web/js/state.js`
21. `web/js/ui.js`
22. `web/js/utils.js`
23. `web/js/validator.js`
24. `web/js/wizard.js`

## New files (3)

- `.github/workflows/ci.yml`
- `tests/test_apply_cfg.py`
- `HARDENING-NOTES.md`

## P0 — Security

- Added POSIX-safe shell quoting for user-provided values in generated commands, including certificate credentials, Argo values, server addresses, and subscription tokens.
- The compact config is validated server-side before generator execution: schema, field types, protocol allowlist, versions, IP/domain formats, WARP modes/apps, ports, certificate modes, and port-hop range.
- `AC_CFG` is passed to Python through the environment rather than as a process argument.
- Install scripts use `umask 077`; AetherCore directories and secret-bearing state/configuration files use restrictive permissions. Subscription tokens are not copied into systemd unit environment variables.
- Subscription service is HTTPS when a CA-issued certificate exists and plain HTTP for self-signed deployments (v11 correction of this pack: forcing HTTPS for self-signed was reverted — Throne / Clash / SFW have no allow-insecure switch for subscription fetching). It sends HSTS/security headers, disables wildcard CORS, suppresses token-bearing request-path logs, and returns generic errors.
- Self-signed certificate generation/reuse checks IPv4/IPv6 SANs. Self-signed subscriptions are served over plain HTTP (the token path is still a 192-bit random token); CA-issued certificates are recommended for production.
- Escaped imported/dynamic values before rendering them into HTML fragments to prevent UI injection.

## P1 — Reliability

- Replaced the unsupported `warp ai_stream` shortcut with `warp selective`; unsupported runtime WARP modes are rejected.
- Added separate local WARP probes: Sing-box `127.0.0.1:40000`, Xray `127.0.0.1:40001`; watchdog/status choose the active core's probe.
- WARP mode switching now validates candidate core configs, writes configs/state atomically, checks service restarts, and attempts rollback on failure.
- Core upgrades stage new binaries, pre-check configs, verify service health, and restore previous binaries on failure.
- Alpine/OpenRC is rejected explicitly; the service model requires a running systemd environment.
- Required dependency installation failures are no longer silently ignored.
- No ownership markers: deploy/upgrade overwrite and uninstall removes core binaries unconditionally (owner decision 2026-12-15). Uninstall removes only firewall rules AetherCore recorded as newly created, with manager-specific tracking.
- Argo/subscription file updates use private atomic writes. `aether sub-reset` updates both runtime state and the saved compact config.
- Persisted the detected VPS IP for stable subscription URLs, including IPv6 bracket formatting.
- Added `AC_REF` source pinning. Local ZIP installs use bundled JS generators and retain local-source mode; `AC_FORCE_REMOTE=1` explicitly switches to remote modules.

## P2 — UI

- Added protocol search/filtering without changing the protocol set.
- Improved keyboard behavior and ARIA states for protocol cards, tabs, steps, and toast notifications.
- Improved dark-theme contrast, supporting text size, mobile card spacing, and touch target heights.
- Step 5 subscription URLs use HTTPS for CA certificates and HTTP for self-signed (v11 correction of this pack).
- **Not completed:** a full English translation dictionary/toggle. The UI remains Chinese-first; no partial or misleading language switch was added.

## P3 — Engineering

- Added GitHub Actions CI for Node tests, Python tests/compile, Bash syntax, and ShellCheck.
- Extended the existing JS suite to run `bash -n` on generated scripts and parse generated Python heredocs.
- Added Python unit tests for config validation, WARP mode rejection, invalid certificates/IP modes, and private file permissions.

## Checks run in this workspace

- `node tests/verify.mjs` — passed; retains the 18-protocol coverage.
- `python -m unittest discover -s tests -p 'test_*.py' -v` — 9 tests passed.
- `python -m py_compile server/apply_cfg.py tests/test_apply_cfg.py` — passed.
- `bash -n install.sh server/aether-cli.sh` — passed.
- `node --check` on every `web/js/**/*.js` file — passed.
- Generated deployment shell scripts are checked with `bash -n` by `tests/verify.mjs`; generated Python heredocs are syntax-parsed by the same suite.

## VPS / browser acceptance still required

No live VPS deployment, Xray/Sing-box binary config check, browser rendering, or phone test was performed in this workspace. ShellCheck is configured in CI but was not available locally. In particular, verify HTTPS subscription import with the actual clients you use; with self-signed TLS, import/trust the certificate first or deploy a CA-issued certificate.

For a local ZIP install, extract the package and run `AC_CFG='…' bash ./install.sh` from the extracted directory so the bundled generator modules are used. For remote bootstrap, pin `AC_REF` to the reviewed commit SHA after publishing the modified source; the convenience default remains `main`.

Before testing on an existing VPS, back up `/etc/aethercore`, the current core binaries/configs, systemd unit files, and firewall state. Uninstall deletes core binaries, cloudflared and `~/.acme.sh` unconditionally, including anything that pre-dated AetherCore at those paths.
