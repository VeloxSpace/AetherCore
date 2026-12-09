/* ======================================================
   AetherCore — Unified-Core Full Offline Bash Generator
   1 ac-xray + 1 ac-singbox + 1 ac-argo + Dynamic Sub + aether CLI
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
      return {
        log: { loglevel: 'warning' },
        inbounds: inbounds,
        outbounds: warpParts.outbounds,
        routing: warpParts.routing
      };
    },

    buildSingboxServerConfig: function(state) {
      AC.ensureAllProtoDefaults(state);
      var inbounds = [];
      state.selectedProtocols.forEach(function(id) {
        var p = AC.getProto(id);
        if (p && p.core === 'singbox') inbounds.push(p.buildInbound(state.protoConfig[id] || {}, state));
      });
      if (inbounds.length === 0) return null;
      var warpParts = AC.features.warp.buildSingboxParts(state);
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
      if (!state.features.sub.token) state.features.sub.token = AC.randomHex(12);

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
        '',
        'AC_DIR="/etc/aethercore"',
        'AC_LOG="/var/log/aethercore/install.log"',
        'VPS_IP="' + (state.serverIp || '') + '"',
        'DOMAIN="' + (state.domain || '') + '"',
        'CDN_IP="' + (state.cdnIp || '') + '"',
        'SUB_TOKEN="' + state.features.sub.token + '"',
        'SUB_PORT="' + (state.features.sub.port || 25500) + '"',
        '',
        'log_step()  { echo -e "\\n\\033[1;36m>>> $*\\033[0m" | tee -a "$AC_LOG"; }',
        'log_info()  { echo -e "\\033[0;32m[OK]\\033[0m $*" | tee -a "$AC_LOG"; }',
        'log_warn()  { echo -e "\\033[0;33m[WARN]\\033[0m $*" | tee -a "$AC_LOG"; }',
        'log_error() { echo -e "\\033[0;31m[ERR]\\033[0m $*" | tee -a "$AC_LOG"; exit 1; }',
        '',
        '[[ $EUID -eq 0 ]] || log_error "请使用 root 权限运行 (sudo -i)"',
        'mkdir -p "$AC_DIR" "${AC_DIR}/sub" "${AC_DIR}/certs" /var/log/aethercore',
        'touch "$AC_LOG"',
        '',
        AC.features.kernel.generate(state),
        'log_step "初始化系统与依赖"',
        'detect_system',
        '$PKG_U >/dev/null 2>&1 || true',
        '$PKG_I curl wget unzip tar openssl python3 >/dev/null 2>&1 || true',
        'detect_vps_ip',
        ''
      ];

      if (state.bbr) {
        lines = lines.concat([
          'if ! sysctl -n net.ipv4.tcp_congestion_control 2>/dev/null | grep -q bbr; then',
          '  grep -q "net.core.default_qdisc=fq" /etc/sysctl.conf 2>/dev/null || echo "net.core.default_qdisc=fq" >> /etc/sysctl.conf',
          '  grep -q "net.ipv4.tcp_congestion_control=bbr" /etc/sysctl.conf 2>/dev/null || echo "net.ipv4.tcp_congestion_control=bbr" >> /etc/sysctl.conf',
          '  sysctl -p >/dev/null 2>&1 || true',
          '  log_info "TCP BBR 已启用"',
          'fi',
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

      lines.push('XR_REALITY_PRIV="" ; XR_REALITY_PUB=""');
      lines.push('SB_REALITY_PRIV="" ; SB_REALITY_PUB=""');
      if (needXrReality) {
        lines = lines.concat([
          'XR_KEY_OUT=$(xray x25519 2>/dev/null || true)',
          'XR_REALITY_PRIV=$(echo "$XR_KEY_OUT" | awk -F\': *\' \'/Private[Kk]ey|Private key/{print $2; exit}\')',
          'XR_REALITY_PUB=$(echo "$XR_KEY_OUT" | awk -F\': *\' \'/Public[Kk]ey|Public key|Password/{print $2; exit}\')',
          '[ -n "$XR_REALITY_PRIV" ] && [ -n "$XR_REALITY_PUB" ] || log_error "Xray Reality 密钥生成失败"'
        ]);
      }
      if (needSbReality) {
        lines = lines.concat([
          'SB_KEY_OUT=$(sing-box generate reality-keypair 2>/dev/null || true)',
          'SB_REALITY_PRIV=$(echo "$SB_KEY_OUT" | awk -F\': *\' \'/PrivateKey/{print $2; exit}\')',
          'SB_REALITY_PUB=$(echo "$SB_KEY_OUT" | awk -F\': *\' \'/PublicKey/{print $2; exit}\')',
          '[ -n "$SB_REALITY_PRIV" ] && [ -n "$SB_REALITY_PUB" ] || log_error "Sing-box Reality 密钥生成失败"'
        ]);
      }
      lines.push('');

      var stateSnapshot = JSON.stringify({
        nodePrefix: state.nodePrefix, domain: state.domain, cdnIp: state.cdnIp,
        warp: state.features.warp, argo: state.features.argo, portHop: state.features.portHop,
        sub: state.features.sub, selectedProtocols: state.selectedProtocols
      }, null, 2);
      lines = lines.concat([
        'cat > "${AC_DIR}/state.json" << \'ACSTATEEOF\'',
        stateSnapshot,
        'ACSTATEEOF',
        ''
      ]);

      if (xrayCfg) {
        lines = lines.concat([
          'log_step "写入统一 Xray 配置 (${AC_DIR}/xray.json)"',
          'cat > "${AC_DIR}/xray.json.tpl" << \'XRJSONEOF\'',
          JSON.stringify(xrayCfg, null, 2),
          'XRJSONEOF',
          'XR_REALITY_PRIV="$XR_REALITY_PRIV" python3 - << \'PYXR\'',
          'import json, os',
          'raw = open("/etc/aethercore/xray.json.tpl").read().replace("__XR_REALITY_PRIV__", os.environ.get("XR_REALITY_PRIV", ""))',
          'cfg = json.loads(raw)',
          'if os.path.exists("/etc/aethercore/warp.json"):',
          '    w = json.load(open("/etc/aethercore/warp.json"))',
          '    for ob in cfg.get("outbounds", []):',
          '        if ob.get("tag") == "warp":',
          '            ob["settings"]["secretKey"] = w["priv"]',
          '            ob["settings"]["address"] = [w["addr4"] + "/32", w["addr6"] + "/128"]',
          '            ob["settings"]["reserved"] = w["reserved"]',
          'json.dump(cfg, open("/etc/aethercore/xray.json", "w"), indent=2)',
          'PYXR',
          'xray run -test -c "${AC_DIR}/xray.json" >/dev/null || log_error "Xray 配置校验失败"',
          'cat > /etc/systemd/system/ac-xray.service << \'XRSVCEOF\'',
          '[Unit]',
          'Description=AetherCore Unified Xray Service',
          'After=network.target',
          '[Service]',
          'Type=simple',
          'ExecStart=/usr/local/bin/xray run -c /etc/aethercore/xray.json',
          'Restart=always',
          'RestartSec=3',
          'LimitNOFILE=1048576',
          '[Install]',
          'WantedBy=multi-user.target',
          'XRSVCEOF',
          'systemctl daemon-reload && systemctl enable --now ac-xray',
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
          'raw = open("/etc/aethercore/sing-box.json.tpl").read().replace("__SB_REALITY_PRIV__", os.environ.get("SB_REALITY_PRIV", ""))',
          'cfg = json.loads(raw)',
          'ver_out = subprocess.check_output(["/usr/local/bin/sing-box", "version"], text=True)',
          'm = re.search(r"(\\d+)\\.(\\d+)", ver_out)',
          'is_v11 = bool(m and (int(m.group(1)) > 1 or (int(m.group(1)) == 1 and int(m.group(2)) >= 11)))',
          'if os.path.exists("/etc/aethercore/warp.json"):',
          '    w = json.load(open("/etc/aethercore/warp.json"))',
          '    for ep in cfg.get("endpoints", []):',
          '        if ep.get("tag") == "warp-out":',
          '            ep["private_key"] = w["priv"]',
          '            ep["address"] = [w["addr4"] + "/32", w["addr6"] + "/128"]',
          '            ep["peers"][0]["reserved"] = w["reserved"]',
          '    if not is_v11 and cfg.get("endpoints"):',
          '        ep = cfg.pop("endpoints")[0]',
          '        cfg["outbounds"].append({',
          '            "type": "wireguard", "tag": "warp-out",',
          '            "server": ep["peers"][0]["address"], "server_port": ep["peers"][0]["port"],',
          '            "local_address": ep["address"], "private_key": ep["private_key"],',
          '            "peer_public_key": ep["peers"][0]["public_key"],',
          '            "reserved": ep["peers"][0]["reserved"], "mtu": 1280',
          '        })',
          'else:',
          '    cfg.pop("endpoints", None)',
          'if not is_v11:',
          '    for r in cfg.get("route", {}).get("rules", []):',
          '        if r.get("action") == "reject":',
          '            r.pop("action", None); r["outbound"] = "block"',
          '    if not any(o.get("tag") == "block" for o in cfg.get("outbounds", [])):',
          '        cfg["outbounds"].append({"type": "block", "tag": "block"})',
          'json.dump(cfg, open("/etc/aethercore/sing-box.json", "w"), indent=2)',
          'PYSB',
          'sing-box check -c "${AC_DIR}/sing-box.json" || log_error "Sing-box 配置校验失败"',
          'cat > /etc/systemd/system/ac-singbox.service << \'SBSVCEOF\'',
          '[Unit]',
          'Description=AetherCore Unified Sing-box Service',
          'After=network.target',
          '[Service]',
          'Type=simple',
          'ExecStart=/usr/local/bin/sing-box run -c /etc/aethercore/sing-box.json',
          'Restart=always',
          'RestartSec=3',
          'LimitNOFILE=1048576',
          '[Install]',
          'WantedBy=multi-user.target',
          'SBSVCEOF',
          'systemctl daemon-reload && systemctl enable --now ac-singbox',
          'log_info "统一 Sing-box 服务已启动 (ac-singbox)"',
          ''
        ]);
      }

      if (state.firewall) {
        lines.push('log_step "配置防火墙端口放行"');
        state.selectedProtocols.forEach(function(id) {
          var p = AC.getProto(id);
          if (!p) return;
          var port = Number((state.protoConfig[id] || {}).port || p.defaultPort);
          lines.push('(ufw allow ' + port + '/tcp && ufw allow ' + port + '/udp) 2>/dev/null || (firewall-cmd --permanent --add-port=' + port + '/tcp --add-port=' + port + '/udp) 2>/dev/null || true');
        });
        if (state.features.sub.enabled) {
          lines.push('ufw allow ' + (state.features.sub.port || 25500) + '/tcp 2>/dev/null || firewall-cmd --permanent --add-port=' + (state.features.sub.port || 25500) + '/tcp 2>/dev/null || true');
        }
        lines.push('ufw reload 2>/dev/null || firewall-cmd --reload 2>/dev/null || true');
        lines.push('');
      }

      lines = lines.concat([
        'log_step "生成客户端节点链接与订阅文件"',
        'cat > "${AC_DIR}/sub/nodes.tpl" << \'NODESEOF\'',
        linksList.join('\n'),
        'NODESEOF',
        'cat > "${AC_DIR}/sub/clash.tpl" << \'CLASHEOF\'',
        clashYaml,
        'CLASHEOF',
        'cat > "${AC_DIR}/sub/singbox.tpl" << \'SBSUBEOF\'',
        sbSubJson,
        'SBSUBEOF',
        'ARGO_DOM=$(cat "${AC_DIR}/argo_domain" 2>/dev/null || true)',
        'VPS_IP="$VPS_IP" ARGO_DOM="$ARGO_DOM" XR_REALITY_PUB="$XR_REALITY_PUB" SB_REALITY_PUB="$SB_REALITY_PUB" python3 - << \'PYSUB\'',
        'import base64, os',
        'repl = {',
        '    "VPS_IP": os.environ.get("VPS_IP", ""),',
        '    "__ARGO_DOMAIN__": os.environ.get("ARGO_DOM") or os.environ.get("VPS_IP", ""),',
        '    "__XR_REALITY_PUB__": os.environ.get("XR_REALITY_PUB", ""),',
        '    "__SB_REALITY_PUB__": os.environ.get("SB_REALITY_PUB", "")',
        '}',
        'def render(src, dst):',
        '    txt = open(src).read()',
        '    for k, v in repl.items(): txt = txt.replace(k, v)',
        '    open(dst, "w").write(txt)',
        '    return txt',
        'nodes_txt = render("/etc/aethercore/sub/nodes.tpl", "/etc/aethercore/nodes.txt")',
        'render("/etc/aethercore/sub/clash.tpl", "/etc/aethercore/sub/clash.yaml")',
        'render("/etc/aethercore/sub/singbox.tpl", "/etc/aethercore/sub/singbox.json")',
        'open("/etc/aethercore/sub/base64.txt", "w").write(base64.b64encode(nodes_txt.encode()).decode())',
        'PYSUB',
        ''
      ]);

      if (state.features.sub.enabled) {
        lines = lines.concat([
          'log_step "启动订阅托管服务 (端口 ${SUB_PORT})"',
          'cat > "${AC_DIR}/sub_server.py" << \'PYSUBSRV\'',
          '#!/usr/bin/env python3',
          'import http.server, os',
          'TOKEN = os.environ.get("SUB_TOKEN", "")',
          'PORT = int(os.environ.get("SUB_PORT", "25500"))',
          'FILES = {',
          '    f"/{TOKEN}/base64": ("text/plain; charset=utf-8", "/etc/aethercore/sub/base64.txt"),',
          '    f"/{TOKEN}/nodes": ("text/plain; charset=utf-8", "/etc/aethercore/nodes.txt"),',
          '    f"/{TOKEN}/clash.yaml": ("text/yaml; charset=utf-8", "/etc/aethercore/sub/clash.yaml"),',
          '    f"/{TOKEN}/singbox.json": ("application/json; charset=utf-8", "/etc/aethercore/sub/singbox.json"),',
          '}',
          'class H(http.server.BaseHTTPRequestHandler):',
          '    def do_GET(self):',
          '        p = self.path.split("?")[0]',
          '        if p not in FILES or not os.path.exists(FILES[p][1]):',
          '            self.send_response(404); self.end_headers(); return',
          '        ctype, fpath = FILES[p]',
          '        data = open(fpath, "rb").read()',
          '        self.send_response(200)',
          '        self.send_header("Content-Type", ctype)',
          '        self.send_header("Content-Length", str(len(data)))',
          '        self.end_headers()',
          '        self.wfile.write(data)',
          '    def log_message(self, *a): pass',
          'http.server.ThreadingHTTPServer(("0.0.0.0", PORT), H).serve_forever()',
          'PYSUBSRV',
          'cat > /etc/systemd/system/ac-sub.service << SUBSVC',
          '[Unit]',
          'Description=AetherCore Subscription Server',
          'After=network.target',
          '[Service]',
          'Type=simple',
          'Environment=SUB_TOKEN=${SUB_TOKEN}',
          'Environment=SUB_PORT=${SUB_PORT}',
          'ExecStart=/usr/bin/python3 /etc/aethercore/sub_server.py',
          'Restart=always',
          '[Install]',
          'WantedBy=multi-user.target',
          'SUBSVC',
          'systemctl daemon-reload && systemctl enable --now ac-sub',
          ''
        ]);
      }

      lines = lines.concat([
        'cat > /usr/local/bin/aether << \'CLIEOF\'',
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        'AC_DIR="/etc/aethercore"',
        'cmd="${1:-menu}"',
        'case "$cmd" in',
        '  status)',
        '    for s in ac-xray ac-singbox ac-argo ac-sub; do',
        '      systemctl list-unit-files | grep -q "^${s}.service" && echo "$s: $(systemctl is-active $s || true)"',
        '    done ;;',
        '  nodes) cat "${AC_DIR}/nodes.txt" ;;',
        '  sub)',
        '    ip=$(curl -s4 --max-time 4 https://api4.ipify.org 2>/dev/null || echo "YOUR_VPS_IP")',
        '    tok=$(python3 -c "import json;print(json.load(open(\'/etc/aethercore/state.json\'))[\'sub\'][\'token\'])")',
        '    port=$(python3 -c "import json;print(json.load(open(\'/etc/aethercore/state.json\'))[\'sub\'][\'port\'])")',
        '    echo "Base64:   http://${ip}:${port}/${tok}/base64"',
        '    echo "Clash:    http://${ip}:${port}/${tok}/clash.yaml"',
        '    echo "Sing-box: http://${ip}:${port}/${tok}/singbox.json" ;;',
        '  argo) cat "${AC_DIR}/argo_domain" 2>/dev/null || echo "未启用 Argo" ;;',
        '  restart)',
        '    systemctl restart ac-xray ac-singbox ac-argo ac-sub 2>/dev/null || true',
        '    echo "[OK] 服务已重启" ;;',
        '  del|uninstall)',
        '    for s in ac-xray ac-singbox ac-argo ac-sub; do systemctl disable --now "$s" 2>/dev/null || true; rm -f "/etc/systemd/system/${s}.service"; done',
        '    systemctl daemon-reload',
        '    rm -rf /etc/aethercore /opt/aethercore /usr/local/xray /usr/local/bin/sing-box /usr/local/bin/xray /usr/local/bin/aether /var/log/aethercore',
        '    echo "[OK] AetherCore 已完整卸载" ;;',
        '  *) echo "AetherCore CLI — 用法: aether {status|nodes|sub|argo|restart|del}" ;;',
        'esac',
        'CLIEOF',
        'chmod +x /usr/local/bin/aether',
        '',
        'log_step "AetherCore 部署完成"',
        'cat "${AC_DIR}/nodes.txt"',
        'echo ""',
        'aether sub 2>/dev/null || true'
      ]);

      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
