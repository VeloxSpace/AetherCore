// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Clash Meta / Mihomo YAML Generator
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.generators = AC.generators || {};

  function yamlVal(v) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') return String(v);
    if (Array.isArray(v)) return '[' + v.map(function(x) { return JSON.stringify(x); }).join(', ') + ']';
    if (typeof v === 'object') return JSON.stringify(v);
    var s = String(v);
    return /[\s:#\[\]{},'"&*?|<>=!%@`]/.test(s) || s === '' ? JSON.stringify(s) : s;
  }

  function proxyToYaml(obj) {
    var lines = [], first = true;
    Object.keys(obj).forEach(function(k) {
      if (obj[k] === undefined) return;
      lines.push((first ? '  - ' : '    ') + k + ': ' + yamlVal(obj[k]));
      first = false;
    });
    return lines.join('\n');
  }

  AC.generators.clash = {
    generate: function(state) {
      AC.ensureAllProtoDefaults(state);
      var proxies = [];
      state.selectedProtocols.forEach(function(id) {
        var p = AC.getProto(id);
        if (!p || typeof p.buildClash !== 'function') return;
        var item = p.buildClash(state.protoConfig[id] || {}, state);
        if (item) proxies.push(item);
      });
      if (proxies.length === 0) {
        return '# 当前所选协议（如 NaiveProxy）暂无 Clash Meta / Mihomo 原生出站支持，请使用“节点链接”或 Sing-box / Naive 客户端。';
      }
      var names = proxies.map(function(p) { return '      - ' + JSON.stringify(p.name); });
      var lines = [
        '# AetherCore — Clash Meta / Mihomo 配置',
        'mixed-port: 7890',
        'allow-lan: true',
        'mode: rule',
        'log-level: info',
        'ipv6: true',
        '',
        'dns:',
        '  enable: true',
        '  listen: 127.0.0.1:1053',
        '  enhanced-mode: fake-ip',
        '  fake-ip-range: 198.18.0.1/16',
        '  default-nameserver:',
        '    - 223.5.5.5',
        '    - 119.29.29.29',
        '  nameserver:',
        '    - https://dns.alidns.com/dns-query',
        '    - https://doh.pub/dns-query',
        '  proxy-server-nameserver:',
        '    - 223.5.5.5',
        '    - 119.29.29.29',
        '  nameserver-policy:',
        '    "geosite:cn,private":',
        '      - https://dns.alidns.com/dns-query',
        '      - https://doh.pub/dns-query',
        '  fallback:',
        '    - https://1.1.1.1/dns-query',
        '    - tls://8.8.8.8:853',
        '  fallback-filter:',
        '    geoip: true',
        '    geoip-code: CN',
        '',
        'proxies:'
      ];
      proxies.forEach(function(p) { lines.push(proxyToYaml(p)); });
      lines = lines.concat([
        '',
        'proxy-groups:',
        '  - name: "Proxy"',
        '    type: select',
        '    proxies:',
        '      - "Auto"',
        '      - DIRECT'
      ], names, [
        '',
        '  - name: "Auto"',
        '    type: url-test',
        '    url: http://www.gstatic.com/generate_204',
        '    interval: 300',
        '    tolerance: 50',
        '    proxies:'
      ], names, [
        '',
        'rules:',
        '  - DOMAIN-KEYWORD,stun,REJECT',
        '  - AND,((DST-PORT,3478),(NETWORK,UDP)),REJECT',
        '  - GEOIP,private,DIRECT,no-resolve',
        '  - GEOSITE,cn,DIRECT',
        '  - GEOIP,CN,DIRECT,no-resolve',
        '  - MATCH,Proxy'
      ]);
      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
