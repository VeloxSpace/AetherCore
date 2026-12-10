// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Xray CDN & Argo Protocols
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  AC.registerProto({
    id: 'xr-xhttp-tls', name: 'VLESS+XHTTP+TCP', core: 'xray', transport: 'tcp', icon: 'cloud',
    description: '支持 TCP 直连 (none)、TLS/CDN 优选；第 3 步开启固定隧道后可走 Argo',
    tags: [['cdn', 'TCP / CDN'], ['cap', 'Argo 可选 · 仅固定']],
    supportsPortHop: false, supportsArgo: true, argoFixedOnly: true, supportsCDN: true,
    needsCert: true, needsDomain: false, defaultPort: 8444,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 8444 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'path', label: 'XHTTP 路径', type: 'text', default: '/xhttp' },
      { id: 'mode', label: '传输模式', type: 'select', options: ['auto', 'stream-one', 'stream-up', 'packet-up'], default: 'auto' },
      { id: 'security', label: 'TLS 模式', type: 'select', options: ['auto', 'tls', 'none'], default: 'auto' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' }
    ],
    buildInbound: function(c, s) {
      var useArgo = AC.isArgoProto(this, c, s);
      var secMode = c.security || 'auto';
      var useTls = secMode === 'none' ? false : (secMode === 'tls' ? true : !useArgo);
      var clientObj = { id: c.uuid };
      if (!useTls && !useArgo) clientObj.flow = 'xtls-rprx-vision';
      return {
        tag: 'xr-xhttp-tls', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [clientObj], decryption: s.mlkem768 ? '__XR_VLESS_DEC__' : 'none' },
        streamSettings: AC.xrayTlsStream('xhttp', { path: c.path || '/xhttp', mode: c.mode || 'auto' }, useTls, c.sni || AC.certDomain(s)),
        sniffing: { enabled: true, destOverride: ['http', 'tls', 'quic'] }
      };
    },
    buildLink: function(c, s) {
      var useArgo = AC.isArgoProto(this, c, s);
      var plainTcp = c.security === 'none' && !useArgo && !s.cdnIp;
      var sni = AC.clientSniFor(this, c, s);
      if (plainTcp) {
        return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
          '?encryption=' + (s.mlkem768 ? '__XR_VLESS_ENC__' : 'none') + '&flow=xtls-rprx-vision&security=none' +
          '&type=xhttp&mode=' + encodeURIComponent(c.mode || 'auto') + '&path=' + encodeURIComponent(c.path || '/xhttp') +
          '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-XHTTP-TCP'));
      }
      // Xray-core v26 removed allowInsecure from TLS: a self-signed cert
      // is trusted by pinning its SHA-256 fingerprint (pcs). The
      // fingerprint is filled in at deploy time from cert.pem.
      var pcs = (!AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign') ? '&pcs=__CERT_SHA256__' : '';
      var label = useArgo ? AC.argoNodeName(this, c, s, 'XR-XHTTP') : AC.nodeLabel(s, 'XR-XHTTP-TLS');
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.clientHostFor(this, c, s), AC.clientPortFor(this, c, s)) +
        '?encryption=' + (s.mlkem768 ? '__XR_VLESS_ENC__' : 'none') + '&security=tls&sni=' + encodeURIComponent(sni) + '&host=' + encodeURIComponent(sni) +
        '&alpn=h2&fp=chrome&type=xhttp&mode=' + encodeURIComponent(c.mode || 'auto') + '&path=' + encodeURIComponent(c.path || '/xhttp') +
        pcs + '#' + encodeURIComponent(label);
    },
    buildClash: function(c, s) {
      var useArgo = AC.isArgoProto(this, c, s);
      var plainTcp = c.security === 'none' && !useArgo && !s.cdnIp;
      var sni = AC.clientSniFor(this, c, s);
      var label = plainTcp ? AC.nodeLabel(s, 'XR-XHTTP-TCP') : (useArgo ? AC.argoNodeName(this, c, s, 'XR-XHTTP') : AC.nodeLabel(s, 'XR-XHTTP-TLS'));
      return {
        name: label, type: 'vless',
        server: plainTcp ? AC.directHost(s) : AC.clientHostFor(this, c, s),
        port: plainTcp ? Number(c.port) : AC.clientPortFor(this, c, s),
        uuid: c.uuid, tls: !plainTcp, udp: true, servername: plainTcp ? undefined : sni, 'client-fingerprint': 'chrome',
        alpn: plainTcp ? undefined : ['h2'],
        flow: plainTcp ? 'xtls-rprx-vision' : undefined,
        'skip-cert-verify': !plainTcp && !AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign',
        network: 'xhttp', 'xhttp-opts': { path: c.path || '/xhttp', host: plainTcp ? undefined : sni, mode: c.mode || 'auto' }
      };
    },
    buildSingboxClient: function(c, s) {
      var useArgo = AC.isArgoProto(this, c, s);
      var plainTcp = c.security === 'none' && !useArgo && !s.cdnIp;
      var sni = AC.clientSniFor(this, c, s);
      var label = useArgo ? AC.argoNodeName(this, c, s, 'XR-XHTTP') : AC.nodeLabel(s, 'XR-XHTTP-TLS');
      if (plainTcp) {
        return { tag: label, type: 'vless', server: AC.directHost(s), server_port: Number(c.port), uuid: c.uuid, flow: 'xtls-rprx-vision', tls: { enabled: false }, transport: { type: 'xhttp', path: c.path || '/xhttp', mode: c.mode || 'auto' } };
      }
      return { tag: label, type: 'vless', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: { enabled: true, server_name: sni, insecure: !AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign', alpn: ['h2'], utls: { enabled: true, fingerprint: 'chrome' } }, transport: { type: 'xhttp', path: c.path || '/xhttp', mode: c.mode || 'auto', headers: { Host: sni } } };
    }
  });

  AC.registerProto({
    id: 'xr-xhttp-udp', name: 'VLESS+XHTTP+TCP/stream-one', core: 'xray', transport: 'tcp', icon: 'zap',
    description: 'XHTTP stream-one 单流传输（TCP）。原 UDP/H3 形态已下线：Xray 的 XHTTP 入站只监听 TCP，服务端从来没有 QUIC/UDP 监听器，streamSettings 里的 finalmask 也不是 Xray 的有效字段、部署校验时直接被忽略，客户端按 H3/QUIC 去连 21443 根本无人应答。',
    tags: [['cdn', 'XHTTP']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    needsCert: true, needsDomain: false, defaultPort: 21443,
    fields: [
      { id: 'port', label: '监听端口 (UDP)', type: 'number', default: 21443 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'path', label: 'XHTTP 路径', type: 'text', default: '/xhttp-udp' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' }
    ],
    buildInbound: function(c, s) {
      return {
        tag: 'xr-xhttp-udp', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [{ id: c.uuid }], decryption: s.mlkem768 ? '__XR_VLESS_DEC__' : 'none' },
        streamSettings: AC.xrayTlsStream('xhttp', { path: c.path || '/xhttp-udp', mode: 'stream-one' }, true, c.sni || AC.certDomain(s)),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = c.sni || AC.certDomain(s) || 'www.cloudflare.com';
      // See xr-xhttp-tls: Xray-core v26 dropped allowInsecure; self-signed
      // trust is pinned with the cert SHA-256 fingerprint (pcs).
      var pcs = s.features.cert.type === 'selfsign' ? '&pcs=__CERT_SHA256__' : '';
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?encryption=' + (s.mlkem768 ? '__XR_VLESS_ENC__' : 'none') + '&security=tls&sni=' + encodeURIComponent(sni) +
        '&fp=chrome&alpn=h2&type=xhttp&path=' + encodeURIComponent(c.path || '/xhttp-udp') + '&mode=stream-one' +
        pcs + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-XHTTP-UDP'));
    },
    buildClash: function(c, s) {
      var sni = c.sni || AC.certDomain(s) || 'www.cloudflare.com';
      return {
        name: AC.nodeLabel(s, 'XR-XHTTP-UDP'), type: 'vless', server: AC.directHost(s), port: Number(c.port),
        uuid: c.uuid, tls: true, udp: true, servername: sni, 'client-fingerprint': 'chrome', alpn: ['h2'],
        'skip-cert-verify': s.features.cert.type === 'selfsign',
        network: 'xhttp', 'xhttp-opts': { path: c.path || '/xhttp-udp', host: sni, mode: 'stream-one' }
      };
    },
    buildSingboxClient: function(c, s) {
      var sni = c.sni || AC.certDomain(s) || 'www.cloudflare.com';
      return { tag: AC.nodeLabel(s, 'XR-XHTTP-UDP'), type: 'vless', server: AC.directHost(s), server_port: Number(c.port), uuid: c.uuid, tls: { enabled: true, server_name: sni, insecure: s.features.cert.type === 'selfsign', alpn: ['h2'], utls: { enabled: true, fingerprint: 'chrome' } }, transport: { type: 'xhttp', path: c.path || '/xhttp-udp', mode: 'stream-one' } };
    }
  });

  AC.registerProto({
    id: 'xr-vless-ws', name: 'VLESS+WS+TLS', core: 'xray', transport: 'tcp', icon: 'globe',
    description: '经典 WebSocket 传输，支持 Cloudflare CDN 优选与 Argo 隧道',
    tags: [['cdn', 'WS / CDN'], ['cap', 'Argo 可选']],
    supportsPortHop: false, supportsArgo: true, supportsCDN: true,
    needsCert: true, needsDomain: true, defaultPort: 8881,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 8881 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'path', label: 'WS 路径', type: 'text', default: '/vlws' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' }
    ],
    buildInbound: function(c, s) {
      var useArgo = AC.isArgoProto(this, c, s);
      return {
        tag: 'xr-vless-ws', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [{ id: c.uuid }], decryption: 'none' },
        streamSettings: AC.xrayTlsStream('ws', { path: c.path || '/vlws' }, !useArgo, c.sni || AC.certDomain(s)),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      // See xr-xhttp-tls: Xray-core v26 dropped allowInsecure; self-signed
      // trust is pinned with the cert SHA-256 fingerprint (pcs).
      var pcs = (!AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign') ? '&pcs=__CERT_SHA256__' : '';
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.clientHostFor(this, c, s), AC.clientPortFor(this, c, s)) +
        '?encryption=none&security=tls&sni=' + encodeURIComponent(sni) + '&host=' + encodeURIComponent(sni) +
        '&type=ws&path=' + encodeURIComponent(c.path || '/vlws') + pcs + '#' + encodeURIComponent(AC.argoNodeName(this, c, s, 'XR-VLESS-WS'));
    },
    buildClash: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { name: AC.argoNodeName(this, c, s, 'XR-VLESS-WS'), type: 'vless', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: true, servername: sni, 'skip-cert-verify': !AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign', network: 'ws', 'ws-opts': { path: c.path || '/vlws', headers: { Host: sni } } };
    },
    buildSingboxClient: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { tag: AC.argoNodeName(this, c, s, 'XR-VLESS-WS'), type: 'vless', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: { enabled: true, server_name: sni, insecure: !AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign' }, transport: { type: 'ws', path: c.path || '/vlws', headers: { Host: sni } } };
    }
  });

  AC.registerProto({
    id: 'xr-vless-grpc', name: 'VLESS+gRPC+TLS', core: 'xray', transport: 'tcp', icon: 'activity',
    description: '基于 HTTP/2 多路复用，支持 Cloudflare gRPC 与固定隧道',
    tags: [['cdn', 'gRPC / CDN'], ['cap', 'Argo 可选 · 仅固定']],
    supportsPortHop: false, supportsArgo: true, argoFixedOnly: true, supportsCDN: true,
    needsCert: true, needsDomain: true, defaultPort: 2083,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 2083 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'serviceName', label: 'gRPC ServiceName', type: 'text', default: 'acgrpc' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' }
    ],
    buildInbound: function(c, s) {
      var useArgo = AC.isArgoProto(this, c, s);
      return {
        tag: 'xr-vless-grpc', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [{ id: c.uuid }], decryption: 'none' },
        streamSettings: AC.xrayTlsStream('grpc', { serviceName: c.serviceName || 'acgrpc' }, !useArgo, c.sni || AC.certDomain(s)),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      // See xr-xhttp-tls: Xray-core v26 dropped allowInsecure; self-signed
      // trust is pinned with the cert SHA-256 fingerprint (pcs).
      var pcs = (!AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign') ? '&pcs=__CERT_SHA256__' : '';
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.clientHostFor(this, c, s), AC.clientPortFor(this, c, s)) +
        '?encryption=none&security=tls&sni=' + encodeURIComponent(sni) + '&fp=chrome&type=grpc&serviceName=' + encodeURIComponent(c.serviceName || 'acgrpc') +
        pcs + '#' + encodeURIComponent(AC.argoNodeName(this, c, s, 'XR-gRPC'));
    },
    buildClash: function(c, s) {
      return { name: AC.argoNodeName(this, c, s, 'XR-gRPC'), type: 'vless', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: true, servername: AC.clientSniFor(this, c, s), 'skip-cert-verify': !AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign', network: 'grpc', 'grpc-opts': { 'grpc-service-name': c.serviceName || 'acgrpc' } };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.argoNodeName(this, c, s, 'XR-gRPC'), type: 'vless', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: { enabled: true, server_name: AC.clientSniFor(this, c, s), insecure: !AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign' }, transport: { type: 'grpc', service_name: c.serviceName || 'acgrpc' } };
    }
  });

  AC.registerProto({
    id: 'xr-vmess-ws', name: 'VMess+WS+TLS', core: 'xray', transport: 'tcp', icon: 'cloud',
    description: '高兼容性 CDN 传输协议，开启 Argo 隧道时可作为承载节点',
    tags: [['cdn', 'WS / CDN'], ['cap', 'Argo 可选']],
    supportsPortHop: false, supportsArgo: true, supportsCDN: true,
    needsCert: true, needsDomain: false, defaultPort: 2053,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 2053 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'path', label: 'WS 路径', type: 'text', default: '/vmws' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' }
    ],
    buildInbound: function(c, s) {
      var useArgo = AC.isArgoProto(this, c, s);
      return {
        tag: 'xr-vmess-ws', listen: '0.0.0.0', port: Number(c.port), protocol: 'vmess',
        settings: { clients: [{ id: c.uuid }] },
        streamSettings: AC.xrayTlsStream('ws', { path: c.path || '/vmws' }, !useArgo, c.sni || AC.certDomain(s)),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      var allowInsecure = (!AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign') ? '1' : '';
      return 'vmess://' + AC.base64Encode(JSON.stringify({ v: '2', ps: AC.argoNodeName(this, c, s, 'XR-VMess-WS'), add: AC.clientHostFor(this, c, s), port: String(AC.clientPortFor(this, c, s)), id: c.uuid, aid: '0', scy: 'auto', net: 'ws', type: 'none', host: sni, path: c.path || '/vmws', tls: 'tls', sni: sni, allowInsecure: allowInsecure }));
    },
    buildClash: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { name: AC.argoNodeName(this, c, s, 'XR-VMess-WS'), type: 'vmess', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s), uuid: c.uuid, alterId: 0, cipher: 'auto', tls: true, servername: sni, 'skip-cert-verify': !AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign', network: 'ws', 'ws-opts': { path: c.path || '/vmws', headers: { Host: sni } } };
    },
    buildSingboxClient: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { tag: AC.argoNodeName(this, c, s, 'XR-VMess-WS'), type: 'vmess', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s), uuid: c.uuid, security: 'auto', alter_id: 0, tls: { enabled: true, server_name: sni, insecure: !AC.isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign' }, transport: { type: 'ws', path: c.path || '/vmws', headers: { Host: sni } } };
    }
  });
})(typeof window !== 'undefined' ? window : global);
