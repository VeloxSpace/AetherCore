// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Xray Reality Protocols
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  AC.registerProto({
    id: 'xr-vless-reality', name: 'VLESS+TCP+Reality', core: 'xray', transport: 'tcp', icon: 'zap',
    description: '直连抗深度检测主力协议，免域名免证书，Vision 流控',
    tags: [['reality', 'Reality'], ['rec', '推荐']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    needsCert: false, needsDomain: false, needsRealityKey: true, defaultPort: 443,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 443 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'dest', label: '回落目标 (dest)', type: 'text', default: 'www.apple.com:443' },
      { id: 'sni', label: '伪装 SNI', type: 'text', default: 'www.apple.com' },
      { id: 'shortId', label: 'Short ID', type: 'text', gen: 'shortId' },
      { id: 'flow', label: '流控模式', type: 'select', options: ['xtls-rprx-vision'], default: 'xtls-rprx-vision' }
    ],
    buildInbound: function(c, s) {
      return {
        tag: 'xr-vless-reality', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [{ id: c.uuid, flow: c.flow || 'xtls-rprx-vision' }], decryption: s.mlkem768 ? '__XR_VLESS_DEC__' : 'none' },
        streamSettings: {
          network: 'tcp', security: 'reality',
          realitySettings: { show: false, target: c.dest || 'www.apple.com:443', xver: 0, serverNames: [c.sni || 'www.apple.com'], privateKey: '__XR_REALITY_PRIV__', shortIds: [c.shortId] }
        },
        sniffing: { enabled: true, destOverride: ['http', 'tls', 'quic'] }
      };
    },
    buildLink: function(c, s) {
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?encryption=' + (s.mlkem768 ? '__XR_VLESS_ENC__' : 'none') + '&security=reality&sni=' + encodeURIComponent(c.sni) +
        '&fp=chrome&pbk=__XR_REALITY_PUB__&sid=' + c.shortId + '&type=tcp' +
        '&flow=' + (c.flow || 'xtls-rprx-vision') + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-Reality'));
    },
    buildClash: function(c, s) {
      return {
        name: AC.nodeLabel(s, 'XR-Reality'), type: 'vless', server: AC.directHost(s), port: Number(c.port),
        uuid: c.uuid, tls: true, servername: c.sni, 'client-fingerprint': 'chrome', network: 'tcp',
        flow: c.flow || 'xtls-rprx-vision', encryption: s.mlkem768 ? '__XR_VLESS_ENC__' : undefined,
        'reality-opts': { 'public-key': '__XR_REALITY_PUB__', 'short-id': c.shortId, 'support-x25519mlkem768': true }
      };
    },
    buildSingboxClient: function(c, s) {
      // sing-box has no VLESS Encryption: with the global ML-KEM-768
      // switch on, the server expects an encrypted VLESS handshake
      // this client cannot produce, so the node must not appear here.
      if (s.mlkem768) return null;
      return {
        tag: AC.nodeLabel(s, 'XR-Reality'), type: 'vless', server: AC.directHost(s), server_port: Number(c.port),
        uuid: c.uuid, flow: c.flow || 'xtls-rprx-vision',
        tls: { enabled: true, server_name: c.sni, utls: { enabled: true, fingerprint: 'chrome' }, reality: { enabled: true, public_key: '__XR_REALITY_PUB__', short_id: c.shortId } }
      };
    }
  });

  AC.registerProto({
    id: 'xr-xhttp-reality', name: 'VLESS+XHTTP+Reality', core: 'xray', transport: 'tcp', icon: 'layers',
    description: 'Xray SplitHTTP/XHTTP 传输结合 Reality，强抗流量特征识别',
    tags: [['reality', 'Reality'], ['rec', 'XHTTP']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    needsCert: false, needsDomain: false, needsRealityKey: true, defaultPort: 20443,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 20443 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'path', label: 'XHTTP 路径', type: 'text', default: '/xhttp-r' },
      { id: 'mode', label: '传输模式', type: 'select', options: ['auto', 'stream-one', 'stream-up', 'packet-up'], default: 'auto' },
      { id: 'dest', label: '回落目标', type: 'text', default: 'www.apple.com:443' },
      { id: 'sni', label: '伪装 SNI', type: 'text', default: 'www.apple.com' },
      { id: 'shortId', label: 'Short ID', type: 'text', gen: 'shortId' },
      { id: 'vision', label: '加密档（Vision + ML-KEM）', type: 'select', options: ['', 'vision'], default: '' }
    ],
    buildInbound: function(c, s) {
      var vision = AC.isXhttpVision(this, c);
      var mlkem = AC.mlkemFor(this, c, s);
      var client = { id: c.uuid };
      if (vision) client.flow = 'xtls-rprx-vision';
      return {
        tag: 'xr-xhttp-reality', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [client], decryption: mlkem ? '__XR_VLESS_DEC__' : 'none' },
        streamSettings: {
          network: 'xhttp', xhttpSettings: { path: c.path || '/xhttp-r', mode: c.mode || 'auto' }, security: 'reality',
          realitySettings: { show: false, target: c.dest || 'www.apple.com:443', xver: 0, serverNames: [c.sni || 'www.apple.com'], privateKey: '__XR_REALITY_PRIV__', shortIds: [c.shortId] }
        },
        sniffing: { enabled: true, destOverride: ['http', 'tls', 'quic'] }
      };
    },
    buildLink: function(c, s) {
      var vision = AC.isXhttpVision(this, c);
      var mlkem = AC.mlkemFor(this, c, s);
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?encryption=' + (mlkem ? '__XR_VLESS_ENC__' : 'none') + '&security=reality&sni=' + encodeURIComponent(c.sni) +
        '&fp=chrome&pbk=__XR_REALITY_PUB__&sid=' + c.shortId + '&type=xhttp&mode=' + encodeURIComponent(c.mode || 'auto') +
        (vision ? '&flow=xtls-rprx-vision' : '') +
        '&path=' + encodeURIComponent(c.path || '/xhttp-r') + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-XHTTP-Reality'));
    },
    buildClash: function(c, s) {
      var vision = AC.isXhttpVision(this, c);
      var mlkem = AC.mlkemFor(this, c, s);
      return {
        name: AC.nodeLabel(s, 'XR-XHTTP-Reality'), type: 'vless', server: AC.directHost(s), port: Number(c.port),
        uuid: c.uuid, tls: true, udp: true, servername: c.sni, 'client-fingerprint': 'chrome',
        flow: vision ? 'xtls-rprx-vision' : undefined, encryption: mlkem ? '__XR_VLESS_ENC__' : undefined,
        network: 'xhttp', 'xhttp-opts': { path: c.path || '/xhttp-r', mode: c.mode || 'auto' },
        'reality-opts': { 'public-key': '__XR_REALITY_PUB__', 'short-id': c.shortId, 'support-x25519mlkem768': true }
      };
    },
    buildSingboxClient: function(c, s) {
      // sing-box has no xhttp transport in any version: emitting one
      // rejects the whole subscription ("unknown transport type:
      // xhttp"). The node stays in the links (Throne Xray core) and
      // the Clash subscription (Mihomo supports xhttp for VLESS).
      return null;
    }
  });
})(typeof window !== 'undefined' ? window : global);
