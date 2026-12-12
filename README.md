# AetherCore

统一双核（**Xray-core + Sing-box**）代理编排控制台与运维工具，聚焦极简双色控制台、零冗余单实例架构与**内核原生 WireGuard WARP 分流**。

> **在线控制台 UI**：https://veloxspace.github.io/AetherCore/

---

## 核心优势

- **统一单实例架构**：同一内核下勾选多个协议自动合并至单一 `/etc/aethercore/xray.json`（`ac-xray`）或 `/etc/aethercore/sing-box.json`（`ac-singbox`），大幅降低内存开销。
- **Sing-box / Xray 原生 WireGuard WARP + 11 项精细分流**：
  - 不安装官方 `warp-svc` 守护进程，零后台内存叠加。
  - 直连 Cloudflare API 注册（Sing-box 缺失时自动回退 `wgcf`），自动适配 Sing-box `< 1.11`（`outbounds`）与 `>= 1.11`（`endpoints`）。
  - 支持 `ChatGPT/OpenAI`、`Gemini 独立专线`（Gemini 域名 `prefer_ipv6` 优先解析）、`Claude`、`Netflix`、`Disney+`、`TikTok`、`YouTube`、`Meta`、`X/Reddit`、`Prime/Spotify`、`Google/Play` 与自定义域名，内置按内核隔离的 `127.0.0.1:40000`（Sing-box）/`127.0.0.1:40001`（Xray）探针与 `ac-warp-watchdog` 断线自愈。
- **双模式部署 + 双向导入**：支持极简一行命令（`AC_CFG='...'`）与完整独立部署脚本，且支持把已保存的 `AC_CFG` 或 `AC_PROTOS` 环境变量命令贴回面板一键还原。
- **生产级安全与防呆**：
  - `sslip.io` 免域名自动签发 Let's Encrypt P-384 证书；存在 CA 证书时动态订阅自动启用 HTTPS，自签证书部署时订阅走 HTTP（Throne / Clash / SFW 拉取自签 HTTPS 订阅没有跳过证书验证的开关，实测全挂）。
  - Xray VLESS 支持可选后量子 `ML-KEM-768` 加密（`xray vlessenc`）。
  - 1GB SWAP 防 OOM、内存自适应 BBR、DNAT UDP 端口跳跃、升级前配置兼容预检熔断。

## 支持协议（18 种）

- **Xray-core (10)**：`VLESS+TCP+Reality`、`VLESS+XHTTP+Reality`、`VLESS+XHTTP+TCP`、`VLESS+XHTTP+UDP/H3`、`VLESS+WS+TLS`、`VLESS+gRPC+TLS`、`VMess+WS+TLS`、`Trojan+TCP+TLS`、`Shadowsocks 2022`、`Socks5`
- **Sing-box (8)**：`VLESS+Reality`、`Hysteria2`、`TUIC v5`、`AnyTLS`、`Any-Reality`、`VMess+WS`、`NaiveProxy`、`Shadowsocks 2022`

## 快速开始

1. 打开在线控制台：[https://veloxspace.github.io/AetherCore/](https://veloxspace.github.io/AetherCore/)（或本地打开 `web/index.html`）。
2. 选择智能场景预设或自定义协议与 WARP 分流规则，在第 5 步复制**一行极简命令**或**完整独立部署脚本**到 VPS（root）执行。
3. 部署后常用管理命令：

```bash
aether status          # 查看服务状态、内核版本与 WARP 探针 IP
aether nodes           # 输出全部节点链接
aether sub             # 查看动态订阅地址（CA 证书 HTTPS，自签 HTTP）
aether sub-reset       # 重置订阅 Token
aether warp selective  # 热切换原生 WARP 分流策略
aether update          # 一键更新：程序（生成器+服务端+CLI）+ 内核 Xray / Sing-box，保留证书/节点/Token/Argo/WARP
aether upgrade         # 只升级内核 Xray / Sing-box 二进制（不碰程序与配置）
aether restart         # 重启全部服务
aether cmd             # 查看上次部署命令（粘贴回向导反向导入）
aether del             # 彻底卸载清理
```

---

## English Overview

**AetherCore** is a unified dual-core (**Xray-core + Sing-box**) proxy orchestration web console and CLI (`aether`) featuring native WireGuard WARP app-level split routing, post-quantum ML-KEM-768 support, and zero-bloat single-instance deployment.

- **Web Console**: [https://veloxspace.github.io/AetherCore/](https://veloxspace.github.io/AetherCore/)
- **Key Highlights**:
  - **Unified Single-Instance Cores**: Consolidates all Xray or Sing-box inbounds into one process per core (`ac-xray`, `ac-singbox`) instead of spawning per-protocol daemons.
  - **Native WireGuard WARP (No `warp-svc`)**: Registers native WireGuard credentials directly via Cloudflare API (with `wgcf` fallback), auto-adapts Sing-box `< 1.11` outbounds vs `>= 1.11` endpoints, includes `prefer_ipv6` DNS resolution for Gemini domains, 11-app split routing, and a self-healing systemd watchdog.
  - **18 Protocols**: VLESS (Reality / XHTTP-TCP / XHTTP-UDP H3 / WS / gRPC), Hysteria2, TUIC v5, AnyTLS, Any-Reality, VMess-WS, Trojan, NaiveProxy, Shadowsocks 2022, and Socks5 (with DNAT UDP port hopping for Hysteria2 / TUIC / XHTTP-UDP).
  - **One-Line Command & Bidirectional Import**: Generates compact `AC_CFG` one-liners or standalone deployment scripts, and imports saved `AC_CFG` or `AC_PROTOS` commands back into the UI.
  - **Zero-Domain HTTPS & Certs**: Built-in P-384 `sslip.io` / `acme.sh` auto-TLS and HTTPS-capable subscription server (`Base64`, `Clash Meta`, `Sing-box`).

## License

Copyright (C) 2026 VeloxSpace

Licensed under the [GNU General Public License v3.0](LICENSE).

- **Author**: VeloxSpace
- **Repository**: https://github.com/VeloxSpace/AetherCore
- **Telegram**: [@Velox95](https://t.me/Velox95)


## Security and platform notes

- The installer requires a running `systemd` environment. Alpine/OpenRC is not supported by this release; the installer now stops before changing the host.
- The subscription endpoint is HTTPS when a CA-issued certificate exists (sslip.io / ACME / manual with a domain) and plain HTTP for self-signed deployments: Throne, Clash Verge and SFW offer no allow-insecure switch for subscription fetching, so self-signed HTTPS subscriptions fail the hostname check on every client (verified on a real machine 2026-12-10). The subscription path still carries a 192-bit random token.
- AetherCore-owned core binaries are tracked with ownership markers. The uninstall command removes only binaries marked as managed by AetherCore and leaves unrelated Xray/Sing-box installations in place.


For a local ZIP deployment, extract the package and run its bundled `install.sh`; it installs the bundled JavaScript generators and records local-source mode for later CLI operations. For remote bootstrap downloads, set `AC_REF` to a branch, tag, or commit SHA (for example, `AC_REF=<commit-sha> AC_CFG=...`). The default remains `main` for convenience; pin a commit for production. To deliberately switch a local-source installation to remote modules, set `AC_FORCE_REMOTE=1 AC_REF=<commit-sha>`.
