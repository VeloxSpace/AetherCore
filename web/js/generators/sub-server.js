// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — HTTPS-Capable Subscription Server & CLI Snippet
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
        'CERT_DOM=$(cat "${AC_DIR}/cert_domain" 2>/dev/null || true)',
        'VPS_IP="$VPS_IP" ARGO_DOM="$ARGO_DOM" CERT_DOM="$CERT_DOM" XR_REALITY_PUB="$XR_REALITY_PUB" SB_REALITY_PUB="$SB_REALITY_PUB" XR_VLESS_ENC="${XR_VLESS_ENC:-none}" python3 - << \'PYSUB\'',
        'import base64, json, os',
        'repl = {',
        '    "VPS_IP": os.environ.get("CERT_DOM") or os.environ.get("VPS_IP", ""),',
        '    "__CERT_DOMAIN__": os.environ.get("CERT_DOM") or os.environ.get("VPS_IP", ""),',
        '    "__ARGO_DOMAIN__": os.environ.get("ARGO_DOM") or os.environ.get("VPS_IP", ""),',
        '    "__XR_REALITY_PUB__": os.environ.get("XR_REALITY_PUB", ""),',
        '    "__SB_REALITY_PUB__": os.environ.get("SB_REALITY_PUB", ""),',
        '    "__XR_VLESS_ENC__": os.environ.get("XR_VLESS_ENC", "none")',
        '}',
        'json.dump(repl, open("/etc/aethercore/sub/vars.json", "w"), indent=2)',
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
          'log_step "启动订阅托管服务 (有 CA 证书时自动启用 HTTPS)"',
          'cat > "${AC_DIR}/sub_server.py" << \'PYSUBSRV\'',
          '#!/usr/bin/env python3',
          'import http.server, os, ssl, json',
          'PORT = int(os.environ.get("SUB_PORT", "25500"))',
          'def get_token():',
          '    try: return json.load(open("/etc/aethercore/state.json"))["sub"]["token"]',
          '    except Exception: return os.environ.get("SUB_TOKEN", "")',
          'class H(http.server.BaseHTTPRequestHandler):',
          '    def do_GET(self):',
          '        tok = get_token()',
          '        routes = {',
          '            f"/{tok}/base64": ("text/plain; charset=utf-8", "/etc/aethercore/sub/base64.txt"),',
          '            f"/{tok}/nodes": ("text/plain; charset=utf-8", "/etc/aethercore/nodes.txt"),',
          '            f"/{tok}/clash.yaml": ("text/yaml; charset=utf-8", "/etc/aethercore/sub/clash.yaml"),',
          '            f"/{tok}/singbox.json": ("application/json; charset=utf-8", "/etc/aethercore/sub/singbox.json"),',
          '        }',
          '        p = self.path.split("?")[0]',
          '        if p not in routes or not os.path.exists(routes[p][1]):',
          '            self.send_response(404); self.end_headers(); return',
          '        ctype, fpath = routes[p]',
          '        data = open(fpath, "rb").read()',
          '        self.send_response(200); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(data))); self.end_headers()',
          '        self.wfile.write(data)',
          '    def log_message(self, *a): pass',
          'srv = http.server.ThreadingHTTPServer(("0.0.0.0", PORT), H)',
          'if os.path.exists("/etc/aethercore/cert_domain") and os.path.exists("/etc/aethercore/certs/cert.pem"):',
          '    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)',
          '    ctx.load_cert_chain("/etc/aethercore/certs/cert.pem", "/etc/aethercore/certs/key.pem")',
          '    srv.socket = ctx.wrap_socket(srv.socket, server_side=True)',
          'srv.serve_forever()',
          'PYSUBSRV',
          'cat > /etc/systemd/system/ac-sub.service << SUBSVC',
          '[Unit]\nDescription=AetherCore Subscription Server\nAfter=network.target',
          '[Service]\nType=simple\nEnvironment=SUB_TOKEN=${SUB_TOKEN}\nEnvironment=SUB_PORT=${SUB_PORT}\nExecStart=$(command -v python3) /etc/aethercore/sub_server.py\nRestart=always',
          '[Install]\nWantedBy=multi-user.target',
          'SUBSVC',
          'systemctl daemon-reload && systemctl enable --now ac-sub',
          ''
        ]);
      }

      lines = lines.concat([
        'if [ ! -x /usr/local/bin/aether ] || [ ! -f /opt/aethercore/server/apply_cfg.py ]; then',
        '  mkdir -p /opt/aethercore/server',
        '  RAW_SRV="https://raw.githubusercontent.com/${AC_REPO:-' + (state.repoSlug || 'VeloxSpace/AetherCore') + '}/main/server"',
        '  curl -fsSL -o /opt/aethercore/server/apply_cfg.py "${RAW_SRV}/apply_cfg.py" || log_warn "apply_cfg.py 下载失败"',
        '  curl -fsSL -o /usr/local/bin/aether "${RAW_SRV}/aether-cli.sh" || log_warn "aether CLI 下载失败"',
        '  chmod +x /usr/local/bin/aether /opt/aethercore/server/apply_cfg.py 2>/dev/null || true',
        'fi'
      ]);

      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
