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
          'if systemctl list-unit-files 2>/dev/null | grep "^ac-argo.service" >/dev/null || [ -f "${AC_DIR}/argo_domain" ]; then',
          '  log_step "清理并彻底关闭旧 Argo 隧道"',
          '  systemctl disable --now ac-argo 2>/dev/null || true',
          '  rm -f /etc/systemd/system/ac-argo.service /usr/local/bin/ac-argo-sync.sh "${AC_DIR}/argo_domain" "${AC_DIR}/argo.token" /var/log/aethercore/argo.log',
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
        '    install -d -m 700 /usr/local/share/aethercore',
        '    touch /usr/local/share/aethercore/owns-cloudflared && chmod 600 /usr/local/share/aethercore/owns-cloudflared',
        '  fi'
      ];

      if (argo.type === 'fixed') {
        lines.push("  printf '%s\\n' " + AC.shellQuote(argo.domain || '') + ' > "${AC_DIR}/argo_domain"');
        lines.push("  printf '%s' " + AC.shellQuote(argo.token || '') + ' > "${AC_DIR}/argo.token"');
        lines.push('  chmod 600 "${AC_DIR}/argo.token"');
        lines.push('  cat > /etc/systemd/system/ac-argo.service << \'ARGOEOF\'');
        lines.push('[Unit]\nDescription=AetherCore Argo Fixed Tunnel\nAfter=network.target');
        lines.push('[Service]\nType=simple\nExecStart=/usr/local/bin/cloudflared tunnel --no-autoupdate --edge-ip-version auto --protocol ' + proto + ' run --token-file /etc/aethercore/argo.token\nRestart=always\nRestartSec=5');
        lines.push('[Install]\nWantedBy=multi-user.target\nARGOEOF');
        lines.push('  start_service ac-argo');
      } else {
        lines.push('  rm -f "${AC_DIR}/argo.token"');
        lines.push('  cat > /usr/local/bin/ac-argo-sync.sh << \'ARGOSYNC\'');
        lines.push('#!/usr/bin/env bash');
        lines.push('for _i in $(seq 1 18); do');
        lines.push('  sleep 2');
        lines.push('  dom=$(grep -oE "https://[a-zA-Z0-9-]+\\.trycloudflare\\.com" /var/log/aethercore/argo.log 2>/dev/null | tail -1 | sed "s|https://||" || true)');
        lines.push('  if [ -n "$dom" ]; then');
        lines.push('    echo "$dom" > /etc/aethercore/argo_domain');
        lines.push('    python3 /opt/aethercore/server/apply_cfg.py --refresh-argo-sub "$dom" >/dev/null 2>&1 || true');
        lines.push('    exit 0');
        lines.push('  fi');
        lines.push('done');
        lines.push('ARGOSYNC');
        lines.push('  chmod +x /usr/local/bin/ac-argo-sync.sh');
        lines.push('  cat > /etc/systemd/system/ac-argo.service << \'ARGOEOF\'');
        lines.push('[Unit]\nDescription=AetherCore Argo Temp Tunnel\nAfter=network.target');
        lines.push('[Service]\nType=simple\nExecStartPre=/bin/sh -c ": > /var/log/aethercore/argo.log"\nExecStart=/usr/local/bin/cloudflared tunnel --url http://127.0.0.1:' + AC.getArgoPort(state) + ' --no-autoupdate --edge-ip-version auto --protocol ' + proto + ' --logfile /var/log/aethercore/argo.log\nExecStartPost=-/usr/local/bin/ac-argo-sync.sh\nRestart=always\nRestartSec=5');
        lines.push('[Install]\nWantedBy=multi-user.target\nARGOEOF');
        lines.push('  start_service ac-argo');
        lines.push('  local argo_dom="" _ai=0');
        lines.push('  while [ "$_ai" -lt 20 ]; do');
        lines.push('    argo_dom=$(cat "${AC_DIR}/argo_domain" 2>/dev/null || true)');
        lines.push('    [ -n "$argo_dom" ] && break');
        lines.push('    sleep 2');
        lines.push('    _ai=$((_ai + 1))');
        lines.push('  done');
        lines.push('  log_info "Argo 临时域名 (重启自动刷新订阅): ${argo_dom:-稍后执行 aether argo 查看}"');
      }
      lines.push('}', 'setup_argo', '');
      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
