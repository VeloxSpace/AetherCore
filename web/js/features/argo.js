/* ======================================================
   AetherCore — Cloudflare Argo Tunnel
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.features = AC.features || {};

  AC.features.argo = {
    generate: function(state) {
      var argo = state.features.argo;
      if (!argo.enabled) return '';
      var lines = [
        'setup_argo() {',
        '  log_step "配置 Cloudflare Argo 隧道"',
        '  mkdir -p /var/log/aethercore',
        '  if ! command -v cloudflared &>/dev/null; then',
        '    local cf_url="https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${CF_ARCH}"',
        '    curl -fsSL -o /usr/local/bin/cloudflared "$cf_url" || log_error "cloudflared 下载失败"',
        '    chmod +x /usr/local/bin/cloudflared',
        '  fi'
      ];

      if (argo.type === 'fixed') {
        lines.push('  local argo_token="' + (argo.token || '') + '"');
        lines.push('  echo "' + (argo.domain || '') + '" > "${AC_DIR}/argo_domain"');
        lines.push('  cat > /etc/systemd/system/ac-argo.service << ARGOEOF');
        lines.push('[Unit]');
        lines.push('Description=AetherCore Argo Fixed Tunnel');
        lines.push('After=network.target');
        lines.push('[Service]');
        lines.push('Type=simple');
        lines.push('ExecStart=/usr/local/bin/cloudflared tunnel --no-autoupdate run --token ${argo_token}');
        lines.push('Restart=always');
        lines.push('RestartSec=5');
        lines.push('[Install]');
        lines.push('WantedBy=multi-user.target');
        lines.push('ARGOEOF');
        lines.push('  systemctl daemon-reload && systemctl enable --now ac-argo');
      } else {
        lines.push('  cat > /etc/systemd/system/ac-argo.service << \'ARGOEOF\'');
        lines.push('[Unit]');
        lines.push('Description=AetherCore Argo Temp Tunnel');
        lines.push('After=network.target');
        lines.push('[Service]');
        lines.push('Type=simple');
        lines.push('ExecStart=/usr/local/bin/cloudflared tunnel --url http://127.0.0.1:' + (argo.port || 8880) + ' --no-autoupdate --logfile /var/log/aethercore/argo.log');
        lines.push('Restart=always');
        lines.push('RestartSec=5');
        lines.push('[Install]');
        lines.push('WantedBy=multi-user.target');
        lines.push('ARGOEOF');
        lines.push('  : > /var/log/aethercore/argo.log');
        lines.push('  systemctl daemon-reload && systemctl enable --now ac-argo');
        lines.push('  local argo_dom=""');
        lines.push('  for _i in 1 2 3 4 5 6; do');
        lines.push('    sleep 2');
        lines.push('    argo_dom=$(grep -oE "https://[a-zA-Z0-9-]+\\.trycloudflare\\.com" /var/log/aethercore/argo.log 2>/dev/null | head -1 | sed "s|https://||" || true)');
        lines.push('    [ -n "$argo_dom" ] && break');
        lines.push('  done');
        lines.push('  echo "$argo_dom" > "${AC_DIR}/argo_domain"');
        lines.push('  log_info "Argo 临时域名: ${argo_dom:-稍后执行 aether argo 查看}"');
      }

      lines.push('}');
      lines.push('setup_argo');
      lines.push('');
      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
