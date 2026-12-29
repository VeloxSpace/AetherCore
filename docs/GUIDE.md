# AetherCore 使用说明（实战手册）

> **在线编排控制台**：[https://veloxspace.github.io/AetherCore/web/index.html](https://veloxspace.github.io/AetherCore/web/index.html)
> **GitHub 仓库**：[https://github.com/VeloxSpace/AetherCore](https://github.com/VeloxSpace/AetherCore) · **Telegram**：[@Velox95](https://t.me/Velox95)

---

## 一、部署前环境准备

部署前请确保 VPS 满足以下条件：

- **系统要求**：运行 **`systemd`** 的主流 Linux 发行版（推荐 **Debian 11/12**、**Ubuntu 20.04/22.04/24.04+**；同时支持 **Rocky / AlmaLinux / Fedora / CentOS 7+ / RHEL**）。**不支持 Alpine Linux / OpenRC / 非 systemd 容器**，安装器会在修改宿主前主动拦截退出。
- **架构要求**：`x86_64` (`amd64`)、`aarch64` (`arm64`)、`armv7l` (`armhf`)。
- **执行权限**：必须使用 **`root`** 账户运行（可通过 `sudo -i` 切换）。
- **接管提醒**：AetherCore 按整机接管设计——部署会直接覆盖同名的 Xray、Sing-box、cloudflared 二进制与 acme.sh 安装，`aether del` 卸载时也会一并删除。**部署前请确认机器上没有与其它服务共享的同名组件**，有共享需求的机器请勿直接部署。
- **端口提醒**：
  - 使用 **`sslip.io`** 或 **`ACME HTTP-01`** 免费证书时，部署过程中需要临时使用 **TCP 80** 端口（需确保安全组/云厂商防火墙放行且未被 Nginx/Apache 占用）。
  - 使用 **ACME 自有域名证书**时，域名必须先在 DNS 里加好指向本机公网 IP 的 **A 记录**再部署；记录缺失或未生效时 Let's Encrypt 校验会以 NXDOMAIN 失败，证书签发直接中断（详见第八节 FAQ）。
  - 如使用防火墙放行开关，面板默认会通过 `ufw` / `firewall-cmd` 放行节点端口与订阅端口（若在 AWS / GCP / Oracle / 阿里云等外部云平台，**仍需去云厂商控制台安全组放行对应 TCP/UDP 端口**）。

---

## 二、5 步向导快速上手

打开在线控制台 [https://veloxspace.github.io/AetherCore/web/index.html](https://veloxspace.github.io/AetherCore/web/index.html)，按顶部 5 步导航完成编排：

### 第 1 步：场景与环境
- **新手推荐直接点顶部预设卡片**（再点一次已选中的卡片可取消选中，已应用的设置与手改内容全部保留）：
  - **无域名 · 极简抗封锁**：`VLESS+TCP+Reality` + `Hysteria2`（带 UDP 端口跳跃），无需买域名，抗封锁最强。
  - **AI / 流媒体 · 原生 WARP 分流**：在双抗封锁协议上增加**零守护原生 WireGuard WARP**，仅让 ChatGPT / Gemini / Claude / Netflix / Disney+ / TikTok 走 WARP。
  - **有域名 · Argo 优选 IP**：`VLESS+XHTTP+TCP` + `VMess+WS+TLS`，预置 ACME（Cloudflare DNS）证书，适合自带域名、后续在第 3 步开启 Argo 固定隧道做优选 IP 中转的场景。
  - **免端口 · Argo 隧道救急**：VPS 端口被封/严管时，直接走 cloudflared 临时隧道穿透出网。
- **基础设施参数**：
  - **VPS 公网 IP**：可留空（部署时自动探测 IPv4 / IPv6）；如使用 `sslip.io` 免域名证书，建议填入真实 IPv4 以便在页面即时预览订阅与连接地址。
  - **绑定域名**：使用 `Let's Encrypt` 自有域名或带域名的手动证书（须 Let's Encrypt 这类公共机构签发）时必填；`NaiveProxy` 只需真证书，用 `sslip.io` 证书时可留空，纯 IP 部署也可留空。使用 ACME 前先确认该域名已有指向本机的 A 记录。
  - **Argo 优选 IP 或域名**：仅作用于绑定为 **Argo 承载节点**的那一条协议，其余直连协议不受影响，依然连你自己的 VPS IP。优选 IP 不等同于开启 Argo，隧道开关在第 3 步。
  - **ML-KEM-768 后量子加密**：Xray-core 的实验性抗量子加密，仅新版 Xray / Mihomo / Throne 支持，Sing-box 客户端暂不支持（Sing-box 订阅的收录规则见第五节）。
- **反向导入已有命令**：把以前保存的部署命令粘贴进来点 **还原配置**，即可一键恢复全部拓扑继续编辑。这是 AetherCore 的核心设计之一，单独成节讲清，见第三节。

### 第 2 步：协议矩阵（共 18 种）
- **同一内核下随便多选**：勾选多个 Xray 协议只会合并成一个 `/etc/aethercore/xray.json` 进程（`ac-xray`）；勾选多个 Sing-box 协议只会合并成一个 `/etc/aethercore/sing-box.json` 进程（`ac-singbox`），大幅省内存。只勾一个内核的协议时，另一个内核不下载、不安装，`aether update` / `upgrade` 也自动跳过它。
- **实用选型建议**：
  - **主力首选（TCP 防探测）**：`VLESS+TCP+Reality`（Xray 或 Sing-box 版二选一或错开端口共存），免域名免证书，稳定性最高。Reality 的流控固定为 `xtls-rprx-vision`（Reality 管 TLS 伪装、Vision 管流量层伪装，两者成对设计），无需也不能关闭。
  - **UDP 高速抗丢包**：`Hysteria2`（客户端普遍支持端口跳跃 `mport`）或 `TUIC v5`。注意端口跳跃的客户端支持面：**只有 Hysteria2 的客户端支持端口跳跃**；TUIC 目前没有任何客户端支持跳跃，`VLESS+XHTTP+UDP/H3` 同样只有服务端 DNAT，客户端只连主端口。
  - **CDN / 中转备用**：`VMess+WS+TLS` / `VLESS+WS+TLS` / `VLESS+XHTTP+TCP` / `VLESS+gRPC+TLS`。
  - **高伪装专用**：`NaiveProxy` 必须搭载 CA 签发的真证书（`sslip.io`、ACME 自有域名，或带域名的手动证书，CF 源站证书不算）；第二步可先勾选，证书还是自签时页面会报错并指到第 3 步证书管理改选——Naive 的 TLS 栈没有跳过校验的选项，自签证书必然过不了域名校验。

### 第 3 步：原生 WARP 与特性
1. **原生 WireGuard WARP**：
   - 不安装官方高占用的 `warp-svc`，直接由核心加载 WireGuard 配置。Xray 与 Sing-box 各注册一份独立凭据、互不抢握手；热切换或看门狗恢复时单核探针仍不通，会自动为该核重新注册凭据再试，全程不回滚、不让切换失败。
   - **靶向分流（推荐，`selective`）**：勾选所需应用（如 `ChatGPT/OpenAI`、`Gemini`、`Claude`、`Netflix`、`Disney+`、`TikTok` 等共 11 项），其余正常流量直出 VPS，既不降速又能解锁 AI 与流媒体。另有 `ipv4_warp` / `ipv6_warp`（仅对应栈走 WARP）、`all`（全部走 WARP）、`custom`（自定义域名）、`off`（关闭）可选，部署后可用 `aether warp <模式>` 热切换。
   - **Gemini 专项 IPv6 解析**：开启后可在 Sing-box 中对 Gemini 域名优先走 IPv6（`prefer_ipv6`），减少降智或地区风控概率。
   - **断线守护看门狗**：建议开启。看门狗每 60 秒分别探测 Sing-box（`127.0.0.1:40000`）与 Xray（`127.0.0.1:40001`）的 WARP 出口，某一核连续 3 次失败就只重启该核，两次恢复之间有 600 秒冷却，避免反复重启打断握手。
2. **Cloudflare Argo 隧道**：
   - **单机单隧道防呆设计**：选好 **临时隧道** 或 **固定隧道** 后，必须在下方指定 **1 个承载协议**（服务端会自动剥离该节点 TLS 并将本地端口交给 `cloudflared`；第 2 步选中的其余协议不受影响，依然保留直连 TLS）。关闭隧道（`aether argo off`）会自动恢复承载节点的 TLS 并刷新订阅。
   - **承载协议名单（共 4 个）**：`SB-VMess-WS`、`XR-VMess-WS`、`XR-VLESS-WS` 临时与固定隧道均可承载；`XR-XHTTP-TLS` 仅支持固定隧道（填入自有域名 + Tunnel Token）。`VLESS+gRPC+TLS` 不在承载名单内，保持直连 TLS。临时隧道（`trycloudflare.com`）只支持上面三个 WS 承载。
   - **优选 IP 的作用范围**：第 1 步填的优选 IP/域名只落到承载节点这一条上，其余 TLS 节点仍直连 VPS IP。
3. **TLS 证书策略**：
   - **P-384 自签证书**：最简单、免 80 端口。协议链接会自动附带 `pcs=` 证书 SHA-256 指纹钉扎；**订阅服务将自动以 HTTP 提供**（防止主流客户端拉取自签 HTTPS 订阅报域名校验失败）。订阅链接本身带 192-bit 随机 Token，HTTP 只是免掉证书校验这一层。
   - **`sslip.io` 免域名可信证书**：没有自己域名也想用原生 HTTPS 订阅或 `NaiveProxy` 时的最佳方案，需保证 VPS 具备 IPv4 且 TCP 80 端口空闲。
   - **`Let's Encrypt (acme.sh)`**：自有域名可选 HTTP-01，或 Cloudflare / 阿里云 DNS API 自动续签（DNS 方式不占 80 端口）。部署前务必先给域名加好指向本机的 A 记录。
   - **手动证书**：证书已经在手时用。先把证书和私钥两个文件放到服务器上（比如 `nano /etc/ssl/ac/cert.pem` 贴证书整段保存，`nano /etc/ssl/ac/key.pem` 贴私钥整段保存，再 `chmod 600 /etc/ssl/ac/key.pem`），路径框填这两个文件的位置，不是贴证书内容。第 1 步绑定域名填证书对应的域名。证书必须是 Let's Encrypt 这类公共机构发的；Cloudflare 后台生成的源站证书不行，只有 CF 自己认。用 CF 源站证书这类非公共机构签发的，客户端须开「允许不安全」；Clash、sing-box 订阅和 Naive 用不了这种证书，XHTTP 也连不上。
   - **证书切换与归档**：ACME 证书签发后会在 `/etc/aethercore/certs/acme/<域名>/` 留一份归档。切到自签/手动时，会自动注销该域名的 acme.sh 续签注册（防止 60 天后 cron 把真证书写回、与自签状态错位），归档保留；切回 ACME 时直接从归档恢复证书并重新注册续签，**不重新签发、不消耗 Let's Encrypt 发证名额**。换域名部署同理，旧域名归档仍在，切回来走归档恢复。
4. **UDP 端口跳跃 & 订阅服务**：
   - 勾选多个支持跳跃的 UDP 协议时，设定的端口范围（如 `20000-21000`）会自动拆分成互不重叠的子区间分配给对应协议，服务端以带 `aethercore-hop` 注释的 DNAT 规则实现。再次提醒：客户端真正用得上跳跃的只有 Hysteria2。
   - **订阅服务**（`ac-sub`，默认端口 `25500`）默认生成 192-bit 高强度随机 Token，并对每个来源 IP 做每分钟 60 次限流保护；如果某天发现订阅泄露，执行 `aether sub-reset` 即可秒换新链接，旧链接立即失效。

### 第 4 步：节点参数微调
- 可单独修改每个协议的 **监听端口**、**UUID**、**SNI**、**WS/XHTTP 路径**，或单击右上角 **`×`** 快捷剔除不需要的节点。SNI 框只能填域名、不能填 IP；Argo 承载节点的 SNI 由隧道域名决定，框内禁用。
- **Socks5 的监听地址**：默认 `0.0.0.0`（公网监听，卡片与本步都会有红色明文警告）；选 `127.0.0.1` 则只绑本机回环、不开放防火墙端口、导出地址写 `127.0.0.1`，适合链式代理落地、由前置加密隧道转入的场景。两种监听的安全边界见第四节警示。

### 第 5 步：命令与订阅
- **前两项为真实部署交付物（后四项仅为结构预览）**：第 5 步右侧「节点链接 / Clash Meta / Mihomo / Sing-box / 聚合订阅」四个标签仅展示客户端格式模板（含待生成的服务器 IP、密钥与 Token 占位符），不可直接复制导入。真实可用链接与订阅请在 VPS 运行完脚本后看终端输出，或执行 `aether nodes` / `aether sub` 获取。
- **推荐部署方式**：复制 **「极简一行 SSH 命令」** 贴到 VPS 终端直接回车运行（支持切换 `curl` / `wget`）。运行完成后终端会自动输出全部节点链接与最终订阅 URL。这一行命令同时就是你的配置存档，保存好它，日后反向导入即可还原整套拓扑。
- 若服务器拉取 GitHub Raw 较慢，可切换 **「完整独立部署脚本」** 标签，直接复制或下载脚本上传运行。
- 部署命令与订阅链接都含敏感信息（订阅 Token 在链接路径里），**不要贴到公开场合；截图分享前先打码**。

---

## 三、反向导入：部署命令即配置存档

AetherCore 没有单独的配置文件导出功能，因为**部署命令本身就是配置存档**：第 5 步生成的「极简一行 SSH 命令」里编码了整套拓扑（协议、端口、参数、WARP、Argo、证书、订阅），保存好这一行，日后在任何浏览器打开控制台、粘回第 1 步的反向导入框点 **还原配置**，向导就恢复成当时的完整状态，改完重新生成命令、在 VPS 上重跑即完成变更。忘了保存命令也没关系，在 VPS 上执行 `aether cmd` 随时能打印上次的部署命令。局部参数（`AC_PROTOS="xr-vless-reality:443,sb-hysteria2:8443"` 这类）也可以导入，只恢复写明的那部分，其余保持当前向导状态。

这个设计有三条刻意的安全与连续性保证：

- **来源闸门**：只接受 AetherCore 官方仓库（或你在向导里配置的自有 fork 仓库）生成的命令。来源指向第三方仓库、或混有外部脚本下载执行的命令会被直接拒绝导入；配置内容本身也按与服务端相同的白名单与枚举逐项校验。**拒绝时不写入任何状态**，向导保持导入前的样子，不会出现「导入了一半」的脏状态。
- **订阅 Token 以现行者为准**：旧命令里编码的 Token 永远不会覆盖服务器上现行的订阅 Token。哪怕你拿几个月前、Token 已轮换过的旧命令反向导入再重部署，订阅链接也保持不变，客户端更新订阅即可，不用逐个设备重新导入。想换 Token 是独立动作，用 `aether sub-reset`。
- **身份态保留**：重部署只覆盖配置，Reality 密钥、已签发的证书、WARP 凭据、Argo Token 全部保留，不会因为改个端口就全套换新、把已分发的节点链接作废。

所以**换节点、改参数都不需要卸载**：反向导入旧命令 → 在向导里改协议/端口/参数 → 重新生成命令 → 在 VPS 上直接重跑，就是一次完整的变更，订阅链接不变。只有想把机器彻底清空、换别的部署方式时，才用 `aether del`。

---

## 四、18 种协议安全等级与选型四梯队架构

AetherCore 内置的 18 种协议并非同一防检测级别。建议根据实际网络环境（直连主力 / 中转落地 / 极简加速 / 特殊业务）按以下四梯队合理搭配：

| 安全与抗检测梯队 | 包含协议 | 加密 / 混淆结构说明 | 适用场景 |
| :--- | :--- | :--- | :--- |
| **第一梯队：隐蔽优先主力（9 个）** | • `VLESS+XHTTP+TCP` *(TLS / Argo 模式)*<br>• `VLESS+XHTTP+UDP/H3`<br>• `VLESS+XHTTP+Reality`<br>• `NaiveProxy`<br>• `VLESS+TCP+Reality` *(Xray / Sing-box)*<br>• `AnyTLS` / `Any-Reality`<br>• `Hysteria2` | • **XHTTP 排第一**：SplitHTTP 上下行拆包、能过 CDN/Argo、XMUX 连接形态像浏览器，隐蔽与生态兼顾；支持 HTTP/3 QUIC `force-brutal`。<br>• **NaiveProxy**：复用 Chrome HTTP/2 TLS 协议栈，强制要求 CA 真证书。<br>• **Reality 系列**：借用目标站真实 TLS 证书链并搭配固定流控 `xtls-rprx-vision`（消除 TLS-in-TLS 特征），Xray 版支持可选后量子 **`ML-KEM-768`**；直连场景首选，但 IP 露面，隐蔽排在 XHTTP/Naive 之后。<br>• **AnyTLS / Any-Reality**：通过动态包长填充专门缓解 TLS-in-TLS 检测。<br>• **Hysteria2**：现代 QUIC + `bing.com` 流量伪装回落 + 原生端口跳跃；直连 UDP、IP 露面，按隐蔽排本梯队末尾，但晚高峰速度仍强。 | **日常主力首选**（抗主动探测、抗深度包检测最强） |
| **第二梯队：成熟 TLS + 传输层封装（6 个）** | • `VLESS+WS+TLS`<br>• `VLESS+gRPC+TLS`<br>• `VMess+WS+TLS` *(Xray：`aes-128-gcm`)*<br>• `VMess+WS` *(Sing-box：`auto`)*<br>• `Trojan+TCP+TLS`<br>• `TUIC v5` | • 全程拥有完整 TLS 加密（支持 `sslip.io` / `acme.sh` 真证或 P-384 自签）。<br>• `WS` / `gRPC` / `Trojan` 自身无外层动态长度填充，直连敏感线路的抗检测强度弱于第一梯队；主要优势是客户端通用性——其中 `WS` 系列可接入 Cloudflare Argo 隧道，`VLESS+gRPC+TLS` 与 `Trojan+TCP+TLS` 仅走直连 TLS，不接入 Argo。<br>• `TUIC v5` 为 0-RTT QUIC（仅服务端做 DNAT 端口跳跃，客户端只连主端口）；与 Hysteria2 同为直连 UDP、IP 露面，按隐蔽排靠后，晚高峰速度仍强，日常速度主力照常用。 | **Cloudflare Argo / TLS 中转、多设备兜底备用** |
| **第三梯队：纯现代对称加密（2 个）** | • `Shadowsocks 2022` *(Xray / Sing-box 两版)* | • 采用现代 **`2022-blake3-aes-128-gcm` / `2022-blake3-aes-256-gcm` / `2022-blake3-chacha20-poly1305`** AEAD-2022 套件，无证书依赖、抗重放且极省 CPU。<br>• 没有外层 TLS 或 HTTP 协议伪装壳，直接过敏感防火墙跨境线路时比第一梯队更易受特征干扰。 | **低负载海外互连、非强阻断链路、机场/中转机前置** |
| **第四梯队：明文无加密 / 明文模式（1 个 + 1 个特例）** | • **`Socks5 (xr-socks5)`**<br>• `VLESS+XHTTP+TCP` 将 `TLS 模式` 设为 `none` 且未开 `ML-KEM` | • **`Socks5`**：虽默认启用 `username/password` 账号认证，但**传输层零加密、零混淆、无 TLS 外壳**，公网直接暴露连接特征极易被识别与封锁。<br>• **`XHTTP security=none`**：未同时开启 `ML-KEM-768` 时同样为明文 VLESS over TCP。 | **仅限下方警示用途**（切勿当成普通直连梯子） |

> **Socks5 使用警示与安全边界**：
> - **严禁直接使用 Socks5 从国内公网直连海外 VPS**：明文传输会立即暴露代理特征并导致端口或 IP 被快速阻断。
> - **仅限以下三类特定用途**：① 作为**链式代理的纯净落地机入口**（由前面加密隧道中转进入，此时监听地址建议选 `127.0.0.1` 只绑回环）；② 配合**指纹浏览器 / 自动化业务工具**在安全网络或隧道后接入；③ 本地/信任白名单 IP 转发。
> - 若无上述需求，请在第 2 步保持不勾选 `Socks5`。

---

## 五、客户端导入与订阅收录规则

订阅服务提供四种格式，路径分别为 `/<Token>/base64`、`/<Token>/nodes`、`/<Token>/clash.yaml`、`/<Token>/singbox.json`（`aether sub` 会打印完整链接）。**不同格式对节点的收录范围不同**，这是由目标客户端内核的能力边界决定的自动过滤，不是部署遗漏：

| 订阅格式 | 收录范围 | 自动过滤的节点与原因 |
| :--- | :--- | :--- |
| **聚合 Base64 / 单节点链接** | 全部节点完整收录（部署 18 个即 18 条） | 无过滤。聚合与单节点链接是节点的完整清单。 |
| **Clash Meta / Mihomo**（`clash.yaml`） | 18 个部署时收录 16 条 | `NaiveProxy`：Mihomo 内核暂无 Naive 出站实现，写入配置只会让客户端加载报错，故自动过滤。<br>`Any-Reality`：Mihomo 的 AnyTLS 出站暂不支持 Reality 参数（`reality-opts`），无法表达该节点，故自动过滤。 |
| **Sing-box**（`singbox.json`） | 18 个部署时收录 15 条；开启 ML-KEM-768 时收录 14 条 | 3 条 `XHTTP`（`XR-XHTTP-TLS` / `XR-XHTTP-UDP` / `XR-XHTTP-Reality`）：XHTTP 是 Xray 专有传输，Sing-box 内核尚未实现该传输类型，写入会让整份订阅加载失败，故自动过滤。<br>开启 ML-KEM-768 时 `XR-Reality` 亦过滤：Sing-box 暂不支持 ML-KEM 加密，无法表达该节点的加密参数。 |

**过滤只影响对应格式的订阅**：被过滤的节点本身照常部署、照常监听，在聚合 Base64 订阅与单节点链接中完整保留，换支持该协议的客户端即可使用。部署数量少于 18 时，按同一规则对实际部署集合过滤。

不同订阅路径不仅收录的协议数量不同，**承载的配置深度也不同**：

| 订阅路径 | 配置深度 | 内置能力与特点 |
| :--- | :--- | :--- |
| **`singbox.json`** | 完整运行配置（开箱即用） | • **DNS 防污染**：境外走 `tls://8.8.8.8`（DoT 经主节点 `detour` 解析），国内 `geosite-cn` 走阿里 DoH（`223.5.5.5`），开启 `sniff` 与 `hijack-dns`，并显式设置 `default_domain_resolver: "local"`（兼容 Sing-box 1.14+）。<br>• **入站与测速组**：内置 `mixed-in`（`127.0.0.1:2080`）+ `tun-in` 虚拟网卡、`proxy` 手动组与 `auto-select` 自动测速组。<br>• **分流与 WebRTC 阻断**：私有 IP 与 `geosite-cn` / `geoip-cn`（经代理自动拉取 `.srs`）直连，其余走代理；自动拦截 `stun` 协议/关键字及 UDP `3478` 防止 WebRTC 泄露。导入后客户端内**无需再手动配置路由或 DoH**。 |
| **`clash.yaml`** | 完整规则配置（开箱即用） | • **DNS 防污染**：内置 Mihomo `fake-ip` + 国内 DoH（阿里/腾讯）+ 境外 DoH/DoT `fallback`，并配置 `proxy-server-nameserver` 防节点域名死锁（若你在客户端启用了全局覆写模板，则会优先采用你自己的覆写规则）。<br>• **分组与分流 / WebRTC 阻断**：内置 `Proxy` 手动组与 `Auto` 自动测速组（300 秒周期），私有 IP、`GEOSITE,cn`、`GEOIP,CN` 直连，其余走 `Proxy`；前置拦截 `stun` 与 UDP `3478` 阻断 WebRTC 探测。 |
| **`base64` / `nodes`** | 纯节点 URI 清单 | • **全协议完整收录**：包含 3 条 `XHTTP`、`NaiveProxy`、`Any-Reality`、`ML-KEM-768` 等所有已部署节点，不受单个客户端内核限制。<br>• **不含规则与 DNS**：纯节点列表格式本身不携带路由、DNS/DoH 或 WebRTC 规则；导入 `v2rayN` / `Throne` / `Shadowrocket` 等客户端后，分流与隐私规则由客户端自身设置接管。 |

| 客户端 | 推荐导入方式 | 兼容提醒 |
| :--- | :--- | :--- |
| **v2rayN / Throne** | 复制 **Base64 订阅** 或直接粘贴 **节点链接** | 支持 Xray 全部协议及 XHTTP / Vision / ML-KEM；自签证书下请直接用脚本输出的 `http://...` 订阅地址。 |
| **Clash Verge Rev / Mihomo Party** | 复制 **Clash Meta / Mihomo** 订阅链接 (`clash.yaml`) | 自动包含代理分组与国内外分流规则；需使用 Mihomo 内核以支持 Reality / Hysteria2 / XHTTP / AnyTLS。 |
| **Sing-box (SFI / SFA / SFW)** | 复制 **Sing-box** 订阅链接 (`singbox.json`) | 收录范围见上表；被过滤的节点请改用聚合订阅或单节点链接导入其它客户端。 |
| **Shadowrocket** | 扫描终端或面板生成的链接 / 导入 **Base64 订阅** | 建议在节点列表中优先选用 `VLESS-Reality`、`Hysteria2` 或 `VMess-WS`（Argo）。 |

---

## 六、部署后常用运维命令 (`aether`)

部署完毕后直接输入 `aether` 即可调出命令清单，或使用以下子命令：

```bash
aether status           # 查看全部服务运行状态、内核版本与原生 WARP 双口探针
aether nodes            # 输出所有已部署节点的最新可用分享链接
aether sub              # 查看当前可用的 Base64 / Clash Meta / Mihomo / Sing-box 订阅链接
aether sub-reset        # 立即重置订阅 Token（旧链接立刻失效）
aether warp selective   # 热切换为靶向分流 (可选: selective | ipv4_warp | ipv6_warp | all | custom | off)
aether argo             # 查看当前 Argo 域名；加 off 参数可关闭隧道并自动恢复原节点 TLS
aether update           # 一键同步升级程序代码与 Xray / Sing-box 双核（保留证书、节点、Token、WARP）
aether upgrade          # 仅升级 Xray / Sing-box 内核二进制（支持升级前预检与失败回滚）
aether restart          # 重启全部托管服务 (ac-xray / ac-singbox / ac-argo / ac-sub / ac-warp-watchdog)
aether cmd              # 打印上次部署命令，可粘贴回网页控制台反向导入还原修改
aether del              # 彻底卸载：无条件删净服务、DNAT、放行端口、目录、双核、cloudflared、acme.sh、swap 与 sysctl 调优行
```

`aether del` 是**无条件彻底卸载**，不做所有权区分：5 个服务与单元、DNAT 跳跃规则、防火墙放行端口、`/etc/aethercore` 与 `/opt/aethercore`、Xray / Sing-box / cloudflared 二进制、acme.sh 及其续签 cron、部署创建的 `/swapfile` 与 fstab 行、写入 `/etc/sysctl.conf` 的五项 BBR/TFO 调优行与 `vm.swappiness` 行（swappiness 同时恢复为默认 60），全部删除。机器上若有与其它服务共享的同名组件，也会一并被删——这与部署时的整机接管是同一取舍，部署前请先确认。Cloudflare 账号侧的固定隧道对象不在删除范围内，需自行到 Cloudflare 后台处理。

---

## 七、状态查看与排障指令

先用 `aether status` 看全貌（服务状态、内核版本、WARP 双口探针一次看全），需要深挖时再用下表逐项核对。以下指令都在 VPS 上以 root 执行，可直接复制：

| 要看什么 | 指令 | 正常判读 |
| :--- | :--- | :--- |
| WARP 出口（Sing-box 核） | `curl -4 -s -x "socks5h://127.0.0.1:40000" https://www.cloudflare.com/cdn-cgi/trace \| grep warp` | 输出 `warp=on` 为通；无输出或超时为该核 WARP 未就绪，等看门狗恢复或 `aether restart` |
| WARP 出口（Xray 核） | `curl -4 -s -x "socks5h://127.0.0.1:40001" https://www.cloudflare.com/cdn-cgi/trace \| grep warp` | 同上。双口都 `warp=on` 才算双核 WARP 健康 |
| Argo 当前域名 | `aether argo` | 打印隧道域名；未启用时打印「未启用 Argo」 |
| Argo 服务状态 | `systemctl status ac-argo --no-pager` | `active (running)` 为隧道进程在跑 |
| Argo 服务日志 | `journalctl -u ac-argo -n 50 --no-pager` | 看最近 50 行，有无反复重连/报错 |
| 端口跳跃 DNAT 规则 | `iptables -t nat -nL PREROUTING \| grep aethercore-hop` | 每段跳跃区间一行 DNAT + 真实端口的 RETURN 行；无输出即跳跃未生效（未开启或被清理） |
| 实际监听端口 | `ss -tulnp \| grep -E 'xray\|sing-box\|cloudflared'` | 对照部署的节点端口，确认双核都在监听 |
| 证书与续签注册 | `~/.acme.sh/acme.sh --list` | 域名行带 `Renew` 日期为续签已注册；域名列为空说明注册不完整 |
| 核心服务日志 | `journalctl -xeu ac-xray --no-pager` / `journalctl -xeu ac-singbox --no-pager` | 节点不通、服务起不来时先看这里的报错行 |

> `aether sub` 与 `aether nodes` 的输出含订阅 Token 与节点凭据，截图或发日志求助前务必打码。

---

## 八、常见问题排查

1. **部署后部分节点能通、个别节点不通（`-1`）**
   - 检查云厂商控制台防火墙 / 安全组是否已同时放行 **TCP** 与 **UDP** 对应端口（尤其是 `Hysteria2` / `TUIC` / `XHTTP-UDP` 以及设定的端口跳跃范围）。
   - 执行 `aether status` 查看 `ac-xray` 与 `ac-singbox` 是否均为 `active`；如异常执行 `journalctl -xeu ac-xray --no-pager` 或 `journalctl -xeu ac-singbox --no-pager` 查看日志。
   - 晚高峰（约 20:00–23:00）跨境线路拥塞也会造成间歇性 `-1` 与超时，先换时段或切 Argo 承载节点对比，别急着改配置。
2. **订阅链接在客户端拉取失败**
   - 检查 VPS `25500`（或自定义订阅端口）是否在云安全组放行。
   - **自签证书下不要手动把 `http://` 改成 `https://`**：主流客户端拉订阅不接受自签证书，请直接使用 `aether sub` 打印出的准确协议头（自签走 `http://`，`sslip.io` / `ACME` 走 `https://`）。
   - 拉取过于频繁会触发每 IP 每分钟 60 次限流（HTTP 429），等一分钟再试；Token 失效（404）多半是执行过 `aether sub-reset`，用 `aether sub` 拿新链接重新导入。
3. **订阅泄露了怎么办**
   - 立即执行 `aether sub-reset`：Token 当场更换、旧链接全部失效，再用 `aether sub` 输出的新链接在各客户端重新导入。节点本身与部署命令不受影响。
4. **Argo 临时隧道 VPS 重启后连不上**
   - 临时隧道重启后 `*.trycloudflare.com` 随机域名会刷新，`ac-argo-sync` 会自动同步更新服务端订阅文件。在客户端点击**更新订阅**即可自动切到新域名。如需固定不变的地址，请使用 Cloudflare Zero Trust **固定隧道**。
5. **`sslip.io` 或 `ACME HTTP-01` 申请证书失败**
   - 确认 80 端口未被本机 Nginx / Caddy / 其他面板占用（`ss -tlnp | grep :80`），且安全组入站已开放 TCP 80；同时注意 Let's Encrypt 对同一域名每周最多签发 5 次，频繁重置请切换 DNS API 模式或自签模式测试。
   - 报错含 **NXDOMAIN** 时，是域名在 DNS 里根本没有记录：先到域名 DNS 服务商处添加指向本机公网 IP 的 A 记录（Cloudflare 上用灰云 DNS only，不要开代理），等解析生效后再重新部署。证书归档在时切回 ACME 不重新签发，不受此限。
6. **改配置 / 换节点要不要先卸载**
   - 不要。反向导入旧命令改完、重新生成、直接重跑部署命令即可，订阅链接与身份态全部保留；只有想把机器彻底清空、换别的部署方式时才用 `aether del`。
7. **Socks5 连不上 / 想换 Socks5 密码**
   - 先看当前凭据：`aether nodes` 输出的 `socks://` 链接里，`@` 前面就是 `用户名:密码`；V2rayN 里 Socks5 显示 -1「跳过测试」是它不测 SOCKS 延迟，不是不通，选中当当前代理打开网页或在 Clash 里测即可；也可以在 VPS 上直接看服务端配置 `grep -A8 '"protocol": "socks"' /etc/aethercore/xray.json`。
   - 换密码没有专用指令，走反向导入：旧命令粘回控制台 → 第 4 步 Socks5 卡片的密码框改掉（或点生成换一个随机密码）→ 重新生成命令、在 VPS 上重跑。订阅会自动更新，客户端更新订阅后即用新密码；旧密码随重部署立即失效。
   - 若密码本身没错却连不上，先确认监听地址：选了 `127.0.0.1` 时只绑本机回环，公网直连必然超时，这是设计如此（见第 4 步与第四节警示）。
