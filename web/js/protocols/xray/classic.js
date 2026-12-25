// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Xray Classic Protocols (Trojan / SS2022 / Socks5)
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  AC.registerProto({
    id: 'xr-trojan', name: 'Trojan+TCP+TLS', core: 'xray', transport: 'tcp', icon: 'shield',
    description: '标准 HTTPS 伪装协议，全平台客户端原生支持',
    tags: [['tls', 'TLS']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    needsCert: true, needsDomain: true, defaultPort: 2096,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 2096 },
      { id: 'password', label: '密码', type: 'text', gen: 'password' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' }
    ],
    buildInbound: function(c, s) {
      return {
        tag: 'xr-trojan', listen: '0.0.0.0', port: Number(c.port), protocol: 'trojan',
        settings: { clients: [{ password: c.password }] },
        streamSettings: AC.xrayTlsStream('tcp', null, true, c.sni || AC.certDomain(s)),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = c.sni || AC.certDomain(s) || 'www.cloudflare.com';
      var insec = s.features.cert.type === 'selfsign' ? '&allowInsecure=1' : '';
      return 'trojan://' + encodeURIComponent(c.password) + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?security=tls&sni=' + encodeURIComponent(sni) + insec + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-Trojan'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'XR-Trojan'), type: 'trojan', server: AC.directHost(s), port: Number(c.port), password: c.password, sni: c.sni || AC.certDomain(s) || 'www.cloudflare.com', 'skip-cert-verify': s.features.cert.type === 'selfsign' };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'XR-Trojan'), type: 'trojan', server: AC.directHost(s), server_port: Number(c.port), password: c.password, tls: { enabled: true, server_name: c.sni || AC.certDomain(s) || 'www.cloudflare.com', insecure: s.features.cert.type === 'selfsign' } };
    }
  });

  AC.registerProto({
    id: 'xr-ss2022', name: 'Shadowsocks 2022 (Xray)', core: 'xray', transport: 'tcp', icon: 'lock',
    description: '现代 AEAD-2022 加密协议，极低开销无证书依赖',
    tags: [['light', '轻量']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    listensUdp: true,
    needsCert: false, needsDomain: false, defaultPort: 18388,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 18388 },
      { id: 'method', label: '加密套件', type: 'select', options: ['2022-blake3-aes-128-gcm', '2022-blake3-aes-256-gcm', '2022-blake3-chacha20-poly1305'], default: '2022-blake3-aes-128-gcm' },
      { id: 'password', label: 'Base64 PSK', type: 'text', gen: 'ss2022' }
    ],
    buildInbound: function(c) {
      return {
        tag: 'xr-ss2022', listen: '0.0.0.0', port: Number(c.port), protocol: 'shadowsocks',
        settings: { method: c.method || '2022-blake3-aes-128-gcm', password: c.password, network: 'tcp,udp' },
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      return 'ss://' + AC.base64Encode((c.method || '2022-blake3-aes-128-gcm') + ':' + c.password) + '@' +
        AC.formatHostPort(AC.directHost(s), c.port) + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-SS2022'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'XR-SS2022'), type: 'ss', server: AC.directHost(s), port: Number(c.port), cipher: c.method || '2022-blake3-aes-128-gcm', password: c.password, udp: true };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'XR-SS2022'), type: 'shadowsocks', server: AC.directHost(s), server_port: Number(c.port), method: c.method || '2022-blake3-aes-128-gcm', password: c.password };
    }
  });

  AC.registerProto({
    id: 'xr-socks5', name: 'Socks5 (账号认证)', core: 'xray', transport: 'tcp', icon: 'server',
    description: '纯明文协议，严禁直连过墙；仅限中转落地、本地转发与链式代理',
    tags: [['light', '通用'], ['warn', '明文·慎用']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    needsCert: false, needsDomain: false, defaultPort: 10808,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 10808 },
      { id: 'listen', label: '监听地址', type: 'select', options: ['0.0.0.0', '127.0.0.1'], default: '0.0.0.0' },
      { id: 'username', label: '用户名', type: 'text', default: 'aether' },
      { id: 'password', label: '密码', type: 'text', gen: 'password' }
    ],
    buildInbound: function(c) {
      return {
        tag: 'xr-socks5', listen: c.listen === '127.0.0.1' ? '127.0.0.1' : '0.0.0.0', port: Number(c.port), protocol: 'socks',
        settings: { auth: 'password', accounts: [{ user: c.username || 'aether', pass: c.password }], udp: true },
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      return 'socks://' + encodeURIComponent(c.username || 'aether') + ':' + encodeURIComponent(c.password) + '@' +
        AC.formatHostPort(c.listen === '127.0.0.1' ? '127.0.0.1' : AC.directHost(s), c.port) + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-Socks5'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'XR-Socks5'), type: 'socks5', server: c.listen === '127.0.0.1' ? '127.0.0.1' : AC.directHost(s), port: Number(c.port), username: c.username || 'aether', password: c.password, udp: true };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'XR-Socks5'), type: 'socks', server: c.listen === '127.0.0.1' ? '127.0.0.1' : AC.directHost(s), server_port: Number(c.port), username: c.username || 'aether', password: c.password };
    }
  });
})(typeof window !== 'undefined' ? window : global);
