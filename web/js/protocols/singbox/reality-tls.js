// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Sing-box Reality & AnyTLS Protocols
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  AC.registerProto({
    id: 'sb-vless-reality', name: 'VLESS+Reality (Sing-box)', core: 'singbox', transport: 'tcp', icon: 'zap',
    description: 'Sing-box 原生 Reality 入站，无需额外启动 Xray 进程',
    tags: [['reality', 'Reality']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    needsCert: false, needsDomain: false, needsRealityKey: true, defaultPort: 1443,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 1443 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'dest', label: '回落目标', type: 'text', default: 'www.apple.com:443' },
      { id: 'sni', label: 'SNI 域名', type: 'text', default: 'www.apple.com' },
      { id: 'shortId', label: 'Short ID', type: 'text', gen: 'shortId' },
      { id: 'flow', label: '流控', type: 'select', options: ['xtls-rprx-vision', ''], default: 'xtls-rprx-vision' }
    ],
    buildInbound: function(c) {
      return { type: 'vless', tag: 'sb-vless-reality', listen: '::', listen_port: Number(c.port), users: [{ uuid: c.uuid, flow: c.flow || undefined }], tls: AC.sbRealityTls(c) };
    },
    buildLink: function(c, s) {
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?encryption=none&security=reality&sni=' + encodeURIComponent(c.sni) +
        '&fp=chrome&pbk=__SB_REALITY_PUB__&sid=' + c.shortId + '&type=tcp' +
        (c.flow ? '&flow=' + c.flow : '') + '#' + encodeURIComponent(AC.nodeLabel(s, 'SB-Reality'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'SB-Reality'), type: 'vless', server: AC.directHost(s), port: Number(c.port), uuid: c.uuid, tls: true, servername: c.sni, 'client-fingerprint': 'chrome', network: 'tcp', flow: c.flow || undefined, 'reality-opts': { 'public-key': '__SB_REALITY_PUB__', 'short-id': c.shortId, 'support-x25519mlkem768': true } };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'SB-Reality'), type: 'vless', server: AC.directHost(s), server_port: Number(c.port), uuid: c.uuid, flow: c.flow || undefined, tls: { enabled: true, server_name: c.sni, utls: { enabled: true, fingerprint: 'chrome' }, reality: { enabled: true, public_key: '__SB_REALITY_PUB__', short_id: c.shortId } } };
    }
  });

  AC.registerProto({
    id: 'sb-anytls', name: 'AnyTLS', core: 'singbox', transport: 'tcp', icon: 'shield',
    description: '动态长度填充 TLS 协议，缓解 TLS-in-TLS 流量特征检测',
    tags: [['tls', 'TLS']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    needsCert: true, needsDomain: false, defaultPort: 10443,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 10443 },
      { id: 'password', label: '认证密码', type: 'text', gen: 'password' }
    ],
    buildInbound: function(c, s) {
      return { type: 'anytls', tag: 'sb-anytls', listen: '::', listen_port: Number(c.port), users: [{ name: 'ac', password: c.password }], tls: AC.sbCertTls(AC.certDomain(s)) };
    },
    buildLink: function(c, s) {
      var insec = s.features.cert.type === 'selfsign' ? '&insecure=1' : '';
      var certDom = AC.certDomain(s) || (s.features.cert.type === 'selfsign' ? 'www.cloudflare.com' : '');
      var sniQ = certDom ? '&sni=' + encodeURIComponent(certDom) : '';
      return 'anytls://' + encodeURIComponent(c.password) + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        (sniQ || insec ? '?' + ('1=1' + sniQ + insec).replace(/^1=1&?/, '') : '') + '#' + encodeURIComponent(AC.nodeLabel(s, 'AnyTLS'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'AnyTLS'), type: 'anytls', server: AC.directHost(s), port: Number(c.port), password: c.password, 'skip-cert-verify': s.features.cert.type === 'selfsign', sni: AC.certDomain(s) || 'www.cloudflare.com' };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'AnyTLS'), type: 'anytls', server: AC.directHost(s), server_port: Number(c.port), password: c.password, tls: { enabled: true, insecure: s.features.cert.type === 'selfsign', server_name: AC.certDomain(s) || 'www.cloudflare.com' } };
    }
  });

  AC.registerProto({
    id: 'sb-any-reality', name: 'Any-Reality', core: 'singbox', transport: 'tcp', icon: 'layers',
    description: 'AnyTLS 与 Reality 结合，免域名免证书抗主动探测',
    tags: [['reality', 'Reality']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    needsCert: false, needsDomain: false, needsRealityKey: true, defaultPort: 11443,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 11443 },
      { id: 'password', label: '认证密码', type: 'text', gen: 'password' },
      { id: 'dest', label: '回落目标', type: 'text', default: 'www.apple.com:443' },
      { id: 'sni', label: 'SNI 域名', type: 'text', default: 'www.apple.com' },
      { id: 'shortId', label: 'Short ID', type: 'text', gen: 'shortId' }
    ],
    buildInbound: function(c) {
      return { type: 'anytls', tag: 'sb-any-reality', listen: '::', listen_port: Number(c.port), users: [{ name: 'ac', password: c.password }], tls: AC.sbRealityTls(c) };
    },
    buildLink: function(c, s) {
      return 'anytls://' + encodeURIComponent(c.password) + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?security=reality&sni=' + encodeURIComponent(c.sni) + '&fp=chrome&pbk=__SB_REALITY_PUB__&sid=' + c.shortId +
        '#' + encodeURIComponent(AC.nodeLabel(s, 'Any-Reality'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'Any-Reality'), type: 'anytls', server: AC.directHost(s), port: Number(c.port), password: c.password, sni: c.sni, 'client-fingerprint': 'chrome', 'reality-opts': { 'public-key': '__SB_REALITY_PUB__', 'short-id': c.shortId, 'support-x25519mlkem768': true } };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'Any-Reality'), type: 'anytls', server: AC.directHost(s), server_port: Number(c.port), password: c.password, tls: { enabled: true, server_name: c.sni, utls: { enabled: true, fingerprint: 'chrome' }, reality: { enabled: true, public_key: '__SB_REALITY_PUB__', short_id: c.shortId } } };
    }
  });
})(typeof window !== 'undefined' ? window : global);
