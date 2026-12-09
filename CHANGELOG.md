# Changelog

All notable changes to **AetherCore** are documented in this file.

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
