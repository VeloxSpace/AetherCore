// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — UDP Port Hopping (DNAT + Circuit Breaker)
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.features = AC.features || {};

  AC.features.portHop = {
    generate: function(state) {
      var lines = [
        'cleanup_port_hop() {',
        '  local old_ports=""',
        '  [ -f "${AC_DIR}/hop_ports.txt" ] && old_ports=$(cat "${AC_DIR}/hop_ports.txt" 2>/dev/null || true)',
        '  if command -v iptables &>/dev/null; then',
        '    local fail=0',
        '    while true; do',
        '      local rn; rn=$(iptables -t nat -nL PREROUTING --line-numbers 2>/dev/null | grep -E "aethercore-hop" | awk \'NR==1{print $1}\' || true)',
        '      [ -n "$rn" ] || break',
        '      iptables -t nat -D PREROUTING "$rn" 2>/dev/null || { fail=$((fail+1)); [ $fail -gt 10 ] && break; }',
        '    done',
        '    for op in $old_ports; do',
        '      fail=0',
        '      while true; do',
        '        local rnp; rnp=$(iptables -t nat -nL PREROUTING --line-numbers 2>/dev/null | grep -E "to:.*:${op}\\b" | awk \'NR==1{print $1}\' || true)',
        '        [ -n "$rnp" ] || break',
        '        iptables -t nat -D PREROUTING "$rnp" 2>/dev/null || { fail=$((fail+1)); [ $fail -gt 10 ] && break; }',
        '      done',
        '    done',
        '  fi',
        '  if command -v ip6tables &>/dev/null; then',
        '    local fail6=0',
        '    while true; do',
        '      local rn6; rn6=$(ip6tables -t nat -nL PREROUTING --line-numbers 2>/dev/null | grep -E "aethercore-hop" | awk \'NR==1{print $1}\' || true)',
        '      [ -n "$rn6" ] || break',
        '      ip6tables -t nat -D PREROUTING "$rn6" 2>/dev/null || { fail6=$((fail6+1)); [ $fail6 -gt 10 ] && break; }',
        '    done',
        '    for op in $old_ports; do',
        '      fail6=0',
        '      while true; do',
        '        local rnp6; rnp6=$(ip6tables -t nat -nL PREROUTING --line-numbers 2>/dev/null | grep -E "to:\\[::\\]:${op}\\b|to:.*:${op}\\b" | awk \'NR==1{print $1}\' || true)',
        '        [ -n "$rnp6" ] || break',
        '        ip6tables -t nat -D PREROUTING "$rnp6" 2>/dev/null || { fail6=$((fail6+1)); [ $fail6 -gt 10 ] && break; }',
        '      done',
        '    done',
        '  fi',
        '  rm -f "${AC_DIR}/hop_ports.txt"',
        '}',
        'cleanup_port_hop'
      ];

      var quicProtos = state.selectedProtocols.filter(function(id) { var p = AC.getProto(id); return p && p.supportsPortHop; });
      var m = /^(\d+)-(\d+)$/.exec((state.features.portHop.range || '20000-50000').trim());
      if (!state.features.portHop.enabled || !m || quicProtos.length === 0) {
        lines.push('command -v netfilter-persistent &>/dev/null && netfilter-persistent save >/dev/null 2>&1 || true', '');
        return lines.join('\n');
      }

      var start = m[1], end = m[2];
      var ports = quicProtos.map(function(id) {
        var p = AC.getProto(id);
        return Number((state.protoConfig[id] || {}).port || p.defaultPort);
      });
      lines.push(
        'setup_port_hop() {',
        '  log_step "配置 UDP 端口跳跃 DNAT (' + start + ':' + end + ')"',
        '  local ph_range="' + start + ':' + end + '"',
        '  $PKG_I iptables 2>/dev/null || true',
        '  printf \'%s\\n\' ' + ports.join(' ') + ' > "${AC_DIR}/hop_ports.txt"'
      );
      ports.forEach(function(port) {
        lines.push('  iptables -t nat -I PREROUTING -p udp --dport "$ph_range" -m comment --comment aethercore-hop -j DNAT --to-destination :' + port + ' 2>/dev/null || iptables -t nat -I PREROUTING -p udp --dport "$ph_range" -j DNAT --to-destination :' + port + ' 2>/dev/null || log_warn "UDP DNAT 规则写入受限 (端口 ' + port + ')"');
        lines.push('  command -v ip6tables &>/dev/null && (ip6tables -t nat -I PREROUTING -p udp --dport "$ph_range" -m comment --comment aethercore-hop -j DNAT --to-destination [::]:' + port + ' 2>/dev/null || ip6tables -t nat -I PREROUTING -p udp --dport "$ph_range" -j DNAT --to-destination [::]:' + port + ' 2>/dev/null) || true');
      });
      lines.push('  command -v netfilter-persistent &>/dev/null && netfilter-persistent save >/dev/null 2>&1 || true');
      lines.push('  log_info "UDP DNAT 端口跳跃已生效"', '}', 'setup_port_hop', '');
      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
