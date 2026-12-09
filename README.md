# AetherCore

**AetherCore** 是一个统一双核（**Xray-core + Sing-box**）代理编排面板与服务器运维工具，主打极简专业界面、零冗余进程架构以及**内核原生 WireGuard WARP 智能分流**。

## 核心特性

- **现代极简控制台**：参考 Cloudflare / Tailscale 管理台设计，全套 1.5px 线性 SVG 矢量图标（零 Emoji），支持**极简白 / 曜石黑**双主题一键切换与实时拓扑摘要侧栏。
- **统一单实例架构**：同内核多协议自动合并到单一 `/etc/aethercore/xray.json`（`ac-xray`）或 `/etc/aethercore/sing-box.json`（`ac-singbox`），大幅降低内存占用。
- **Sing-box / Xray 原生 WireGuard WARP + 分流**：
  - 不安装官方 `warp-svc` 守护进程，零后台内存叠加。
  - 自动适配 Sing-box `< 1.11`（`outbounds`）与 `>= 1.11`（`endpoints`）。
  - 支持 6 种分流策略（`ai_stream` / `ai_only` / `ipv4_warp` / `ipv6_warp` / `all` / `custom`），支持 `aether warp <mode>` 在线热切换。
- **双模式部署 + 双向导入**：支持一行极简命令（`AC_CFG='...'`）与完整离线脚本双模式，支持导入 `AC_CFG`、`PF_CFG` 与 `argosbx` 环境变量命令。
- **17 种协议矩阵**：
  - **Xray-core (9)**：`VLESS+TCP+Reality`、`VLESS+XHTTP+Reality`、`VLESS+XHTTP+TLS`、`VLESS+WS+TLS`、`VLESS+gRPC+TLS`、`VMess+WS+TLS`、`Trojan+TCP+TLS`、`Shadowsocks 2022`、`Socks5`
  - **Sing-box (8)**：`VLESS+Reality`、`Hysteria2`（合法 UDP 端口跳跃）、`TUIC v5`、`AnyTLS`、`Any-Reality`、`VMess+WS`、`NaiveProxy`、`Shadowsocks 2022`

## 校验

```bash
node tests/verify.mjs
```
