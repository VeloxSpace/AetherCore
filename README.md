<div align="center">

<img src="docs/banner.jpg" alt="AetherCore Banner" width="100%" />

# AetherCore

**Unified Dual-Core (`Xray-core` + `Sing-box`) Proxy Orchestration & Native WireGuard WARP Console**

[![Web Console](https://img.shields.io/badge/Web%20Console-Online-2563eb?style=flat-square)](https://veloxspace.github.io/AetherCore/)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-06b6d4?style=flat-square)](LICENSE)
[![Cores](https://img.shields.io/badge/Cores-Xray%20%2B%20Sing--box-0f172a?style=flat-square)](#18-种精选协议全覆盖)
[![Platform](https://img.shields.io/badge/OS-Debian%20%7C%20Ubuntu%20%7C%20RHEL-334155?style=flat-square)](#系统与架构兼容性)

[**在线编排控制台 (Web Console)**](https://veloxspace.github.io/AetherCore/) · [**使用说明**](https://veloxspace.github.io/AetherCore/docs/) · [**核心架构**](#核心架构与技术特性) · [**系统兼容性**](#系统与架构兼容性) · [**协议矩阵**](#18-种精选协议全覆盖) · [**运维 CLI**](#aether-命令行运维) · [**English Overview**](#english-overview)

</div>

---

**AetherCore** 是一套面向进阶用户与运维工程师的**统一双核代理编排控制台与自动化部署引擎**。通过纯前端 5 步向导生成零冗余单实例配置，结合本地轻量 Python / Bash 运维底座与**内核原生 WireGuard WARP 精细分流**，彻底告别多协议端口堆叠、官方 `warp-svc` 内存膨胀与复杂的手工 JSON 排错。

---

![AetherCore 配置向导第一步：场景预设与实时拓扑摘要](docs/console.jpg)

*配置向导第一步：选场景预设填好大半，右侧实时拓扑摘要，检查通过可直接生成部署命令。*

## 核心架构与技术特性

| 维度 | 工程实现 | 核心价值 |
| :--- | :--- | :--- |
| **统一单实例双核** | 同内核下多协议自动合流至 `/etc/aethercore/xray.json` (`ac-xray`) 与 `/etc/aethercore/sing-box.json` (`ac-singbox`) | 消除“每协议一进程”的内存叠加与进程管理碎片化；只勾一个内核的协议时，另一个内核不下载、不安装，`aether update` / `upgrade` 也自动跳过它。 |
| **原生 WireGuard WARP** | 零 `warp-svc` 守护进程，直连 Cloudflare `v0a2158` API 注册（内置 `wgcf` 自动降级） | 自动适配 Sing-box `< 1.11` (`outbounds`) 与 `>= 1.11` (`endpoints`)，内置双核独立探针 (`40000`/`40001`) 与 `ac-warp-watchdog` 断线自愈 |
| **11 项精细应用分流** | 支持 ChatGPT/OpenAI、Gemini（可选 `prefer_ipv6` 优先解析）、Claude、Netflix、Disney+、TikTok、YouTube、Meta、X/Reddit、Prime/Spotify、Google/Play 及自定义域名 | 支持 `selective` / `ipv4_warp` / `ipv6_warp` / `all` / `custom` 五种模式，配合 `aether warp` 热切换 |
| **Argo 隧道防呆单点承载** | 支持临时隧道 (`trycloudflare.com`，VPS 重启由 `ac-argo-sync` 自动刷新订阅域名) 与固定隧道 (`--token-file`)，支持 `HTTP/2` / `QUIC` 切换 | 精准绑定单一承载节点并自动剥离本地 TLS；关闭隧道时自动恢复节点 TLS 并刷新订阅 |
| **双轨安全订阅服务端** | 内置独立订阅托管服务 (`ac-sub`)，提供 `Base64` / `Nodes` / `Clash Meta / Mihomo YAML` / `Sing-box JSON` 四端格式 | 192-bit 随机 Bearer Token + 每 IP `60 req/min` 限流；CA 证书环境自动启用 HTTPS，自签环境显式降级 HTTP 确保客户端兼容 |
| **后量子加密与免域名 HTTPS** | 支持 Xray VLESS `ML-KEM-768` (`xray vlessenc`)、自签 P-384 `pcs=` 指纹钉扎及 `sslip.io` / `acme.sh` (HTTP-01 / CF / AliDNS) | 无域名 VPS 亦可使用 `sslip.io` 签发受信任 Let's Encrypt P-384 证书 |
| **双向命令无损还原** | 一行部署命令 (`AC_CFG`) 与完整离线脚本双模式生成；支持将历史 `AC_CFG` 或 `AC_PROTOS` 命令反向导入面板 | 跨机器迁移、二次增量调参无需从头填写 |
| **生产级自愈与彻底卸载** | 1GB SWAP 防 OOM、内存自适应 BBR + TFO、DNAT UDP 端口跳跃、升级前配置预检回滚 | 升级失败自动回滚；卸载 (`aether del`) 一次删净内核、cloudflared、acme.sh 与全部配置，不留尾巴 |

---

## 系统与架构兼容性

部署前请确认 VPS 满足以下环境要求（由 `install.sh` 与生成脚本自动校验）：

### 操作系统支持矩阵

| 系统 / 发行版 | 包管理器 | 初始化系统 | 支持状态 | 说明 |
| :--- | :--- | :--- | :---: | :--- |
| **Debian** (11 / 12+) | `apt-get` | `systemd` | **推荐支持** | 全自动安装依赖与内核调优 |
| **Ubuntu** (20.04 / 22.04 / 24.04+) | `apt-get` | `systemd` | **推荐支持** | 全自动安装依赖与内核调优 |
| **Rocky / AlmaLinux / Fedora / RHEL 8+** | `dnf` | `systemd` | **支持** | 自动适配 `firewalld` 端口放行 |
| **CentOS 7 / RHEL 7** | `yum` | `systemd` | **支持** | 需确保具备正常运行的 `systemd` 与 `python3` |
| **Alpine Linux / OpenRC / 非 systemd 容器** | `apk` | `OpenRC` 等 | **不支持** | 安装器在修改宿主前会主动拦截退出 |

### CPU 架构与权限要求

- **支持架构** (`uname -m`)：`x86_64` (`amd64`)、`aarch64` (`arm64`)、`armv7l` (`armhf`)
- **权限与环境**：必须使用 **`root`** 权限执行，且系统需具备正常运行的 `systemd` (`/run/systemd/system`) 与 `/dev/net/tun`
- **基础网络端口**：若使用 `sslip.io` 或 `ACME HTTP-01` 签发免费证书，需临时占用 **TCP 80** 端口

---

## 18 种精选协议全覆盖

| 内核 | 协议矩阵 | 核心能力与适用场景 |
| :--- | :--- | :--- |
| **Xray-core (10)** | `VLESS+TCP+Reality` · `VLESS+XHTTP+Reality` · `VLESS+XHTTP+TCP` · `VLESS+XHTTP+UDP/H3` · `VLESS+WS+TLS` · `VLESS+gRPC+TLS` · `VMess+WS+TLS` · `Trojan+TCP+TLS` · `Shadowsocks 2022` · `Socks5` | 覆盖 Reality 防探测、XHTTP HTTP/3 & Vision + ML-KEM-768 后量子抗量子加密、CDN 中转及 Argo 固定/临时承载 |
| **Sing-box (8)** | `VLESS+Reality` · `Hysteria2` · `TUIC v5` · `AnyTLS` · `Any-Reality` · `VMess+WS` · `NaiveProxy` · `Shadowsocks 2022` | 原生 WireGuard Endpoint 栈、QUIC 高速抗丢包、`Hysteria2` 原生 `mport` 端口跳跃、`NaiveProxy` Chrome TLS 协议栈伪装 |

> **说明**：
> - `NaiveProxy` 要求使用 CA 受信任证书（`sslip.io`、`acme.sh` 或带域名的手动证书），自签证书环境下将被面板拦截。
> - 客户端 `Sing-box` 配置导出会自动跳过其内核暂不支持的 XHTTP 与 `ML-KEM-768` 节点，确保订阅可整包直接加载；`XHTTP` 与后量子特性由 `Xray-core` / `Clash Meta / Mihomo` / `Throne` 完整支持。

---

## 快速开始

### 1. 生成部署指令
打开在线控制台 **[https://veloxspace.github.io/AetherCore/](https://veloxspace.github.io/AetherCore/)**（或直接浏览器打开仓库中的 `web/index.html`）：
1. **基础环境**：填写 VPS 公网 IP / 域名 / 优选 IP，选择 BBR 与后量子选项或直接点击顶部场景预设。
2. **协议编排**：勾选所需 Xray / Sing-box 协议组合。
3. **高级矩阵**：按需配置 **原生 WARP 分流**、**Argo 隧道**、**TLS 证书**、**UDP 端口跳跃** 与 **订阅服务**。
4. **参数微调**：自定义端口、UUID、SNI、Path 或分档加密参数。
5. **一键部署**：复制生成的 **`AC_CFG='...'` 一行命令** 或下载完整独立脚本，在 VPS `root` 终端执行。

### 2. 本地源码 / ZIP 离线部署
若需使用本地源码包或在锁定版本环境下部署：
```sh
# 解压仓库 ZIP 后进入目录执行（自动记录 local 模式并安装随包生成器与 CLI）
bash install.sh

# 远程拉取部署时可指定特定分支、Tag 或 Commit SHA 进行生产锁定
AC_REF=<commit-sha> AC_CFG='<your_cfg>' bash <(curl -Ls https://raw.githubusercontent.com/VeloxSpace/AetherCore/main/install.sh)
```

---

## `aether` 命令行运维

部署完成后，系统会自动安装 `/usr/local/bin/aether` 命令行管理枢纽：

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

> 另支持独立 CLI 子命令 `aether argo [off]`：查看当前 Argo 域名，或彻底关闭隧道并自动恢复原节点 TLS。

---

## 安全与架构说明

- **彻底接管与彻底卸载**：部署直接接管 `/usr/local/bin/xray`、`/usr/local/bin/sing-box`、`/usr/local/bin/cloudflared` 与 `~/.acme.sh`（已有同名组件会被覆盖）；`aether del` 无条件删净全部组件与配置。装之前请确认机器上没有要保留的共享内核或 acme.sh。
- **订阅 TLS 适配策略**：实测主流客户端（Throne / Clash Verge / Sing-box GUI 等）拉取远程订阅时均不提供跳过证书校验开关；因此在无 CA 证书的自签部署场景下，`ac-sub` 自动回落至纯 HTTP + 192-bit 随机路径鉴权，保证订阅在全客户端一次拉取成功。
- **安全漏洞披露**：如发现安全漏洞，请勿直接公开提交 Issue，欢迎通过 Telegram 私下联系作者 [@Velox95](https://t.me/Velox95)。详见 [SECURITY.md](SECURITY.md)。

---

## English Overview

**AetherCore** is a unified dual-core (**Xray-core + Sing-box**) proxy orchestration web console and operations CLI (`aether`), built around single-instance core consolidation, **native WireGuard WARP** app-level split routing, post-quantum `ML-KEM-768` encryption, and deterministic one-line deployments.

- **Web Console**: [https://veloxspace.github.io/AetherCore/](https://veloxspace.github.io/AetherCore/)
- **Supported Hosts**: `systemd`-based Linux (`Debian`, `Ubuntu`, `Rocky`, `AlmaLinux`, `Fedora`, `RHEL/CentOS` via `apt-get`/`dnf`/`yum`) on `x86_64`/`amd64`, `aarch64`/`arm64`, and `armv7l`/`armhf` (`Alpine/OpenRC` is unsupported).
- **Highlights**:
  - **One-Process-Per-Core**: Merges all selected Xray or Sing-box inbounds into single `ac-xray` and `ac-singbox` instances.
  - **Zero-Daemon Native WARP**: Direct Cloudflare WireGuard registration (with `wgcf` fallback), auto-adapting Sing-box `< 1.11` outbounds and `>= 1.11` endpoints, 11 preset app groups + `prefer_ipv6` Gemini DNS routing, dual isolated SOCKS5 probes (`40000`/`40001`), and `ac-warp-watchdog` auto-healing.
  - **18 Protocols & Bidirectional Configs**: VLESS (`Reality` / `XHTTP-TCP` / `XHTTP-UDP H3` / `WS` / `gRPC`), `Hysteria2`, `TUIC v5`, `AnyTLS`, `Any-Reality`, `VMess-WS`, `Trojan`, `NaiveProxy`, `Shadowsocks 2022`, and `Socks5`. Generates compact `AC_CFG` one-liners or full scripts and re-imports saved commands back into the UI.
  - **Zero-Domain TLS & Rate-Limited Subscriptions**: P-384 `sslip.io` / `acme.sh` certificates, `trycloudflare.com` / fixed Argo tunnels, and a 192-bit token-protected subscription server (`Base64`, `Clash Meta / Mihomo`, `Sing-box`).

---

## License

Copyright (C) 2026 **VeloxSpace**

Licensed under the [GNU General Public License v3.0](LICENSE).

- **Author**: VeloxSpace
- **Repository**: [https://github.com/VeloxSpace/AetherCore](https://github.com/VeloxSpace/AetherCore)
- **Web Console**: [https://veloxspace.github.io/AetherCore/](https://veloxspace.github.io/AetherCore/)

---

**VeloxSpace** · [Blog](https://222382.xyz) · [Telegram](https://t.me/Velox95)

其它项目：[velkeep](https://github.com/VeloxSpace/velkeep) · [VeloxUnlock](https://github.com/VeloxSpace/VeloxUnlock) · [Polaris](https://github.com/VeloxSpace/Polaris) · [Shelf](https://github.com/VeloxSpace/Shelf) · [aegis-x](https://github.com/VeloxSpace/aegis-x)
