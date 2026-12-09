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
      if (!state.features.portHop.enabled) return '';
      var m = /^(\d+)-(\d+)$/.exec(state.features.portHop.range || '20000-50000');
      if (!m) return '';
      var start = m[1], end = m[2];
      var quicProtos = state.selectedProtocols.filter(function(id) { var p = AC.getProto(id); return p && p.supportsPortHop; });
      if (quicProtos.length === 0) return '';

      var lines = [
        'setup_port_hop() {',
        '  log_step "配置 UDP 端口跳跃 DNAT (' + start + ':' + end + ')"',
        '  local ph_range="' + start + ':' + end + '"',
        '  $PKG_I iptables 2>/dev/null || true'
      ];
      quicProtos.forEach(function(id) {
        var p = AC.getProto(id), port = Number((state.protoConfig[id] || {}).port || p.defaultPort);
        lines.push('  local fail=0; while true; do local rn=$(iptables -t nat -nL PREROUTING --line-numbers 2>/dev/null | grep -E "to:.*:' + port + '\\b" | awk \'NR==1{print $1}\'); [ -n "$rn" ] || break; iptables -t nat -D PREROUTING "$rn" 2>/dev/null || { fail=$((fail+1)); [ $fail -gt 5 ] && break; }; done');
        lines.push('  iptables -t nat -I PREROUTING -p udp --dport "$ph_range" -j DNAT --to-destination :' + port);
        lines.push('  command -v ip6tables &>/dev/null && ip6tables -t nat -I PREROUTING -p udp --dport "$ph_range" -j DNAT --to-destination [::]:' + port + ' 2>/dev/null || true');
      });
      lines.push('  command -v netfilter-persistent &>/dev/null && netfilter-persistent save >/dev/null 2>&1 || true');
      lines.push('  log_info "UDP DNAT 端口跳跃已生效"', '}', 'setup_port_hop', '');
      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
