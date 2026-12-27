// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — UDP Port Hopping (DNAT + Circuit Breaker)
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.features = AC.features || {};

  AC.features.portHop = {
    allocRanges: function(state) {
      var s = state || AC.state;
      if (!s || !s.features || !s.features.portHop || !s.features.portHop.enabled) return [];
      var quicProtos = (s.selectedProtocols || []).filter(function(id) { var p = AC.getProto(id); return p && p.supportsPortHop; });
      var m = /^(\d+)-(\d+)$/.exec((s.features.portHop.range || '20000-21000').trim());
      if (!m || quicProtos.length === 0) return [];
      var start = Number(m[1]), end = Number(m[2]);
      if (end <= start) return [];
      var n = quicProtos.length;
      var total = end - start + 1;
      var step = Math.floor(total / n);
      return quicProtos.map(function(id, idx) {
        var p = AC.getProto(id);
        var port = Number(((s.protoConfig && s.protoConfig[id]) || {}).port || p.defaultPort);
        var rStart = n === 1 ? start : start + idx * step;
        var rEnd = (n === 1 || idx === n - 1) ? end : (rStart + step - 1);
        return { id: id, port: port, start: rStart, end: rEnd, range: rStart + '-' + rEnd };
      });
    },

    rangeFor: function(state, protoId) {
      var list = AC.features.portHop.allocRanges(state);
      var hit = list.find(function(x) { return x.id === protoId; });
      return hit ? hit.range : ((state && state.features && state.features.portHop && state.features.portHop.range) || '');
    },

    generate: function(state) {
      var lines = [
        'cleanup_port_hop() {',
        '  if command -v iptables &>/dev/null; then',
        '    local fail=0',
        '    while true; do',
        '      local rn; rn=$(iptables -t nat -nL PREROUTING --line-numbers 2>/dev/null | grep -E "aethercore-hop" | awk \'NR==1{print $1}\' || true)',
        '      [ -n "$rn" ] || break',
        '      iptables -t nat -D PREROUTING "$rn" 2>/dev/null || { fail=$((fail+1)); [ $fail -gt 10 ] && break; }',
        '    done',
        '  fi',
        '  if command -v ip6tables &>/dev/null; then',
        '    local fail6=0',
        '    while true; do',
        '      local rn6; rn6=$(ip6tables -t nat -nL PREROUTING --line-numbers 2>/dev/null | grep -E "aethercore-hop" | awk \'NR==1{print $1}\' || true)',
        '      [ -n "$rn6" ] || break',
        '      ip6tables -t nat -D PREROUTING "$rn6" 2>/dev/null || { fail6=$((fail6+1)); [ $fail6 -gt 10 ] && break; }',
        '    done',
        '  fi',
        '  rm -f "${AC_DIR}/hop_ports.txt"',
        '}',
        'cleanup_port_hop'
      ];

      var allocs = AC.features.portHop.allocRanges(state);
      if (allocs.length === 0) {
        lines.push(
          'systemctl disable --now ac-porthop 2>/dev/null || true',
          'rm -f /etc/systemd/system/ac-porthop.service /usr/local/bin/ac-porthop.sh',
          'systemctl daemon-reload 2>/dev/null || true',
          'command -v netfilter-persistent &>/dev/null && netfilter-persistent save >/dev/null 2>&1 || true', '');
        return lines.join('\n');
      }

      var allPorts = (state.selectedProtocols || []).map(function(id) {
        var p = AC.getProto(id);
        return p ? Number((state.protoConfig[id] || {}).port || p.defaultPort) : 0;
      }).filter(Boolean);
      var ruleLines = [], bootLines = [];
      allocs.forEach(function(item) {
        var phRange = item.start + ':' + item.end;
        ruleLines.push('iptables -t nat -I PREROUTING -p udp --dport "' + phRange + '" -m comment --comment aethercore-hop -j DNAT --to-destination :' + item.port + ' 2>/dev/null || log_warn "UDP DNAT 规则写入受限 (端口 ' + item.port + ')"');
        ruleLines.push('command -v ip6tables &>/dev/null && (ip6tables -t nat -I PREROUTING -p udp --dport "' + phRange + '" -m comment --comment aethercore-hop -j DNAT --to-destination [::]:' + item.port + ' 2>/dev/null || log_warn "UDP DNAT 规则写入受限 (IPv6 端口 ' + item.port + ')") || true');
        bootLines.push('iptables -t nat -I PREROUTING -p udp --dport "' + phRange + '" -m comment --comment aethercore-hop -j DNAT --to-destination :' + item.port + ' 2>/dev/null || true');
        bootLines.push('command -v ip6tables &>/dev/null && ip6tables -t nat -I PREROUTING -p udp --dport "' + phRange + '" -m comment --comment aethercore-hop -j DNAT --to-destination [::]:' + item.port + ' 2>/dev/null || true');
      });
      allPorts.forEach(function(ap) {
        ruleLines.push('iptables -t nat -I PREROUTING -p udp --dport ' + ap + ' -m comment --comment aethercore-hop -j RETURN 2>/dev/null || true');
        ruleLines.push('command -v ip6tables &>/dev/null && ip6tables -t nat -I PREROUTING -p udp --dport ' + ap + ' -m comment --comment aethercore-hop -j RETURN 2>/dev/null || true');
        bootLines.push('iptables -t nat -I PREROUTING -p udp --dport ' + ap + ' -m comment --comment aethercore-hop -j RETURN 2>/dev/null || true');
        bootLines.push('command -v ip6tables &>/dev/null && ip6tables -t nat -I PREROUTING -p udp --dport ' + ap + ' -m comment --comment aethercore-hop -j RETURN 2>/dev/null || true');
      });
      lines.push(
        'setup_port_hop() {',
        '  log_step "配置 UDP 端口跳跃 DNAT (' + (state.features.portHop.range || '20000-21000') + '，共 ' + allocs.length + ' 段)"',
        '  $PKG_I iptables 2>/dev/null || true'
      );
      ruleLines.forEach(function(r) { lines.push('  ' + r); });
      // DNAT rules are runtime state: a reboot drops them while clients
      // keep hopping, so install a oneshot unit that reapplies them at
      // boot (netfilter-persistent is absent on plain ufw systems).
      lines.push(
        "  cat > /usr/local/bin/ac-porthop.sh << 'PORTHOPEOF'",
        '#!/usr/bin/env bash',
        'for ipt in iptables ip6tables; do',
        '  command -v "$ipt" &>/dev/null || continue',
        '  fail=0',
        '  while true; do',
        '    rn=$("$ipt" -t nat -nL PREROUTING --line-numbers 2>/dev/null | grep -E "aethercore-hop" | awk \'NR==1{print $1}\' || true)',
        '    [ -n "$rn" ] || break',
        '    "$ipt" -t nat -D PREROUTING "$rn" 2>/dev/null || { fail=$((fail+1)); [ $fail -gt 10 ] && break; }',
        '  done',
        'done'
      );
      bootLines.forEach(function(r) { lines.push(r); });
      lines.push(
        'PORTHOPEOF',
        '  chmod +x /usr/local/bin/ac-porthop.sh',
        "  cat > /etc/systemd/system/ac-porthop.service << 'PORTHOPUNIT'",
        '[Unit]',
        'Description=AetherCore UDP Port Hop DNAT Restore',
        'After=network-pre.target',
        'Wants=network-pre.target',
        '[Service]',
        'Type=oneshot',
        'RemainAfterExit=yes',
        'ExecStart=/usr/local/bin/ac-porthop.sh',
        '[Install]',
        'WantedBy=multi-user.target',
        'PORTHOPUNIT',
        '  systemctl daemon-reload 2>/dev/null || true',
        '  systemctl enable ac-porthop >/dev/null 2>&1 || true',
        '  command -v netfilter-persistent &>/dev/null && netfilter-persistent save >/dev/null 2>&1 || true',
        '  log_info "UDP DNAT 端口跳跃已生效（重启自动恢复）"', '}', 'setup_port_hop', '');
      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
