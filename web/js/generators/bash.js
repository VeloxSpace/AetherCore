// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Unified-Core Offline Bash Assembler
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.generators = AC.generators || {};

  AC.generators.bash = {
    buildXrayServerConfig: function(state) {
      AC.ensureAllProtoDefaults(state);
      var inbounds = [];
      state.selectedProtocols.forEach(function(id) {
        var p = AC.getProto(id);
        if (p && p.core === 'xray') inbounds.push(p.buildInbound(state.protoConfig[id] || {}, state));
      });
      if (inbounds.length === 0) return null;
      var warpParts = AC.features.warp.buildXrayParts(state);
      if (warpParts.extraInbounds && warpParts.extraInbounds.length) inbounds = inbounds.concat(warpParts.extraInbounds);
      return { log: { loglevel: 'warning' }, inbounds: inbounds, outbounds: warpParts.outbounds, routing: warpParts.routing };
    },

    buildSingboxServerConfig: function(state) {
      AC.ensureAllProtoDefaults(state);
      var inbounds = [];
      state.selectedProtocols.forEach(function(id) {
        var p = AC.getProto(id);
        if (p && p.core === 'singbox') {
          // A builder may return null when the protocol cannot run
          // under the current certificate (e.g. Naive under
          // self-signed): skip it instead of writing a null inbound.
          var ib = p.buildInbound(state.protoConfig[id] || {}, state);
          if (ib) inbounds.push(ib);
        }
      });
      if (inbounds.length === 0) return null;
      var warpParts = AC.features.warp.buildSingboxParts(state);
      if (warpParts.extraInbounds && warpParts.extraInbounds.length > 0) {
        inbounds = inbounds.concat(warpParts.extraInbounds);
      }
      return {
        log: { level: 'warn', timestamp: true },
        inbounds: inbounds,
        endpoints: warpParts.endpoints,
        outbounds: warpParts.outbounds,
        route: warpParts.route
      };
    },

    generate: function(state) {
      AC.ensureAllProtoDefaults(state);
      if (!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(state.repoSlug || 'VeloxSpace/AetherCore')) throw new Error('GitHub 仓库格式无效');
      if (!state.features.sub.token) state.features.sub.token = AC.randomHex(48);

      var xrayCfg = AC.generators.bash.buildXrayServerConfig(state);
      var sbCfg = AC.generators.bash.buildSingboxServerConfig(state);
      var linksList = AC.generators.nodeLinks.generate(state).map(function(x) { return x.link; });
      var clashYaml = AC.generators.clash.generate(state);
      var sbSubJson = AC.generators.singboxSub.generate(state);

      var needXrReality = state.selectedProtocols.some(function(id) { var p = AC.getProto(id); return p && p.core === 'xray' && p.needsRealityKey; });
      var needSbReality = state.selectedProtocols.some(function(id) { var p = AC.getProto(id); return p && p.core === 'singbox' && p.needsRealityKey; });

      var lines = [
        '#!/usr/bin/env bash',
        '# ==============================================================',
        '# AetherCore — 统一双核 + 原生 WireGuard WARP 分流部署脚本',
        '# ==============================================================',
        'set -euo pipefail',
        'umask 077',
        '',
        'AC_DIR="/etc/aethercore"',
        'AC_LOG="/var/log/aethercore/install.log"',
        'VPS_IP=' + AC.shellQuote(state.serverIp || ''),
        'DOMAIN=' + AC.shellQuote(state.domain || ''),
        'CDN_IP=' + AC.shellQuote(state.cdnIp || ''),
        'SUB_TOKEN=' + AC.shellQuote(state.features.sub.token),
        'SUB_PORT=' + AC.shellQuote(state.features.sub.port || 25500),
        '',
        'log_step()  { echo -e "\\n\\033[1;36m>>> $*\\033[0m" | tee -a "$AC_LOG"; }',
        'log_info()  { echo -e "\\033[0;32m[OK]\\033[0m $*" | tee -a "$AC_LOG"; }',
        'log_warn()  { echo -e "\\033[0;33m[WARN]\\033[0m $*" | tee -a "$AC_LOG"; }',
        'log_error() { echo -e "\\033[0;31m[ERR]\\033[0m $*" | tee -a "$AC_LOG"; exit 1; }',
        'open_firewall_port() {',
        '  local spec="$1"',
        '  if command -v ufw >/dev/null 2>&1; then',
        '    if ! ufw status 2>/dev/null | awk \'{print $1}\' | grep -Fxq "$spec"; then ufw allow "$spec" >/dev/null 2>&1 && printf "ufw|%s\\n" "$spec" >> "$AC_DIR/opened_ports.txt" || log_warn "无法放行端口 $spec"; fi',
        '  elif command -v firewall-cmd >/dev/null 2>&1; then',
        '    if ! firewall-cmd --permanent --query-port="$spec" >/dev/null 2>&1; then firewall-cmd --permanent --add-port="$spec" >/dev/null 2>&1 && printf "firewalld|%s\\n" "$spec" >> "$AC_DIR/opened_ports.txt" || log_warn "无法放行端口 $spec"; fi',
        '  else log_warn "未检测到 UFW/firewalld，需手动放行 $spec"; if [ -z "${AC_FW_HINTED:-}" ]; then AC_FW_HINTED=1; log_warn "云厂商机器请去控制台安全组/防火墙放行以上端口；已放行可忽略"; fi; fi',
        '}',
        'start_service() {',
        '  local svc="$1" i=0',
        '  systemctl daemon-reload 2>/dev/null || true',
        '  systemctl enable "$svc" 2>/dev/null || true',
        '  for _ in 1 2 3; do',
        '    systemctl restart "$svc" 2>/dev/null && break',
        '    sleep 2',
        '  done',
        '  while [ "$i" -lt 30 ]; do',
        '    if systemctl is-active --quiet "$svc" 2>/dev/null; then',
        '      log_info "$svc 已启动"',
        '      return 0',
        '    fi',
        '    sleep 2',
        '    i=$((i + 1))',
        '  done',
        '  log_error "$svc 启动失败（60 秒内未进入 active），请执行 systemctl status $svc --no-pager 与 journalctl -xeu $svc --no-pager 查看原因"',
        '}',
        'wait_warp_ready() {',
        '  local port="$1" svc="$2" out="" attempt=0',
        '  for attempt in 1 2 3; do',
        '    for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do',
        '      out=$(curl -4 -s --max-time 5 -x "socks5h://127.0.0.1:${port}" https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null || true)',
        '      case "$out" in *warp=on*) log_info "WARP 探针 ${port} 已通"; return 0;; esac',
        '      sleep 5',
        '    done',
        '    if [ "$attempt" -lt 3 ]; then',
        '      log_warn "WARP 探针 ${port} 第 ${attempt} 轮 60 秒未通，重启 ${svc} 后重试（共 3 轮）"',
        '      systemctl restart "$svc" 2>/dev/null || true',
        '      sleep 8',
        '    fi',
        '  done',
        '  log_warn "WARP 探针 ${port} 3 轮仍未通，Watchdog 将继续尝试恢复"',
        '  return 0',
        '}',
        '',
        '[[ $EUID -eq 0 ]] || log_error "请使用 root 权限运行 (sudo -i)"',
        'install -d -m 700 "$AC_DIR" "${AC_DIR}/sub" "${AC_DIR}/certs"',
        'install -d -m 700 /var/log/aethercore',
        'touch "$AC_LOG" && chmod 600 "$AC_LOG"',
        '',
        AC.features.kernel.generate(state),
        'log_step "初始化系统、TUN 与依赖"',
        'detect_system',
        '$PKG_U >/dev/null 2>&1 || log_error "软件源更新失败"',
        '$PKG_I curl wget unzip tar openssl python3 ca-certificates >/dev/null 2>&1 || log_error "核心依赖安装失败"',
        '$PKG_I jq socat cron iptables >/dev/null 2>&1 || log_warn "部分可选工具安装失败；不影响核心代理服务，但相关管理功能可能受限"',
        'if [ ! -e /dev/net/tun ]; then mkdir -p /dev/net && mknod /dev/net/tun c 10 200 2>/dev/null || true; chmod 0666 /dev/net/tun 2>/dev/null || true; fi',
        'detect_vps_ip',
        "printf '%s\\n' \"$VPS_IP\" > \"${AC_DIR}/vps_ip\" && chmod 600 \"${AC_DIR}/vps_ip\"",
        'if [ -f "${AC_DIR}/opened_ports.txt" ]; then',
        '  while read -r op_spec; do',
        '    [ -n "$op_spec" ] || continue',
        '    case "$op_spec" in',
        '      ufw\\|*) ufw delete allow "${op_spec#ufw|}" >/dev/null 2>&1 || true ;;',
        '      firewalld\\|*) firewall-cmd --permanent --remove-port="${op_spec#firewalld|}" >/dev/null 2>&1 || true ;;',
        '      *) ufw delete allow "$op_spec" >/dev/null 2>&1 || true; firewall-cmd --permanent --remove-port="$op_spec" >/dev/null 2>&1 || true ;;',
        '    esac',
        '  done < "${AC_DIR}/opened_ports.txt"',
        '  rm -f "${AC_DIR}/opened_ports.txt"',
        'fi',
        (xrayCfg ? '' : 'systemctl disable --now ac-xray 2>/dev/null || true; rm -f /etc/systemd/system/ac-xray.service "${AC_DIR}/xray.json" "${AC_DIR}/xray.json.tpl"'),
        (sbCfg ? '' : 'systemctl disable --now ac-singbox 2>/dev/null || true; rm -f /etc/systemd/system/ac-singbox.service "${AC_DIR}/sing-box.json" "${AC_DIR}/sing-box.json.tpl"'),
        (state.features.sub.enabled ? '' : 'systemctl disable --now ac-sub 2>/dev/null || true; rm -f /etc/systemd/system/ac-sub.service "${AC_DIR}/sub_server.py"'),
        'systemctl daemon-reload 2>/dev/null || true',
        ''
      ].filter(function(x) { return x !== undefined; });

      if (state.swapGuard) {
        lines = lines.concat([
          'if [ "$(free -m | awk \'/^Swap:/{print $2}\')" -eq 0 ]; then',
          '  log_step "未检测到 Swap，注入 1GB 防 OOM 虚拟内存"',
          '  (fallocate -l 1G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=1024 >/dev/null 2>&1) && chmod 600 /swapfile && mkswap /swapfile >/dev/null 2>&1 && swapon /swapfile >/dev/null 2>&1 || true',
          '  grep -q "/swapfile" /etc/fstab 2>/dev/null || echo "/swapfile swap swap defaults 0 0" >> /etc/fstab',
          '  sysctl -w vm.swappiness=10 >/dev/null 2>&1 || true',
          'fi',
          ''
        ]);
      }

      if (state.bbr) {
        lines = lines.concat([
          'log_step "应用内存自适应 BBR + TFO 调优"',
          'modprobe tcp_bbr >/dev/null 2>&1 || true',
          'TOT_MEM=$(free -m | awk \'/^Mem:/{print $2}\')',
          'RBUF=$([ "${TOT_MEM:-512}" -ge 2000 ] && echo 33554432 || ([ "${TOT_MEM:-512}" -ge 800 ] && echo 16777216 || echo 8388608))',
          'sed -i \'/net.core.default_qdisc/d; /net.ipv4.tcp_congestion_control/d; /net.ipv4.tcp_fastopen/d; /net.core.rmem_max/d; /net.core.wmem_max/d\' /etc/sysctl.conf 2>/dev/null || true',
          'cat >> /etc/sysctl.conf << SYSEOF',
          'net.core.default_qdisc=fq',
          'net.ipv4.tcp_congestion_control=bbr',
          'net.ipv4.tcp_fastopen=3',
          'net.core.rmem_max=${RBUF}',
          'net.core.wmem_max=${RBUF}',
          'SYSEOF',
          'sysctl -p >/dev/null 2>&1 || true',
          ''
        ]);
      }

      if (xrayCfg) lines.push('install_xray');
      if (sbCfg) lines.push('install_singbox');
      lines.push('');

      lines.push(AC.features.cert.generate(state));
      lines.push(AC.features.warp.generate(state));
      lines.push(AC.features.argo.generate(state));
      lines.push(AC.features.portHop.generate(state));

      lines.push('XR_REALITY_PRIV="" ; XR_REALITY_PUB="" ; XR_VLESS_DEC="none" ; XR_VLESS_ENC="none"');
      lines.push('SB_REALITY_PRIV="" ; SB_REALITY_PUB=""');
      if (needXrReality) {
        lines = lines.concat([
          'if [ -f "${AC_DIR}/xr_reality.key" ]; then',
          '  XR_REALITY_PRIV=$(sed -n \'1p\' "${AC_DIR}/xr_reality.key")',
          '  XR_REALITY_PUB=$(sed -n \'2p\' "${AC_DIR}/xr_reality.key")',
          '  printf \'%s\' "$XR_REALITY_PRIV" | grep -Eq \'^[A-Za-z0-9_-]{43}$\' || log_error "已保存的 Xray Reality 密钥损坏，请删除 ${AC_DIR}/xr_reality.key 后重新部署"',
          '  printf \'%s\' "$XR_REALITY_PUB" | grep -Eq \'^[A-Za-z0-9_-]{43}$\' || log_error "已保存的 Xray Reality 密钥损坏，请删除 ${AC_DIR}/xr_reality.key 后重新部署"',
          '  XR_DERIVED_PUB=$(xray x25519 -i "$XR_REALITY_PRIV" 2>/dev/null | awk -F\': *\' \'/Public[Kk]ey|Public key|Password/{print $2}\' || true)',
          '  [ -n "$XR_DERIVED_PUB" ] || log_error "Xray Reality 公钥派生失败"',
          '  [ "$XR_DERIVED_PUB" = "$XR_REALITY_PUB" ] || log_error "已保存的 Xray Reality 公钥与私钥不匹配，请删除 ${AC_DIR}/xr_reality.key 后重新部署"',
          '  log_info "复用已保存的 Xray Reality 密钥"',
          'else',
          '  XR_KEY_OUT=$(xray x25519 2>/dev/null || true)',
          '  XR_REALITY_PRIV=$(echo "$XR_KEY_OUT" | awk -F\': *\' \'/Private[Kk]ey|Private key/{print $2}\' || true)',
          '  XR_REALITY_PUB=$(echo "$XR_KEY_OUT" | awk -F\': *\' \'/Public[Kk]ey|Public key|Password/{print $2}\' || true)',
          '  [ -n "$XR_REALITY_PRIV" ] && [ -n "$XR_REALITY_PUB" ] || log_error "Xray Reality 密钥生成失败"',
          '  XR_DERIVED_PUB=$(xray x25519 -i "$XR_REALITY_PRIV" 2>/dev/null | awk -F\': *\' \'/Public[Kk]ey|Public key|Password/{print $2}\' || true)',
          '  [ "$XR_DERIVED_PUB" = "$XR_REALITY_PUB" ] || log_error "Xray Reality 公钥与私钥不匹配，拒绝部署"',
          '  printf \'%s\\n%s\\n\' "$XR_REALITY_PRIV" "$XR_REALITY_PUB" > "${AC_DIR}/xr_reality.key" && chmod 600 "${AC_DIR}/xr_reality.key"',
          'fi'
        ]);
      }
      // v17: keys are generated whenever any node needs ML-KEM — the
      // global Step-1 switch, or any XHTTP node with its Vision档 on
      // (AC.needsMlkem). A Vision档 node with no keys would render
      // decryption "none" against a flow=vision link, which Xray
      // rejects; generating here keeps inbound and link in sync.
      // v20.7: an XHTTP node carrying flow=vision with decryption none
      // is rejected by Xray — exactly what a failed vlessenc produces.
      // Fail here with a clear message instead of dying later at
      // `xray run -test` with a bare config error.
      var visionXhttp = (state.selectedProtocols || []).some(function(id) {
        var p = AC.getProto(id);
        if (!p || AC.XHTTP_VISION_IDS.indexOf(id) < 0) return false;
        var c = (state.protoConfig || {})[id] || {};
        if (AC.isXhttpVision(p, c)) return true;
        if (id === 'xr-xhttp-tls' && AC.mlkemFor(p, c, state)) {
          var secMode = c.security || 'auto';
          var useArgo = AC.isArgoProto(p, c, state);
          var useTls = secMode === 'none' ? false : (secMode === 'tls' ? true : !useArgo);
          return !useTls && !useArgo;
        }
        return false;
      });
      if (xrayCfg && AC.needsMlkem(state)) {
        lines = lines.concat([
          'XR_PQ_OUT=$(xray vlessenc 2>/dev/null || true)',
          'XR_VLESS_DEC=$(echo "$XR_PQ_OUT" | awk -F\'"\' \'/decryption/{v=$4} END{print v}\')',
          'XR_VLESS_ENC=$(echo "$XR_PQ_OUT" | awk -F\'"\' \'/encryption/{v=$4} END{print v}\')',
          '[ -n "$XR_VLESS_DEC" ] && [ -n "$XR_VLESS_ENC" ] || { log_warn "当前 Xray 不支持 ML-KEM-768，回退 none"; XR_VLESS_DEC="none"; XR_VLESS_ENC="none"; }'
        ]);
        if (visionXhttp) {
          lines.push('[ "$XR_VLESS_DEC" = "none" ] && log_error "Xray lacks ML-KEM-768 (vlessenc) but an XHTTP Vision node is selected: upgrade Xray or turn off Vision"');
        }
      }
      if (needSbReality) {
        lines = lines.concat([
          'if [ -f "${AC_DIR}/sb_reality.key" ]; then',
          '  SB_REALITY_PRIV=$(sed -n \'1p\' "${AC_DIR}/sb_reality.key")',
          '  SB_REALITY_PUB=$(sed -n \'2p\' "${AC_DIR}/sb_reality.key")',
          '  printf \'%s\' "$SB_REALITY_PRIV" | grep -Eq \'^[A-Za-z0-9_-]{43}$\' || log_error "已保存的 Sing-box Reality 密钥损坏，请删除 ${AC_DIR}/sb_reality.key 后重新部署"',
          '  printf \'%s\' "$SB_REALITY_PUB" | grep -Eq \'^[A-Za-z0-9_-]{43}$\' || log_error "已保存的 Sing-box Reality 密钥损坏，请删除 ${AC_DIR}/sb_reality.key 后重新部署"',
          '  SB_DERIVED_PUB=; if command -v xray >/dev/null 2>&1; then SB_DERIVED_PUB=$(xray x25519 -i "$SB_REALITY_PRIV" 2>/dev/null | awk -F\': *\' \'/Public[Kk]ey|Public key|Password/{print $2}\' || true); fi',
          '  if [ -n "$SB_DERIVED_PUB" ]; then [ "$SB_DERIVED_PUB" = "$SB_REALITY_PUB" ] || log_error "已保存的 Sing-box Reality 公钥与私钥不匹配，请删除 ${AC_DIR}/sb_reality.key 后重新部署"; else log_warn "Sing-box Reality 公钥无法派生，跳过自检，沿用已保存密钥"; fi',
          '  log_info "复用已保存的 Sing-box Reality 密钥"',
          'else',
          '  SB_KEY_OUT=$(sing-box generate reality-keypair 2>/dev/null || true)',
          '  SB_REALITY_PRIV=$(echo "$SB_KEY_OUT" | awk -F\': *\' \'/PrivateKey/{print $2}\' || true)',
          '  SB_REALITY_PUB=$(echo "$SB_KEY_OUT" | awk -F\': *\' \'/PublicKey/{print $2}\' || true)',
          '  [ -n "$SB_REALITY_PRIV" ] && [ -n "$SB_REALITY_PUB" ] || log_error "Sing-box Reality 密钥生成失败"',
          '  SB_DERIVED_PUB=; if command -v xray >/dev/null 2>&1; then SB_DERIVED_PUB=$(xray x25519 -i "$SB_REALITY_PRIV" 2>/dev/null | awk -F\': *\' \'/Public[Kk]ey|Public key|Password/{print $2}\' || true); fi',
          '  if [ -n "$SB_DERIVED_PUB" ]; then [ "$SB_DERIVED_PUB" = "$SB_REALITY_PUB" ] || log_error "Sing-box Reality 公钥与私钥不匹配，拒绝部署"; else log_warn "Sing-box Reality 公钥无法派生，跳过自检"; fi',
          '  printf \'%s\\n%s\\n\' "$SB_REALITY_PRIV" "$SB_REALITY_PUB" > "${AC_DIR}/sb_reality.key" && chmod 600 "${AC_DIR}/sb_reality.key"',
          'fi'
        ]);
      }
      lines.push('');

      lines = lines.concat([
        'cat > "${AC_DIR}/state.json" << \'ACSTATEEOF\'',
        JSON.stringify({ nodePrefix: state.nodePrefix, domain: state.domain, cdnIp: state.cdnIp, warp: state.features.warp, argo: state.features.argo, portHop: state.features.portHop, sub: state.features.sub, selectedProtocols: state.selectedProtocols }, null, 2),
        'ACSTATEEOF',
        'chmod 600 "${AC_DIR}/state.json"',
        ''
      ]);

      if (xrayCfg) {
        lines = lines.concat([
          'log_step "写入统一 Xray 配置 (${AC_DIR}/xray.json)"',
          'cat > "${AC_DIR}/xray.json.tpl" << \'XRJSONEOF\'',
          JSON.stringify(xrayCfg, null, 2),
          'XRJSONEOF',
          'XR_REALITY_PRIV="$XR_REALITY_PRIV" XR_VLESS_DEC="$XR_VLESS_DEC" python3 - << \'PYXR\'',
          'import json, os',
          'raw = open("/etc/aethercore/xray.json.tpl", encoding="utf-8").read()',
          'raw = raw.replace("__XR_REALITY_PRIV__", os.environ.get("XR_REALITY_PRIV", "")).replace("__XR_VLESS_DEC__", os.environ.get("XR_VLESS_DEC", "none"))',
          'cert_dom = ""',
          'try: cert_dom = open("/etc/aethercore/cert_domain").read().strip()',
          'except Exception: pass',
          'raw = raw.replace("__CERT_DOMAIN__", cert_dom)',
          'cfg = json.loads(raw)',
          'warp_file = "/etc/aethercore/warp_xr.json" if os.path.exists("/etc/aethercore/warp_xr.json") else "/etc/aethercore/warp.json"',
          'if os.path.exists(warp_file):',
          '    w = json.load(open(warp_file))',
          '    for ob in cfg.get("outbounds", []):',
          '        if ob.get("tag") == "warp":',
          '            ob["settings"]["secretKey"] = w["priv"]',
          '            ob["settings"]["address"] = [w["addr4"] + "/32", w["addr6"] + "/128"]',
          '            ob["settings"]["reserved"] = w["reserved"]',
          'else:',
          '    cfg["outbounds"] = [ob for ob in cfg.get("outbounds", []) if ob.get("tag") != "warp"]',
          '    cfg["inbounds"] = [ib for ib in cfg.get("inbounds", []) if ib.get("tag") != "warp-probe-in"]',
          '    cfg["routing"]["rules"] = [r for r in cfg.get("routing", {}).get("rules", []) if r.get("outboundTag") != "warp"]',
          'fd = os.open("/etc/aethercore/xray.json", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)',
          'with os.fdopen(fd, "w") as f: json.dump(cfg, f, indent=2)',
          'PYXR',
          'xray run -test -c "${AC_DIR}/xray.json" >/dev/null || log_error "Xray 配置校验失败"',
          'cat > /etc/systemd/system/ac-xray.service << \'XRSVCEOF\'',
          '[Unit]\nDescription=AetherCore Unified Xray Service\nAfter=network.target',
          '[Service]\nType=simple\nOOMScoreAdjust=-1000\nExecStart=/usr/local/bin/xray run -c /etc/aethercore/xray.json\nRestart=always\nRestartSec=1\nLimitNOFILE=1048576',
          '[Install]\nWantedBy=multi-user.target',
          'XRSVCEOF',
          'start_service ac-xray',
          'log_info "统一 Xray 服务已启动 (ac-xray)"',
          ''
        ]);
      }

      if (sbCfg) {
        lines = lines.concat([
          'log_step "写入统一 Sing-box 配置 (${AC_DIR}/sing-box.json)"',
          'cat > "${AC_DIR}/sing-box.json.tpl" << \'SBJSONEOF\'',
          JSON.stringify(sbCfg, null, 2),
          'SBJSONEOF',
          'SB_REALITY_PRIV="$SB_REALITY_PRIV" python3 - << \'PYSB\'',
          'import json, os, subprocess, re',
          'raw = open("/etc/aethercore/sing-box.json.tpl", encoding="utf-8").read().replace("__SB_REALITY_PRIV__", os.environ.get("SB_REALITY_PRIV", ""))',
          'cert_dom = ""',
          'try: cert_dom = open("/etc/aethercore/cert_domain").read().strip()',
          'except Exception: pass',
          'raw = raw.replace("__CERT_DOMAIN__", cert_dom)',
          'cfg = json.loads(raw)',
          'ver_out = subprocess.check_output(["/usr/local/bin/sing-box", "version"], text=True)',
          'm = re.search(r"(\\d+)\\.(\\d+)", ver_out)',
          'is_v11 = bool(m and (int(m.group(1)) > 1 or (int(m.group(1)) == 1 and int(m.group(2)) >= 11)))',
          'warp_file = "/etc/aethercore/warp_sb.json" if os.path.exists("/etc/aethercore/warp_sb.json") else "/etc/aethercore/warp.json"',
          'if os.path.exists(warp_file):',
          '    w = json.load(open(warp_file))',
          '    for ep in cfg.get("endpoints", []):',
          '        if ep.get("tag") == "warp-out":',
          '            ep["private_key"] = w["priv"]',
          '            ep["address"] = [w["addr4"] + "/32", w["addr6"] + "/128"]',
          '            ep["peers"][0]["reserved"] = w["reserved"]',
          '    if not is_v11 and cfg.get("endpoints"):',
          '        ep = cfg.pop("endpoints")[0]',
          '        cfg["outbounds"].append({"type": "wireguard", "tag": "warp-out", "server": ep["peers"][0]["address"], "server_port": ep["peers"][0]["port"], "local_address": ep["address"], "private_key": ep["private_key"], "peer_public_key": ep["peers"][0]["public_key"], "reserved": ep["peers"][0]["reserved"], "mtu": 1280})',
          'else:',
          '    cfg.pop("endpoints", None)',
          '    cfg["inbounds"] = [ib for ib in cfg.get("inbounds", []) if ib.get("tag") != "warp-probe-in"]',
          '    cfg["route"]["rules"] = [r for r in cfg.get("route", {}).get("rules", []) if r.get("outbound") != "warp-out"]',
          '    cfg["route"]["final"] = "direct"',
          'if not is_v11:',
          '    for r in cfg.get("route", {}).get("rules", []):',
          '        if r.get("action") == "reject": r.pop("action", None); r["outbound"] = "block"',
          '    cfg["route"]["rules"] = [r for r in cfg.get("route", {}).get("rules", []) if r.get("action") not in ("sniff", "resolve")]',
          '    if not any(o.get("tag") == "block" for o in cfg.get("outbounds", [])):',
          '        cfg["outbounds"].append({"type": "block", "tag": "block"})',
          'fd = os.open("/etc/aethercore/sing-box.json", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)',
          'with os.fdopen(fd, "w") as f: json.dump(cfg, f, indent=2)',
          'PYSB',
          'sing-box check -c "${AC_DIR}/sing-box.json" || log_error "Sing-box 配置校验失败"',
          'cat > /etc/systemd/system/ac-singbox.service << \'SBSVCEOF\'',
          '[Unit]\nDescription=AetherCore Unified Sing-box Service\nAfter=network.target',
          '[Service]\nType=simple\nOOMScoreAdjust=-1000\nExecStart=/usr/local/bin/sing-box run -c /etc/aethercore/sing-box.json\nRestart=always\nRestartSec=1\nLimitNOFILE=1048576',
          '[Install]\nWantedBy=multi-user.target',
          'SBSVCEOF',
          'start_service ac-singbox',
          'log_info "统一 Sing-box 服务已启动 (ac-singbox)"',
          ''
        ]);
      }

      if (state.firewall) {
        lines.push('log_step "配置防火墙端口放行"');
        lines.push(': > "${AC_DIR}/opened_ports.txt"');
        state.selectedProtocols.forEach(function(id) {
          var p = AC.getProto(id);
          if (!p) return;
          // No inbound is deployed for a protocol gated off by the
          // certificate (Naive under self-signed), so no port either.
          if (id === 'sb-naive' && !AC.hasRealCert(state)) return;
          // A loopback-only Socks5 inbound is unreachable from outside;
          // opening its port would only leave a useless firewall rule.
          if (id === 'xr-socks5' && (state.protoConfig[id] || {}).listen === '127.0.0.1') return;
          var port = Number((state.protoConfig[id] || {}).port || p.defaultPort);
          var isArgoLocal = AC.isArgoProto(p, state.protoConfig[id] || {}, state);
          if (isArgoLocal) return;
          lines.push('open_firewall_port ' + port + '/tcp');
          lines.push('open_firewall_port ' + port + '/udp');
        });
        if (state.features.sub.enabled) {
          var subP = Number(state.features.sub.port || 25500);
          lines.push('open_firewall_port ' + subP + '/tcp');
        }
        lines.push('ufw reload 2>/dev/null || firewall-cmd --reload 2>/dev/null || true', '');
      }

      lines.push(AC.generators.subServer.generate(state, linksList, clashYaml, sbSubJson));
      if (state.features.warp.enabled && (xrayCfg || sbCfg)) {
        var warpWait = ['log_step "检查原生 WARP 出口就绪"'];
        if (xrayCfg) warpWait.push('wait_warp_ready 40001 ac-xray');
        if (sbCfg) warpWait.push('wait_warp_ready 40000 ac-singbox');
        lines = lines.concat(warpWait);
      }
      lines.push('', 'chmod -R go-rwx "${AC_DIR}" /var/log/aethercore 2>/dev/null || true', 'chmod 600 "${AC_DIR}/state.json" "${AC_DIR}/raw_cfg.json" "${AC_DIR}/warp.json" "${AC_DIR}/warp_sb.json" "${AC_DIR}/warp_xr.json" "${AC_DIR}/deploy.sh" 2>/dev/null || true', 'log_step "AetherCore 部署完成"', 'cat "${AC_DIR}/nodes.txt"', 'echo ""', 'aether sub 2>/dev/null || true', 'rm -f "${AC_DIR}/deploy.sh"');
      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
