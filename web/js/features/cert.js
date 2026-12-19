// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — TLS Certificate Manager (P-384 + sslip.io + ACME)
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.features = AC.features || {};

  AC.features.cert = {
    generate: function(state) {
      var needsCert = state.selectedProtocols.some(function(id) {
        var p = AC.getProto(id);
        if (!p) return false;
        return !!p.needsCert;
      });
      if (!needsCert && !state.features.sub.enabled && state.features.cert.type === 'selfsign') return 'stored_domain="$(cat "${AC_DIR}/cert_domain" 2>/dev/null || true)"\n' + acmeRemoveLine() + '\nrm -f "${AC_DIR}/cert_domain" "${AC_DIR}/certs/fullchain.pem" "${AC_DIR}/cert_sha256"\n# 跳过证书生成\n';

      var cert = state.features.cert;
      var domain = state.domain || 'www.cloudflare.com';
      var lines = ['setup_certs() {', '  mkdir -p "${AC_DIR}/certs"', '  log_step "配置 TLS 证书"'];
      lines.push('  local stored_domain="$(cat "${AC_DIR}/cert_domain" 2>/dev/null || true)"');

      if (cert.type === 'sslip' || (cert.type === 'acme' && (state.domain || cert.type === 'sslip'))) {
        if (cert.type === 'sslip') {
          lines.push('  [[ "$VPS_IP" != *:* ]] || log_error "sslip.io 证书需要 IPv4 地址，请改用域名 ACME 或手动证书"');
          lines.push('  local acme_domain; acme_domain="$(echo "$VPS_IP" | tr \'.\' \'-\').sslip.io"');
          lines.push('  echo "$acme_domain" > "${AC_DIR}/cert_domain"');
        } else {
          lines.push('  local acme_domain=' + AC.shellQuote(state.domain) + ';')
          lines.push('  echo "$acme_domain" > "${AC_DIR}/cert_domain"');
        }
        lines.push('  local acme_email=' + AC.shellQuote(cert.email || 'ac@aethercore.dev') + ';')
        // Restore from the archive when the live cert is gone OR belongs
        // to a different domain; same-domain live certs fall through to
        // the reuse check below, so no quota is burned either way.
        // One more restore trigger: renewal was deregistered (conf
        // renamed to .conf.removed, current conf missing/minimal) while
        // a same-domain live cert exists. That is the manual-cert
        // same-domain corner: switching to manual ran --remove and
        // installed the manual cert as fullchain.pem with
        // cert_domain still equal to the target, so without this the
        // reuse check below kept the manual cert live and renewal was
        // never re-registered (manual cert expiry = silent outage).
        lines.push('  local _ac_restore=0 _ac_sfx _ac_conf');
        lines.push('  if [ ! -f "${AC_DIR}/certs/fullchain.pem" ] || [ "$stored_domain" != "$acme_domain" ]; then _ac_restore=1; fi');
        lines.push('  if [ "$_ac_restore" -eq 0 ] && [ -f "$HOME/.acme.sh/acme.sh" ]; then');
        lines.push('    for _ac_sfx in _ecc ""; do');
        lines.push('      _ac_conf="$HOME/.acme.sh/${acme_domain}${_ac_sfx}/${acme_domain}.conf"');
        lines.push('      if [ -f "${_ac_conf}.removed" ] && { [ ! -f "$_ac_conf" ] || ! grep -q "^Le_Domain=" "$_ac_conf" 2>/dev/null; }; then _ac_restore=1; fi');
        lines.push('    done');
        lines.push('  fi');
        lines.push('  if [ "$_ac_restore" -eq 1 ] && [ -f "${AC_DIR}/certs/acme/${acme_domain}/cert.pem" ] && [ -f "${AC_DIR}/certs/acme/${acme_domain}/fullchain.pem" ] && [ -f "${AC_DIR}/certs/acme/${acme_domain}/key.pem" ]; then');
        lines.push('    cp -f "${AC_DIR}/certs/acme/${acme_domain}/cert.pem" "${AC_DIR}/certs/cert.pem"');
        lines.push('    cp -f "${AC_DIR}/certs/acme/${acme_domain}/fullchain.pem" "${AC_DIR}/certs/fullchain.pem"');
        lines.push('    cp -f "${AC_DIR}/certs/acme/${acme_domain}/key.pem" "${AC_DIR}/certs/key.pem"');
        lines.push('    chmod 600 "${AC_DIR}/certs/key.pem"');
        // Re-register renewal: switching away ran acme.sh --remove,
        // which renames the domain conf to <domain>.conf.removed.
        // --install-cert alone then creates a minimal conf (install
        // paths only, no Le_Domain/Le_Webroot/Le_NextRenewTime) that
        // cron never renews (VPS-proven 2026-12-15). So first move
        // the removed conf back — but only when the current conf is
        // missing or is that minimal one (no Le_Domain), never over
        // a real current conf. Then --install-cert updates install
        // paths/reloadcmd in the restored conf. Failure must not
        // break the deploy — the archive cert is already live.
        lines.push('    if [ -f "$HOME/.acme.sh/acme.sh" ]; then');
        lines.push('      for _ac_sfx in _ecc ""; do');
        lines.push('        _ac_conf="$HOME/.acme.sh/${acme_domain}${_ac_sfx}/${acme_domain}.conf"');
        lines.push('        if [ -f "${_ac_conf}.removed" ] && { [ ! -f "$_ac_conf" ] || ! grep -q "^Le_Domain=" "$_ac_conf" 2>/dev/null; }; then');
        lines.push('          mv -f "${_ac_conf}.removed" "$_ac_conf" 2>/dev/null || true');
        lines.push('        fi');
        lines.push('      done');
        lines.push('      ("$HOME/.acme.sh/acme.sh" --install-cert -d "$acme_domain" --ecc \\');
        lines.push('        --cert-file "${AC_DIR}/certs/leaf.pem" --key-file "${AC_DIR}/certs/key.pem" \\');
        lines.push('        --fullchain-file "${AC_DIR}/certs/cert.pem" \\');
        lines.push('        --reloadcmd "systemctl restart ac-xray ac-singbox ac-sub 2>/dev/null || true" || \\');
        lines.push('      "$HOME/.acme.sh/acme.sh" --install-cert -d "$acme_domain" \\');
        lines.push('        --cert-file "${AC_DIR}/certs/leaf.pem" --key-file "${AC_DIR}/certs/key.pem" \\');
        lines.push('        --fullchain-file "${AC_DIR}/certs/cert.pem" \\');
        lines.push('        --reloadcmd "systemctl restart ac-xray ac-singbox ac-sub 2>/dev/null || true") >/dev/null 2>&1 || true');
        lines.push('      cp -f "${AC_DIR}/certs/cert.pem" "${AC_DIR}/certs/fullchain.pem"');
        lines.push('      chmod 600 "${AC_DIR}/certs/key.pem"');
        lines.push('    fi');
        lines.push('    stored_domain="$acme_domain"');
        lines.push('  fi');
        lines.push('  if [ -f "${AC_DIR}/certs/fullchain.pem" ] && [ -f "${AC_DIR}/certs/cert.pem" ] && [ -f "${AC_DIR}/certs/key.pem" ] && [ "$stored_domain" = "$acme_domain" ] && openssl x509 -in "${AC_DIR}/certs/cert.pem" -noout -checkend 604800 2>/dev/null && openssl x509 -in "${AC_DIR}/certs/cert.pem" -noout -checkhost "$acme_domain" 2>/dev/null | grep -q "does match certificate" && [ "$(openssl x509 -in "${AC_DIR}/certs/cert.pem" -noout -pubkey 2>/dev/null)" = "$(openssl pkey -in "${AC_DIR}/certs/key.pem" -pubout 2>/dev/null)" ]; then');
        lines.push('    log_info "Reusing existing valid certificate for $acme_domain (ACME skipped)"');
        lines.push('    chmod 600 "${AC_DIR}/certs/key.pem"');
        lines.push('    return 0');
        lines.push('  fi');
        lines.push('  if [ ! -f "$HOME/.acme.sh/acme.sh" ]; then');
        lines.push('    curl -fsSL https://get.acme.sh | sh -s email=' + AC.shellQuote(cert.email || 'ac@aethercore.dev') + ' --no-profile;');
        lines.push('  fi');
        lines.push('  "$HOME/.acme.sh/acme.sh" --set-default-ca --server letsencrypt >/dev/null 2>&1 || true');
        if (cert.type === 'acme' && cert.provider === 'cf') {
          lines.push('  export CF_Token=' + AC.shellQuote(cert.cfToken || ''));
          lines.push('  "$HOME/.acme.sh/acme.sh" --issue --dns dns_cf -d "$acme_domain" --keylength ec-384 --force || "$HOME/.acme.sh/acme.sh" --issue --dns dns_cf -d "$acme_domain" --keylength 2048 --force');
        } else if (cert.type === 'acme' && cert.provider === 'ali') {
          lines.push('  export Ali_Key=' + AC.shellQuote(cert.aliKey || '') + ' Ali_Secret=' + AC.shellQuote(cert.aliSecret || ''));
          lines.push('  "$HOME/.acme.sh/acme.sh" --issue --dns dns_ali -d "$acme_domain" --keylength ec-384 --force || "$HOME/.acme.sh/acme.sh" --issue --dns dns_ali -d "$acme_domain" --keylength 2048 --force');
        } else {
          lines.push('  if ss -tlnp 2>/dev/null | grep ":80 " >/dev/null; then log_error "80 端口被占用，HTTP-01 申请无法进行"; fi');
          lines.push('  (ufw allow 80/tcp || firewall-cmd --add-port=80/tcp) >/dev/null 2>&1 || true; iptables -I INPUT -p tcp --dport 80 -j ACCEPT >/dev/null 2>&1 || true; ip6tables -I INPUT -p tcp --dport 80 -j ACCEPT >/dev/null 2>&1 || true');
          lines.push('  local acme_rc=0');
          lines.push('  "$HOME/.acme.sh/acme.sh" --issue -d "$acme_domain" --standalone --keylength ec-384 --httpport 80 --force || "$HOME/.acme.sh/acme.sh" --issue -d "$acme_domain" --standalone --keylength 2048 --httpport 80 --force || acme_rc=$?');
          lines.push('  (ufw delete allow 80/tcp || firewall-cmd --remove-port=80/tcp) >/dev/null 2>&1 || true; iptables -D INPUT -p tcp --dport 80 -j ACCEPT >/dev/null 2>&1 || true; ip6tables -D INPUT -p tcp --dport 80 -j ACCEPT >/dev/null 2>&1 || true');
          lines.push('  [ "$acme_rc" -eq 0 ] || log_error "ACME HTTP-01 证书申请失败"');
        }
        lines.push('  ("$HOME/.acme.sh/acme.sh" --install-cert -d "$acme_domain" --ecc \\');
        lines.push('    --cert-file "${AC_DIR}/certs/leaf.pem" --key-file "${AC_DIR}/certs/key.pem" \\');
        lines.push('    --fullchain-file "${AC_DIR}/certs/cert.pem" \\');
        lines.push('    --reloadcmd "systemctl restart ac-xray ac-singbox ac-sub 2>/dev/null || true" || \\');
        lines.push('  "$HOME/.acme.sh/acme.sh" --install-cert -d "$acme_domain" \\');
        lines.push('    --cert-file "${AC_DIR}/certs/leaf.pem" --key-file "${AC_DIR}/certs/key.pem" \\');
        lines.push('    --fullchain-file "${AC_DIR}/certs/cert.pem" \\');
        lines.push('    --reloadcmd "systemctl restart ac-xray ac-singbox ac-sub 2>/dev/null || true")');
        lines.push('  cp -f "${AC_DIR}/certs/cert.pem" "${AC_DIR}/certs/fullchain.pem"');
        lines.push('  mkdir -p "${AC_DIR}/certs/acme/${acme_domain}"');
        lines.push('  cp -f "${AC_DIR}/certs/cert.pem" "${AC_DIR}/certs/fullchain.pem" "${AC_DIR}/certs/key.pem" "${AC_DIR}/certs/acme/${acme_domain}/"');
      } else if (cert.type === 'manual' && cert.certPath && cert.keyPath) {
        lines.push('  ' + acmeRemoveLine());
        lines.push('  [ -f ' + AC.shellQuote(cert.certPath) + ' ] && [ -f ' + AC.shellQuote(cert.keyPath) + ' ] || log_error "手动证书路径不存在"');
        lines.push('  install -m 644 ' + AC.shellQuote(cert.certPath) + ' "${AC_DIR}/certs/cert.pem" && install -m 600 ' + AC.shellQuote(cert.keyPath) + ' "${AC_DIR}/certs/key.pem"');
        lines.push('  cp -f "${AC_DIR}/certs/cert.pem" "${AC_DIR}/certs/fullchain.pem"');
        if (state.domain) lines.push("  printf '%s\\n' " + AC.shellQuote(state.domain) + ' > "${AC_DIR}/cert_domain"');
        else lines.push('  rm -f "${AC_DIR}/cert_domain"');
      } else {
        lines.push('  ' + acmeRemoveLine());
        lines.push('  rm -f "${AC_DIR}/cert_domain" "${AC_DIR}/certs/fullchain.pem"');
        var ipSan = ' && { if [[ "$VPS_IP" == *:* || "$VPS_IP" =~ ^[0-9]+(\\.[0-9]+){3}$ ]]; then openssl x509 -in "${AC_DIR}/certs/cert.pem" -noout -checkip "$VPS_IP" 2>/dev/null | grep -q "does match certificate"; fi; }';
        lines.push('  if [ -f "${AC_DIR}/certs/cert.pem" ] && [ -f "${AC_DIR}/certs/key.pem" ] && openssl x509 -in "${AC_DIR}/certs/cert.pem" -noout -checkend 604800 2>/dev/null && openssl x509 -in "${AC_DIR}/certs/cert.pem" -noout -checkhost ' + AC.shellQuote(domain) + ' 2>/dev/null | grep -q "does match certificate"' + ipSan + ' && [ "$(openssl x509 -in "${AC_DIR}/certs/cert.pem" -noout -pubkey 2>/dev/null)" = "$(openssl pkey -in "${AC_DIR}/certs/key.pem" -pubout 2>/dev/null)" ]; then');
        lines.push('    log_info "Reusing existing valid self-signed certificate"');
        lines.push('    chmod 600 "${AC_DIR}/certs/key.pem"');
        lines.push('    log_info "TLS 证书就绪: ${AC_DIR}/certs/cert.pem"');
        lines.push('    return 0');
        lines.push('  fi');
        lines.push('  openssl ecparam -name secp384r1 -genkey -noout -out "${AC_DIR}/certs/key.pem"');
        // Self-signed certs used to carry only DNS:<domain> in the SAN.
        // Node clients connect to the VPS by IP, so a client that checks
        // the hostname against the IP (e.g. Naive, whose link host is the
        // IP) failed the name check even before trust was considered.
        // Add IP:<VPS_IP> to the SAN whenever the VPS IP is a plain IPv4.
        lines.push('  local _san=' + AC.shellQuote('DNS:' + domain) + ';');
        lines.push('  if printf \'%s\' "$VPS_IP" | grep -Eq \'^[0-9]+(\\.[0-9]+){3}$|^[0-9A-Fa-f:]+$\' && [[ "$VPS_IP" == *:* || "$VPS_IP" =~ ^[0-9]+(\\.[0-9]+){3}$ ]]; then _san="$_san,IP:$VPS_IP"; fi');
        lines.push('  openssl req -new -x509 -key "${AC_DIR}/certs/key.pem" -out "${AC_DIR}/certs/cert.pem" -days 36500 -subj ' + AC.shellQuote('/CN=' + domain) + ' -addext "subjectAltName=$_san"');
      }

      lines.push('  chmod 600 "${AC_DIR}/certs/key.pem"', '  log_info "TLS 证书就绪: ${AC_DIR}/certs/cert.pem"', '}', 'setup_certs', '');
      // Xray-core v26 removed allowInsecure from TLS: self-signed VLESS
      // links pin the cert SHA-256 fingerprint (pcs=). Extract it here,
      // after setup_certs returns — this runs whether the cert was just
      // issued or reused, so the fingerprint file always matches the
      // cert actually on disk. No cert on disk (no TLS protocol
      // selected) leaves the file removed, not stale.
      lines.push('CERT_SHA256=$(openssl x509 -in "${AC_DIR}/certs/cert.pem" -noout -fingerprint -sha256 2>/dev/null | cut -d= -f2 | tr -d ":" | tr "A-F" "a-f" || true)');
      lines.push('[ -n "$CERT_SHA256" ] && echo "$CERT_SHA256" > "${AC_DIR}/cert_sha256" || rm -f "${AC_DIR}/cert_sha256"', '');
      return lines.join('\n');
    }
  };

  // Switching away from ACME must also stop acme.sh renewing the old
  // domain: its 60-day cron would rewrite the real cert over the
  // self-signed/manual one and restart the cores. No ownership-marker
  // gate: stored_domain is AetherCore's own record that it manages that
  // domain's cert, and the marker only existed when a deploy freshly
  // installed acme.sh, which left every existing install unprotected
  // (VPS-proven 2026-12-15; the whole marker family was removed the
  // same day — del uninstalls everything unconditionally). The
  // archive keeps the cert, so switching back needs no re-issue.
  function acmeRemoveLine() {
    return 'if [ -n "$stored_domain" ] && [ -f "$HOME/.acme.sh/acme.sh" ]; then ' +
      '"$HOME/.acme.sh/acme.sh" --remove -d "$stored_domain" >/dev/null 2>&1 || true; ' +
      '"$HOME/.acme.sh/acme.sh" --remove -d "$stored_domain" --ecc >/dev/null 2>&1 || true; fi';
  }
})(typeof window !== 'undefined' ? window : global);
