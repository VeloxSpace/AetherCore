// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Sing-box Edge Protocols (VMess-WS / Naive / SS2022)
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  AC.registerProto({
    id: 'sb-vmess-ws', name: 'VMess+WS (Sing-box)', core: 'singbox', transport: 'tcp', icon: 'cloud',
    description: 'Sing-box 原生 VMess-WS，轻量稳定，直连 TLS；可绑定 Argo 隧道',
    tags: [['cdn', 'WS / CDN'], ['cap', 'Argo 可选']],
    supportsPortHop: false, supportsArgo: true, supportsCDN: true,
    needsCert: true, needsDomain: false, defaultPort: 8880, cipher: 'auto',
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 8880 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'path', label: 'WS 路径', type: 'text', default: '/sbvm' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' }
    ],
    buildInbound: function(c, s) {
      var useArgo = AC.isArgoProto(this, c, s);
      var obj = { type: 'vmess', tag: 'sb-vmess-ws', listen: '::', listen_port: Number(c.port), users: [{ uuid: c.uuid, alterId: 0 }], transport: { type: 'ws', path: c.path || '/sbvm' } };
      if (!useArgo) obj.tls = AC.sbCertTls(c.sni || AC.certDomain(s) || 'www.cloudflare.com');
      return obj;
    },
    buildLink: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      var obj = { v: '2', ps: AC.argoNodeName(this, c, s, 'SB-VMess-WS'), add: AC.clientHostFor(this, c, s), port: String(AC.clientPortFor(this, c, s)), id: c.uuid, aid: '0', scy: 'auto', net: 'ws', type: 'none', host: sni, path: c.path || '/sbvm', tls: 'tls', sni: sni };
      if (!AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign') { obj.allowInsecure = true; }
      return 'vmess://' + AC.base64Encode(JSON.stringify(obj));
    },
    buildClash: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { name: AC.argoNodeName(this, c, s, 'SB-VMess-WS'), type: 'vmess', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s), uuid: c.uuid, alterId: 0, cipher: 'auto', tls: true, servername: sni, 'skip-cert-verify': !AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign', network: 'ws', 'ws-opts': { path: c.path || '/sbvm', headers: { Host: sni } } };
    },
    buildSingboxClient: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { tag: AC.argoNodeName(this, c, s, 'SB-VMess-WS'), type: 'vmess', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s), uuid: c.uuid, security: 'auto', alter_id: 0, transport: { type: 'ws', path: c.path || '/sbvm', headers: { Host: sni } }, tls: { enabled: true, server_name: sni, insecure: !AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign' } };
    }
  });

  AC.registerProto({
    id: 'sb-naive', name: 'NaiveProxy', core: 'singbox', transport: 'tcp', icon: 'globe',
    description: '基于 Chrome HTTP/2 TLS 协议栈的高伪装入站（需真证书，自签证书不可用）',
    tags: [['tls', '需真证书']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    needsCert: true, needsDomain: true, defaultPort: 12443,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 12443 },
      { id: 'username', label: '用户名', type: 'text', default: 'aether' },
      { id: 'password', label: '密码', type: 'text', gen: 'password' }
    ],
    buildInbound: function(c, s) {
      // Naive needs a CA-trusted certificate: its TLS stack has no
      // insecure option at all (sing-box rejects tls.insecure on a
      // naive outbound), and a self-signed cert + bare IP can never
      // pass the name check. Not generated under self-signed.
      if (!AC.hasRealCert(s)) return null;
      return { type: 'naive', tag: 'sb-naive', listen: '::', listen_port: Number(c.port), users: [{ username: c.username || 'aether', password: c.password }], tls: AC.sbCertTls(AC.certDomain(s)) };
    },
    buildLink: function(c, s) {
      if (!AC.hasRealCert(s)) return null;
      var host = AC.certDomain(s) || AC.directHost(s);
      return 'naive+https://' + encodeURIComponent(c.username || 'aether') + ':' + encodeURIComponent(c.password) +
        '@' + AC.formatHostPort(host, c.port) + '#' + encodeURIComponent(AC.nodeLabel(s, 'Naive'));
    },
    buildSingboxClient: function(c, s) {
      if (!AC.hasRealCert(s)) return null;
      var host = AC.certDomain(s) || AC.directHost(s);
      return {
        tag: AC.nodeLabel(s, 'Naive'), type: 'naive',
        server: host, server_port: Number(c.port),
        username: c.username || 'aether', password: c.password,
        // No tls.insecure here on purpose: sing-box has no insecure
        // field on a naive outbound and rejects the config if present.
        tls: { enabled: true, server_name: host }
      };
    }
  });

  AC.registerProto({
    id: 'sb-ss2022', name: 'Shadowsocks 2022 (Sing-box)', core: 'singbox', transport: 'tcp', icon: 'lock',
    description: 'Sing-box 原生 SS2022，支持直接走原生 WARP 出口分流',
    tags: [['light', '轻量']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    listensUdp: true,
    needsCert: false, needsDomain: false, defaultPort: 19388,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 19388 },
      { id: 'method', label: '加密套件', type: 'select', options: ['2022-blake3-aes-128-gcm', '2022-blake3-aes-256-gcm', '2022-blake3-chacha20-poly1305'], default: '2022-blake3-aes-128-gcm' },
      { id: 'password', label: 'Base64 PSK', type: 'text', gen: 'ss2022' }
    ],
    buildInbound: function(c) {
      return { type: 'shadowsocks', tag: 'sb-ss2022', listen: '::', listen_port: Number(c.port), method: c.method || '2022-blake3-aes-128-gcm', password: c.password };
    },
    buildLink: function(c, s) {
      return 'ss://' + AC.base64Encode((c.method || '2022-blake3-aes-128-gcm') + ':' + c.password) + '@' +
        AC.formatHostPort(AC.directHost(s), c.port) + '#' + encodeURIComponent(AC.nodeLabel(s, 'SB-SS2022'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'SB-SS2022'), type: 'ss', server: AC.directHost(s), port: Number(c.port), cipher: c.method || '2022-blake3-aes-128-gcm', password: c.password, udp: true };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'SB-SS2022'), type: 'shadowsocks', server: AC.directHost(s), server_port: Number(c.port), method: c.method || '2022-blake3-aes-128-gcm', password: c.password };
    }
  });
})(typeof window !== 'undefined' ? window : global);
