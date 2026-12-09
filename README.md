# AetherCore

统一双核（**Xray-core + Sing-box**）代理编排控制台与运维工具，聚焦极简双色控制台、零冗余单实例架构与**内核原生 WireGuard WARP 分流**。

> **在线控制台 UI**：https://veloxspace.github.io/AetherCore/

---

## 核心优势

- **统一单实例架构**：同一内核下勾选多个协议自动合并至单一 `/etc/aethercore/xray.json`（`ac-xray`）或 `/etc/aethercore/sing-box.json`（`ac-singbox`），大幅降低内存开销。
- **Sing-box / Xray 原生 WireGuard WARP + 11 项精细分流**：
  - 不安装官方 `warp-svc` 守护进程，零后台内存叠加。
  - 直连 Cloudflare API 注册（Sing-box 缺失时自动回退 `wgcf`），自动适配 Sing-box `< 1.11`（`outbounds`）与 `>= 1.11`（`endpoints`）。
  - 支持 `ChatGPT/OpenAI`、`Gemini 独立专线`（含 `ipv6_only` 优先解析）、`Claude`、`Netflix`、`Disney+`、`TikTok`、`YouTube`、`Meta`、`X/Reddit`、`Prime/Spotify`、`Google/Play` 与自定义域名，内置 `127.0.0.1:40000` 探针与 `ac-warp-watchdog` 断线自愈。
- **双模式部署 + 双向导入**：支持极简一行命令（`AC_CFG='...'`）与完整独立离线脚本，且支持把已保存的 `AC_CFG` 或 `AC_PROTOS` 环境变量命令贴回面板一键还原。
- **生产级安全与防呆**：
  - `sslip.io` 免域名自动签发 Let's Encrypt P-384 证书；存在 CA 证书时动态订阅自动启用 HTTPS。
  - Xray VLESS 支持可选后量子 `ML-KEM-768` 加密（`xray vlessenc`）。
  - 1GB SWAP 防 OOM、内存自适应 BBR、DNAT UDP 端口跳跃、升级前配置兼容预检熔断。

## 支持协议（18 种）

- **Xray-core (10)**：`VLESS+TCP+Reality`、`VLESS+XHTTP+Reality`、`VLESS+XHTTP+TCP/CDN/Argo`、`VLESS+XHTTP+UDP/H3`、`VLESS+WS+TLS`、`VLESS+gRPC+TLS`、`VMess+WS+TLS`、`Trojan+TCP+TLS`、`Shadowsocks 2022`、`Socks5`
- **Sing-box (8)**：`VLESS+Reality`、`Hysteria2`、`TUIC v5`、`AnyTLS`、`Any-Reality`、`VMess+WS`、`NaiveProxy`、`Shadowsocks 2022`

## 快速开始

1. 打开在线控制台：[https://veloxspace.github.io/AetherCore/](https://veloxspace.github.io/AetherCore/)（或本地打开 `web/index.html`）。
2. 选择智能场景预设或自定义协议与 WARP 分流规则，在第 5 步复制**一行极简命令**或**完整离线脚本**到 VPS（root）执行。
3. 部署后常用管理命令：

```bash
aether status          # 查看服务状态、内核版本与 WARP 探针 IP
aether nodes           # 输出全部节点链接
aether sub             # 查看 HTTP / HTTPS 动态订阅地址
aether sub-reset       # 重置订阅 Token
aether warp selective  # 热切换原生 WARP 分流策略
aether upgrade         # 预检兼容后无损升级 Xray / Sing-box
aether del             # 彻底卸载清理
```

---

## English Overview

**AetherCore** is a unified dual-core (**Xray-core + Sing-box**) proxy orchestration web console and CLI (`aether`) featuring native WireGuard WARP app-level split routing, post-quantum ML-KEM-768 support, and zero-bloat single-instance deployment.

- **Web Console**: [https://veloxspace.github.io/AetherCore/](https://veloxspace.github.io/AetherCore/)
- **Key Highlights**:
  - **Unified Single-Instance Cores**: Consolidates all Xray or Sing-box inbounds into one process per core (`ac-xray`, `ac-singbox`) instead of spawning per-protocol daemons.
  - **Native WireGuard WARP (No `warp-svc`)**: Registers native WireGuard credentials directly via Cloudflare API (with `wgcf` fallback), auto-adapts Sing-box `< 1.11` outbounds vs `>= 1.11` endpoints, includes `ipv6_only` DNS resolution for Google/Gemini, 11-app split routing, and a self-healing systemd watchdog.
  - **18 Protocols**: VLESS (Reality / XHTTP-TCP / XHTTP-UDP H3 / WS / gRPC), Hysteria2, TUIC v5, AnyTLS, Any-Reality, VMess-WS, Trojan, NaiveProxy, Shadowsocks 2022, and Socks5 (with DNAT UDP port hopping for Hysteria2 / TUIC / XHTTP-UDP).
  - **One-Line Command & Bidirectional Import**: Generates compact `AC_CFG` one-liners or standalone offline scripts, and imports saved `AC_CFG` or `AC_PROTOS` commands back into the UI.
  - **Zero-Domain HTTPS & Certs**: Built-in P-384 `sslip.io` / `acme.sh` auto-TLS and HTTPS-capable subscription server (`Base64`, `Clash Meta`, `Sing-box`).

## License

Copyright (C) 2026 VeloxSpace

Licensed under the [GNU General Public License v3.0](LICENSE).

- **Author**: VeloxSpace
- **Repository**: https://github.com/VeloxSpace/AetherCore
- **Telegram**: [@Velox95](https://t.me/Velox95)
