// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Xray CDN & Argo Protocols
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  AC.registerProto({
    id: 'xr-xhttp-tls', name: 'VLESS+XHTTP+TLS/CDN', core: 'xray', transport: 'tcp', icon: 'cloud',
    description: '支持 Cloudflare CDN 优选与 Argo 隧道的新一代 XHTTP 方案',
    tags: [['cdn', 'CDN/Argo']],
    supportsPortHop: false, supportsArgo: true, supportsCDN: true,
    needsCert: true, needsDomain: true, defaultPort: 8444,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 8444 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'path', label: 'XHTTP 路径', type: 'text', default: '/xhttp' },
      { id: 'mode', label: '传输模式', type: 'select', options: ['auto', 'stream-one', 'stream-up', 'packet-up'], default: 'auto' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' }
    ],
    buildInbound: function(c, s) {
      var useArgo = s.features.argo.enabled && Number(c.port) === Number(s.features.argo.port);
      return {
        tag: 'xr-xhttp-tls', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [{ id: c.uuid }], decryption: s.mlkem768 ? '__XR_VLESS_DEC__' : 'none' },
        streamSettings: AC.xrayTlsStream('xhttp', { path: c.path || '/xhttp', mode: c.mode || 'auto' }, !useArgo, c.sni || s.domain),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.clientHostFor(this, c, s), AC.clientPortFor(this, c, s)) +
        '?encryption=' + (s.mlkem768 ? '__XR_VLESS_ENC__' : 'none') + '&security=tls&sni=' + encodeURIComponent(sni) + '&host=' + encodeURIComponent(sni) +
        '&fp=chrome&type=xhttp&mode=' + encodeURIComponent(c.mode || 'auto') + '&path=' + encodeURIComponent(c.path || '/xhttp') +
        '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-XHTTP-TLS'));
    },
    buildClash: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return {
        name: AC.nodeLabel(s, 'XR-XHTTP-TLS'), type: 'vless', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s),
        uuid: c.uuid, tls: true, udp: true, servername: sni, 'client-fingerprint': 'chrome',
        'skip-cert-verify': !AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign',
        network: 'xhttp', 'xhttp-opts': { path: c.path || '/xhttp', host: sni, mode: c.mode || 'auto' }
      };
    }
  });

  AC.registerProto({
    id: 'xr-vless-ws', name: 'VLESS+WS+TLS', core: 'xray', transport: 'tcp', icon: 'globe',
    description: '经典 WebSocket 传输，兼容 Cloudflare CDN 优选与 Argo 隧道',
    tags: [['cdn', 'CDN/Argo']],
    supportsPortHop: false, supportsArgo: true, supportsCDN: true,
    needsCert: true, needsDomain: true, defaultPort: 8881,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 8881 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'path', label: 'WS 路径', type: 'text', default: '/vlws' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' }
    ],
    buildInbound: function(c, s) {
      var useArgo = s.features.argo.enabled && Number(c.port) === Number(s.features.argo.port);
      return {
        tag: 'xr-vless-ws', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [{ id: c.uuid }], decryption: 'none' },
        streamSettings: AC.xrayTlsStream('ws', { path: c.path || '/vlws' }, !useArgo, c.sni || s.domain),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      var insec = (!AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign') ? '&allowInsecure=1' : '';
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.clientHostFor(this, c, s), AC.clientPortFor(this, c, s)) +
        '?encryption=none&security=tls&sni=' + encodeURIComponent(sni) + '&host=' + encodeURIComponent(sni) +
        '&type=ws&path=' + encodeURIComponent(c.path || '/vlws') + insec + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-VLESS-WS'));
    },
    buildClash: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { name: AC.nodeLabel(s, 'XR-VLESS-WS'), type: 'vless', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: true, servername: sni, 'skip-cert-verify': s.features.cert.type === 'selfsign', network: 'ws', 'ws-opts': { path: c.path || '/vlws', headers: { Host: sni } } };
    },
    buildSingboxClient: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { tag: AC.nodeLabel(s, 'XR-VLESS-WS'), type: 'vless', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: { enabled: true, server_name: sni, insecure: s.features.cert.type === 'selfsign' }, transport: { type: 'ws', path: c.path || '/vlws', headers: { Host: sni } } };
    }
  });

  AC.registerProto({
    id: 'xr-vless-grpc', name: 'VLESS+gRPC+TLS', core: 'xray', transport: 'tcp', icon: 'activity',
    description: '基于 HTTP/2 多路复用，支持 Cloudflare gRPC 代理',
    tags: [['cdn', 'CDN']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: true,
    needsCert: true, needsDomain: true, defaultPort: 2083,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 2083 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'serviceName', label: 'gRPC ServiceName', type: 'text', default: 'acgrpc' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' }
    ],
    buildInbound: function(c, s) {
      return {
        tag: 'xr-vless-grpc', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [{ id: c.uuid }], decryption: 'none' },
        streamSettings: AC.xrayTlsStream('grpc', { serviceName: c.serviceName || 'acgrpc' }, true, c.sni || s.domain),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.clientHostFor(this, c, s), AC.clientPortFor(this, c, s)) +
        '?encryption=none&security=tls&sni=' + encodeURIComponent(sni) + '&type=grpc&serviceName=' + encodeURIComponent(c.serviceName || 'acgrpc') +
        '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-gRPC'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'XR-gRPC'), type: 'vless', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: true, servername: AC.clientSniFor(this, c, s), 'skip-cert-verify': s.features.cert.type === 'selfsign', network: 'grpc', 'grpc-opts': { 'grpc-service-name': c.serviceName || 'acgrpc' } };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'XR-gRPC'), type: 'vless', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: { enabled: true, server_name: AC.clientSniFor(this, c, s), insecure: s.features.cert.type === 'selfsign' }, transport: { type: 'grpc', service_name: c.serviceName || 'acgrpc' } };
    }
  });

  AC.registerProto({
    id: 'xr-vmess-ws', name: 'VMess+WS+TLS', core: 'xray', transport: 'tcp', icon: 'cloud',
    description: '高兼容性 CDN 与 Argo 隧道主力协议',
    tags: [['cdn', 'CDN/Argo'], ['rec', 'Argo首选']],
    supportsPortHop: false, supportsArgo: true, supportsCDN: true,
    needsCert: true, needsDomain: false, defaultPort: 2053,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 2053 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'path', label: 'WS 路径', type: 'text', default: '/vmws' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' }
    ],
    buildInbound: function(c, s) {
      var useArgo = s.features.argo.enabled && Number(c.port) === Number(s.features.argo.port);
      return {
        tag: 'xr-vmess-ws', listen: '0.0.0.0', port: Number(c.port), protocol: 'vmess',
        settings: { clients: [{ id: c.uuid }] },
        streamSettings: AC.xrayTlsStream('ws', { path: c.path || '/vmws' }, !useArgo, c.sni || s.domain),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return 'vmess://' + AC.base64Encode(JSON.stringify({ v: '2', ps: AC.nodeLabel(s, 'XR-VMess-WS'), add: AC.clientHostFor(this, c, s), port: String(AC.clientPortFor(this, c, s)), id: c.uuid, aid: '0', scy: 'auto', net: 'ws', type: 'none', host: sni, path: c.path || '/vmws', tls: 'tls', sni: sni }));
    },
    buildClash: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { name: AC.nodeLabel(s, 'XR-VMess-WS'), type: 'vmess', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s), uuid: c.uuid, alterId: 0, cipher: 'auto', tls: true, servername: sni, 'skip-cert-verify': !AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign', network: 'ws', 'ws-opts': { path: c.path || '/vmws', headers: { Host: sni } } };
    },
    buildSingboxClient: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { tag: AC.nodeLabel(s, 'XR-VMess-WS'), type: 'vmess', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s), uuid: c.uuid, security: 'auto', alter_id: 0, tls: { enabled: true, server_name: sni, insecure: !AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign' }, transport: { type: 'ws', path: c.path || '/vmws', headers: { Host: sni } } };
    }
  });
})(typeof window !== 'undefined' ? window : global);
