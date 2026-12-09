// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Cloudflare Argo Tunnel (HTTP/2 & QUIC + Token-File)
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.features = AC.features || {};

  AC.features.argo = {
    generate: function(state) {
      var argo = state.features.argo;
      if (!argo.enabled) {
        return [
          'if systemctl list-unit-files 2>/dev/null | grep -q "^ac-argo.service" || [ -f "${AC_DIR}/argo_domain" ]; then',
          '  log_step "清理并彻底关闭旧 Argo 隧道"',
          '  systemctl disable --now ac-argo 2>/dev/null || true',
          '  rm -f /etc/systemd/system/ac-argo.service "${AC_DIR}/argo_domain" "${AC_DIR}/argo.token" /var/log/aethercore/argo.log',
          '  systemctl daemon-reload 2>/dev/null || true',
          'fi',
          ''
        ].join('\n');
      }
      var proto = argo.protocol === 'quic' ? 'quic' : 'http2';
      var lines = [
        'setup_argo() {',
        '  log_step "配置 Cloudflare Argo 隧道 (协议: ' + proto + ')"',
        '  mkdir -p /var/log/aethercore',
        '  if ! command -v cloudflared &>/dev/null; then',
        '    curl -fsSL -o /usr/local/bin/cloudflared "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${CF_ARCH}" || log_error "cloudflared 下载失败"',
        '    chmod +x /usr/local/bin/cloudflared',
        '  fi'
      ];

      if (argo.type === 'fixed') {
        lines.push('  echo "' + (argo.domain || '') + '" > "${AC_DIR}/argo_domain"');
        lines.push('  printf \'%s\' "' + (argo.token || '') + '" > "${AC_DIR}/argo.token"');
        lines.push('  chmod 600 "${AC_DIR}/argo.token"');
        lines.push('  cat > /etc/systemd/system/ac-argo.service << \'ARGOEOF\'');
        lines.push('[Unit]\nDescription=AetherCore Argo Fixed Tunnel\nAfter=network.target');
        lines.push('[Service]\nType=simple\nExecStart=/usr/local/bin/cloudflared tunnel --no-autoupdate --edge-ip-version auto --protocol ' + proto + ' run --token-file /etc/aethercore/argo.token\nRestart=always\nRestartSec=5');
        lines.push('[Install]\nWantedBy=multi-user.target\nARGOEOF');
        lines.push('  systemctl daemon-reload && systemctl enable --now ac-argo');
      } else {
        lines.push('  rm -f "${AC_DIR}/argo.token"');
        lines.push('  cat > /etc/systemd/system/ac-argo.service << \'ARGOEOF\'');
        lines.push('[Unit]\nDescription=AetherCore Argo Temp Tunnel\nAfter=network.target');
        lines.push('[Service]\nType=simple\nExecStart=/usr/local/bin/cloudflared tunnel --url http://127.0.0.1:' + (argo.port || 8880) + ' --no-autoupdate --edge-ip-version auto --protocol ' + proto + ' --logfile /var/log/aethercore/argo.log\nRestart=always\nRestartSec=5');
        lines.push('[Install]\nWantedBy=multi-user.target\nARGOEOF');
        lines.push('  : > /var/log/aethercore/argo.log');
        lines.push('  systemctl daemon-reload && systemctl enable --now ac-argo');
        lines.push('  local argo_dom=""');
        lines.push('  for _i in 1 2 3 4 5 6; do sleep 2; argo_dom=$(grep -oE "https://[a-zA-Z0-9-]+\\.trycloudflare\\.com" /var/log/aethercore/argo.log 2>/dev/null | head -1 | sed "s|https://||" || true); [ -n "$argo_dom" ] && break; done');
        lines.push('  echo "$argo_dom" > "${AC_DIR}/argo_domain"');
        lines.push('  log_info "Argo 临时域名: ${argo_dom:-稍后执行 aether argo 查看}"');
      }
      lines.push('}', 'setup_argo', '');
      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
