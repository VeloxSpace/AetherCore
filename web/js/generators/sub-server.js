/* ======================================================
   AetherCore — Subscription HTTP Server & CLI Snippet
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.generators = AC.generators || {};

  AC.generators.subServer = {
    generate: function(state, linksList, clashYaml, sbSubJson) {
      var lines = [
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
      ];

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
        '  restart) systemctl restart ac-xray ac-singbox ac-argo ac-sub 2>/dev/null || true; echo "[OK] 服务已重启" ;;',
        '  del|uninstall)',
        '    for s in ac-xray ac-singbox ac-argo ac-sub; do systemctl disable --now "$s" 2>/dev/null || true; rm -f "/etc/systemd/system/${s}.service"; done',
        '    systemctl daemon-reload',
        '    rm -rf /etc/aethercore /opt/aethercore /usr/local/xray /usr/local/bin/sing-box /usr/local/bin/xray /usr/local/bin/aether /var/log/aethercore',
        '    echo "[OK] AetherCore 已完整卸载" ;;',
        '  *) echo "AetherCore CLI — 用法: aether {status|nodes|sub|argo|restart|del}" ;;',
        'esac',
        'CLIEOF',
        'chmod +x /usr/local/bin/aether'
      ]);

      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
