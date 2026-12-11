// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Sing-box Client Subscription JSON
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.generators = AC.generators || {};

  AC.generators.singboxSub = {
    generate: function(state) {
      AC.ensureAllProtoDefaults(state);
      var outbounds = [], tags = [];
      state.selectedProtocols.forEach(function(id) {
        var p = AC.getProto(id);
        if (!p || typeof p.buildSingboxClient !== 'function') return;
        var ob = p.buildSingboxClient(state.protoConfig[id] || {}, state);
        if (ob) { outbounds.push(ob); tags.push(ob.tag); }
      });

      var primary = tags.length > 0 ? tags[0] : 'direct';
      var selectorList = tags.concat(['auto-select', 'direct']);

      var cfg = {
        log: { level: 'info', timestamp: true },
        dns: {
          servers: [
            { tag: 'remote', type: 'tls', server: '8.8.8.8', detour: primary },
            { tag: 'local', type: 'https', server: '223.5.5.5', path: '/dns-query' }
          ],
          rules: [{ rule_set: 'geosite-cn', server: 'local' }],
          final: 'remote'
        },
        inbounds: [
          { type: 'mixed', tag: 'mixed-in', listen: '127.0.0.1', listen_port: 2080 },
          { type: 'tun', tag: 'tun-in', address: ['172.19.0.1/30', 'fdfe:dcba:9876::1/126'], auto_route: true, strict_route: true }
        ],
        outbounds: [
          { type: 'selector', tag: 'proxy', outbounds: selectorList, default: primary },
          { type: 'urltest', tag: 'auto-select', outbounds: tags.length > 0 ? tags : ['direct'], url: 'https://www.gstatic.com/generate_204', interval: '5m' }
        ].concat(outbounds, [{ type: 'direct', tag: 'direct' }]),
        route: {
          rules: [
            { action: 'sniff' },
            { protocol: 'dns', action: 'hijack-dns' },
            { ip_is_private: true, outbound: 'direct' },
            { rule_set: ['geosite-cn', 'geoip-cn'], outbound: 'direct' }
          ],
          rule_set: [
            { tag: 'geosite-cn', type: 'remote', format: 'binary', url: 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-cn.srs', download_detour: primary },
            { tag: 'geoip-cn', type: 'remote', format: 'binary', url: 'https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-cn.srs', download_detour: primary }
          ],
          auto_detect_interface: true,
          // sing-box 1.14 dropped the implicit resolver: domain-addressed
          // outbounds (Naive) fail init without an explicit resolver.
          default_domain_resolver: 'local',
          final: 'proxy'
        }
      };
      return JSON.stringify(cfg, null, 2);
    }
  };
})(typeof window !== 'undefined' ? window : global);
