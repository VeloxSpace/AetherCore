/* ======================================================
   AetherCore — TLS Certificate Manager (P-384)
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.features = AC.features || {};

  AC.features.cert = {
    generate: function(state) {
      var needsCert = state.selectedProtocols.some(function(id) {
        var p = AC.getProto(id); return p && p.needsCert;
      });
      if (!needsCert && state.features.cert.type === 'selfsign') {
        return '# 未选择需要 TLS 证书的协议，跳过证书生成\n';
      }

      var cert = state.features.cert;
      var domain = state.domain || 'www.cloudflare.com';
      var lines = [
        'setup_certs() {',
        '  mkdir -p "${AC_DIR}/certs"',
        '  log_step "配置 TLS 证书 (' + cert.type + ')"'
      ];

      if (cert.type === 'acme' && state.domain) {
        lines.push('  local acme_email="' + (cert.email || 'admin@' + state.domain) + '"');
        lines.push('  local acme_domain="' + state.domain + '"');
        lines.push('  if [ ! -f "$HOME/.acme.sh/acme.sh" ]; then');
        lines.push('    curl -fsSL https://get.acme.sh | sh -s email="$acme_email" --no-profile');
        lines.push('  fi');
        if (cert.provider === 'cf') {
          lines.push('  export CF_Token="' + (cert.cfToken || '') + '"');
          lines.push('  "$HOME/.acme.sh/acme.sh" --issue --dns dns_cf -d "$acme_domain" --keylength ec-384 --server letsencrypt');
        } else if (cert.provider === 'ali') {
          lines.push('  export Ali_Key="' + (cert.aliKey || '') + '"');
          lines.push('  export Ali_Secret="' + (cert.aliSecret || '') + '"');
          lines.push('  "$HOME/.acme.sh/acme.sh" --issue --dns dns_ali -d "$acme_domain" --keylength ec-384 --server letsencrypt');
        } else {
          lines.push('  "$HOME/.acme.sh/acme.sh" --issue -d "$acme_domain" --standalone --keylength ec-384 --httpport 80 --server letsencrypt');
        }
        lines.push('  "$HOME/.acme.sh/acme.sh" --install-cert -d "$acme_domain" --ecc \\');
        lines.push('    --cert-file "${AC_DIR}/certs/cert.pem" \\');
        lines.push('    --key-file "${AC_DIR}/certs/key.pem" \\');
        lines.push('    --fullchain-file "${AC_DIR}/certs/fullchain.pem" \\');
        lines.push('    --reloadcmd "systemctl restart ac-xray ac-singbox 2>/dev/null || true"');
      } else if (cert.type === 'manual' && cert.certPath && cert.keyPath) {
        lines.push('  [ -f "' + cert.certPath + '" ] || log_error "证书文件不存在: ' + cert.certPath + '"');
        lines.push('  [ -f "' + cert.keyPath + '" ] || log_error "私钥文件不存在: ' + cert.keyPath + '"');
        lines.push('  cp -f "' + cert.certPath + '" "${AC_DIR}/certs/cert.pem"');
        lines.push('  cp -f "' + cert.keyPath + '" "${AC_DIR}/certs/key.pem"');
      } else {
        lines.push('  openssl ecparam -name secp384r1 -genkey -noout -out "${AC_DIR}/certs/key.pem"');
        lines.push('  openssl req -new -x509 -key "${AC_DIR}/certs/key.pem" -out "${AC_DIR}/certs/cert.pem" \\');
        lines.push('    -days 36500 -subj "/CN=' + domain + '" -addext "subjectAltName=DNS:' + domain + '"');
      }

      lines.push('  chmod 600 "${AC_DIR}/certs/key.pem"');
      lines.push('  log_info "TLS 证书就绪: ${AC_DIR}/certs/cert.pem"');
      lines.push('}');
      lines.push('setup_certs');
      lines.push('');
      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
