/* ======================================================
   AetherCore — UDP Port Hopping (iptables / ip6tables)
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
      var quicProtos = state.selectedProtocols.filter(function(id) {
        var p = AC.getProto(id); return p && p.supportsPortHop;
      });
      if (quicProtos.length === 0) return '';

      var lines = [
        'setup_port_hop() {',
        '  log_step "配置 UDP 端口跳跃 ' + start + ':' + end + '"',
        '  local ph_start=' + start + ' ph_end=' + end,
        '  $PKG_I iptables 2>/dev/null || true'
      ];
      quicProtos.forEach(function(id) {
        var p = AC.getProto(id);
        var c = state.protoConfig[id] || {};
        var port = Number(c.port || p.defaultPort);
        lines.push('  iptables -t nat -D PREROUTING -p udp --dport "${ph_start}:${ph_end}" -j REDIRECT --to-ports ' + port + ' 2>/dev/null || true');
        lines.push('  iptables -t nat -A PREROUTING -p udp --dport "${ph_start}:${ph_end}" -j REDIRECT --to-ports ' + port);
        lines.push('  ip6tables -t nat -D PREROUTING -p udp --dport "${ph_start}:${ph_end}" -j REDIRECT --to-ports ' + port + ' 2>/dev/null || true');
        lines.push('  ip6tables -t nat -A PREROUTING -p udp --dport "${ph_start}:${ph_end}" -j REDIRECT --to-ports ' + port + ' 2>/dev/null || true');
      });
      lines.push('  mkdir -p /etc/iptables');
      lines.push('  iptables-save > /etc/iptables/rules.v4 2>/dev/null || true');
      lines.push('  ip6tables-save > /etc/iptables/rules.v6 2>/dev/null || true');
      lines.push('  log_info "UDP 端口跳跃已生效"');
      lines.push('}');
      lines.push('setup_port_hop');
      lines.push('');
      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
