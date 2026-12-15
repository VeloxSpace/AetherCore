// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Xray CDN & Argo Protocols
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  AC.registerProto({
    id: 'xr-xhttp-tls', name: 'VLESS+XHTTP+TCP', core: 'xray', transport: 'tcp', icon: 'cloud',
    description: '支持 TCP 直连 (none)、TLS；Argo 固定隧道时走优选 IP',
    tags: [['cdn', 'TCP / CDN'], ['cap', 'Argo 可选 · 仅固定']],
    supportsPortHop: false, supportsArgo: true, argoFixedOnly: true, supportsCDN: true,
    needsCert: true, needsDomain: false, defaultPort: 8444,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 8444 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'path', label: 'XHTTP 路径', type: 'text', default: '/xhttp' },
      { id: 'mode', label: '传输模式', type: 'select', options: ['auto', 'stream-one', 'stream-up', 'packet-up'], default: 'auto' },
      { id: 'security', label: 'TLS 模式', type: 'select', options: ['auto', 'tls', 'none'], default: 'auto' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' },
      { id: 'vision', label: '加密档（Vision + ML-KEM）', type: 'select', options: ['', 'vision'], default: '' }
    ],
    buildInbound: function(c, s) {
      var useArgo = AC.isArgoProto(this, c, s);
      var secMode = c.security || 'auto';
      var useTls = secMode === 'none' ? false : (secMode === 'tls' ? true : !useArgo);
      var vision = AC.isXhttpVision(this, c);
      var mlkem = AC.mlkemFor(this, c, s);
      var clientObj = { id: c.uuid };
      // v17: Vision on XHTTP is only legal with ML-KEM (see
      // registry.js). The档 sets it; the old plain-TCP default used
      // to set it unconditionally — that combo (Vision, no ML-KEM,
      // XHTTP) is rejected by Xray, so it now only survives when
      // ML-KEM is actually effective (global switch or this档).
      if (vision || (!useTls && !useArgo && mlkem)) clientObj.flow = 'xtls-rprx-vision';
      return {
        tag: 'xr-xhttp-tls', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [clientObj], decryption: mlkem ? '__XR_VLESS_DEC__' : 'none' },
        streamSettings: AC.xrayTlsStream('xhttp', { path: c.path || '/xhttp', mode: c.mode || 'auto' }, useTls, c.sni || AC.certDomain(s)),
        sniffing: { enabled: true, destOverride: ['http', 'tls', 'quic'] }
      };
    },
    buildLink: function(c, s) {
      var useArgo = AC.isArgoProto(this, c, s);
      // plainTcp only when NOT behind Argo: under Argo the client
      // still speaks TLS to the Cloudflare edge even with
      // security=none (none strips origin TLS only, which Argo
      // already does), so the link keeps security=tls + SNI.
      // Validator warns about this combination.
      var plainTcp = c.security === 'none' && !useArgo;
      var vision = AC.isXhttpVision(this, c);
      var mlkem = AC.mlkemFor(this, c, s);
      var sni = AC.clientSniFor(this, c, s);
      if (plainTcp) {
        return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
          '?encryption=' + (mlkem ? '__XR_VLESS_ENC__' : 'none') +
          ((vision || mlkem) ? '&flow=xtls-rprx-vision' : '') + '&security=none' +
          '&type=xhttp&mode=' + encodeURIComponent(c.mode || 'auto') + '&path=' + encodeURIComponent(c.path || '/xhttp') +
          '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-XHTTP-TCP'));
      }
      // Xray-core v26 removed allowInsecure from TLS: a self-signed cert
      // is trusted by pinning its SHA-256 fingerprint (pcs). The
      // fingerprint is filled in at deploy time from cert.pem.
      var pcs = (!AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign') ? '&pcs=__CERT_SHA256__' : '';
      var vcn = '&vcn=' + encodeURIComponent(sni);
      var label = useArgo ? AC.argoNodeName(this, c, s, 'XR-XHTTP') : AC.nodeLabel(s, 'XR-XHTTP-TLS');
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.clientHostFor(this, c, s), AC.clientPortFor(this, c, s)) +
        '?encryption=' + (mlkem ? '__XR_VLESS_ENC__' : 'none') + '&security=tls&sni=' + encodeURIComponent(sni) + '&host=' + encodeURIComponent(sni) +
        (vision ? '&flow=xtls-rprx-vision' : '') +
        '&alpn=h2&fp=chrome&type=xhttp&mode=' + encodeURIComponent(c.mode || 'auto') + '&path=' + encodeURIComponent(c.path || '/xhttp') +
        pcs + vcn + '#' + encodeURIComponent(label);
    },
    buildClash: function(c, s) {
      var useArgo = AC.isArgoProto(this, c, s);
      var plainTcp = c.security === 'none' && !useArgo;
      var vision = AC.isXhttpVision(this, c);
      var mlkem = AC.mlkemFor(this, c, s);
      var sni = AC.clientSniFor(this, c, s);
      var label = plainTcp ? AC.nodeLabel(s, 'XR-XHTTP-TCP') : (useArgo ? AC.argoNodeName(this, c, s, 'XR-XHTTP') : AC.nodeLabel(s, 'XR-XHTTP-TLS'));
      return {
        name: label, type: 'vless',
        server: plainTcp ? AC.directHost(s) : AC.clientHostFor(this, c, s),
        port: plainTcp ? Number(c.port) : AC.clientPortFor(this, c, s),
        uuid: c.uuid, tls: !plainTcp, udp: true, servername: plainTcp ? undefined : sni, 'client-fingerprint': 'chrome',
        alpn: plainTcp ? undefined : ['h2'],
        flow: (vision || (plainTcp && mlkem)) ? 'xtls-rprx-vision' : undefined,
        encryption: mlkem ? '__XR_VLESS_ENC__' : undefined,
        'skip-cert-verify': !plainTcp && !AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign',
        network: 'xhttp', 'xhttp-opts': { path: c.path || '/xhttp', host: plainTcp ? undefined : sni, mode: c.mode || 'auto' }
      };
    },
    buildSingboxClient: function(c, s) {
      // sing-box has no xhttp transport in any version (its transports
      // are http/ws/quic/grpc/httpupgrade only), so emitting one makes
      // the whole subscription fail to load ("unknown transport type:
      // xhttp"). XHTTP nodes stay in the links and Clash subscription
      // (Throne's Xray core and Mihomo both support xhttp) and are
      // simply absent from the sing-box JSON.
      return null;
    }
  });

  AC.registerProto({
    id: 'xr-xhttp-udp', name: 'VLESS+XHTTP+UDP/H3', core: 'xray', transport: 'udp', icon: 'zap',
    description: '基于 HTTP/3 QUIC 与 force-brutal 拥塞控制的 UDP XHTTP（服务端支持 DNAT 端口跳跃，部分客户端不一定支持跳跃）',
    tags: [['quic', 'H3 UDP'], ['cdn', 'XHTTP']],
    supportsPortHop: true, supportsArgo: false, supportsCDN: false,
    needsCert: true, needsDomain: false, defaultPort: 21443,
    fields: [
      { id: 'port', label: '监听端口 (UDP)', type: 'number', default: 21443 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'path', label: 'XHTTP 路径', type: 'text', default: '/xhttp-udp' },
      { id: 'brutalUp', label: 'Brutal 上行速率', type: 'text', default: '100 mbps' },
      { id: 'sni', label: '域名 / SNI', type: 'text', default: '' },
      { id: 'vision', label: '加密档（Vision + ML-KEM）', type: 'select', options: ['', 'vision'], default: '' }
    ],
    buildInbound: function(c, s) {
      var brutal = c.brutalUp || '100 mbps';
      var vision = AC.isXhttpVision(this, c);
      var mlkem = AC.mlkemFor(this, c, s);
      var client = { id: c.uuid };
      if (vision) client.flow = 'xtls-rprx-vision';
      return {
        tag: 'xr-xhttp-udp', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [client], decryption: mlkem ? '__XR_VLESS_DEC__' : 'none' },
        streamSettings: {
          network: 'xhttp',
          security: 'tls',
          tlsSettings: {
            serverName: c.sni || AC.certDomain(s) || 'www.cloudflare.com',
            alpn: ['h3'],
            certificates: [{ certificateFile: '/etc/aethercore/certs/cert.pem', keyFile: '/etc/aethercore/certs/key.pem' }]
          },
          xhttpSettings: { path: c.path || '/xhttp-udp', mode: 'stream-one' },
          finalmask: { quicParams: { congestion: 'force-brutal', brutalUp: brutal } }
        },
        sniffing: { enabled: true, destOverride: ['http', 'tls', 'quic'] }
      };
    },
    buildLink: function(c, s) {
      var sni = c.sni || AC.certDomain(s) || 'www.cloudflare.com';
      var vision = AC.isXhttpVision(this, c);
      var mlkem = AC.mlkemFor(this, c, s);
      // Xray-core v26 dropped allowInsecure; self-signed trust is pinned
      // with the cert SHA-256 fingerprint (pcs).
      var pcs = s.features.cert.type === 'selfsign' ? '&pcs=__CERT_SHA256__' : '';
      var fm = encodeURIComponent(JSON.stringify({ quicParams: { congestion: 'force-brutal', brutalUp: c.brutalUp || '100 mbps' } }));
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?encryption=' + (mlkem ? '__XR_VLESS_ENC__' : 'none') + '&security=tls&sni=' + encodeURIComponent(sni) +
        (vision ? '&flow=xtls-rprx-vision' : '') +
        '&fp=chrome&alpn=h3&type=xhttp&path=' + encodeURIComponent(c.path || '/xhttp-udp') + '&mode=stream-one&fm=' + fm +
        pcs + '&vcn=' + encodeURIComponent(sni) + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-XHTTP-UDP'));
    },
    buildClash: function(c, s) {
      var sni = c.sni || AC.certDomain(s) || 'www.cloudflare.com';
      var vision = AC.isXhttpVision(this, c);
      var mlkem = AC.mlkemFor(this, c, s);
      return {
        name: AC.nodeLabel(s, 'XR-XHTTP-UDP'), type: 'vless', server: AC.directHost(s), port: Number(c.port),
        uuid: c.uuid, tls: true, udp: true, servername: sni, 'client-fingerprint': 'chrome', alpn: ['h3'],
        flow: vision ? 'xtls-rprx-vision' : undefined, encryption: mlkem ? '__XR_VLESS_ENC__' : undefined,
        'skip-cert-verify': s.features.cert.type === 'selfsign',
        network: 'xhttp', 'xhttp-opts': { path: c.path || '/xhttp-udp', host: sni, mode: 'stream-one' }
      };
    },
    buildSingboxClient: function(c, s) {
      // See xr-xhttp-tls above: sing-box has no xhttp transport, so
      // this node must not appear in the sing-box subscription at all.
      return null;
    }
  });

  AC.registerProto({
    id: 'xr-vless-ws', name: 'VLESS+WS+TLS', core: 'xray', transport: 'tcp', icon: 'globe',
    description: '经典 WebSocket 传输，直连 TLS；Argo 隧道时走优选 IP',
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
      var pcs = (!AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign') ? '&pcs=__CERT_SHA256__' : '';
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.clientHostFor(this, c, s), AC.clientPortFor(this, c, s)) +
        '?encryption=none&security=tls&sni=' + encodeURIComponent(sni) + '&host=' + encodeURIComponent(sni) +
        '&type=ws&path=' + encodeURIComponent(c.path || '/vlws') + pcs + '#' + encodeURIComponent(AC.argoNodeName(this, c, s, 'XR-VLESS-WS'));
    },
    buildClash: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { name: AC.argoNodeName(this, c, s, 'XR-VLESS-WS'), type: 'vless', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: true, servername: sni, 'skip-cert-verify': !AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign', network: 'ws', 'ws-opts': { path: c.path || '/vlws', headers: { Host: sni } } };
    },
    buildSingboxClient: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { tag: AC.argoNodeName(this, c, s, 'XR-VLESS-WS'), type: 'vless', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: { enabled: true, server_name: sni, insecure: !AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign' }, transport: { type: 'ws', path: c.path || '/vlws', headers: { Host: sni } } };
    }
  });

  AC.registerProto({
    id: 'xr-vless-grpc', name: 'VLESS+gRPC+TLS', core: 'xray', transport: 'tcp', icon: 'activity',
    description: '基于 HTTP/2 多路复用，直连 TLS',
    tags: [['cdn', 'gRPC / CDN']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: true,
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
      var pcs = (!AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign') ? '&pcs=__CERT_SHA256__' : '';
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.clientHostFor(this, c, s), AC.clientPortFor(this, c, s)) +
        '?encryption=none&security=tls&sni=' + encodeURIComponent(sni) + '&fp=chrome&type=grpc&serviceName=' + encodeURIComponent(c.serviceName || 'acgrpc') +
        pcs + '#' + encodeURIComponent(AC.argoNodeName(this, c, s, 'XR-gRPC'));
    },
    buildClash: function(c, s) {
      return { name: AC.argoNodeName(this, c, s, 'XR-gRPC'), type: 'vless', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: true, servername: AC.clientSniFor(this, c, s), 'skip-cert-verify': !AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign', network: 'grpc', 'grpc-opts': { 'grpc-service-name': c.serviceName || 'acgrpc' } };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.argoNodeName(this, c, s, 'XR-gRPC'), type: 'vless', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s), uuid: c.uuid, tls: { enabled: true, server_name: AC.clientSniFor(this, c, s), insecure: !AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign' }, transport: { type: 'grpc', service_name: c.serviceName || 'acgrpc' } };
    }
  });

  AC.registerProto({
    id: 'xr-vmess-ws', name: 'VMess+WS+TLS', core: 'xray', transport: 'tcp', icon: 'cloud',
    description: '高兼容性 WS 传输协议，直连 TLS；Argo 隧道时可作为承载节点',
    tags: [['cdn', 'WS / CDN'], ['cap', 'Argo 可选']],
    supportsPortHop: false, supportsArgo: true, supportsCDN: true,
    needsCert: true, needsDomain: false, defaultPort: 2053, cipher: 'aes-128-gcm',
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
        settings: { clients: [{ id: c.uuid, security: 'auto', level: 0 }], disableInsecureEncryption: false },
        streamSettings: AC.xrayTlsStream('ws', { path: c.path || '/vmws' }, !useArgo, c.sni || AC.certDomain(s)),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      var obj = { v: '2', ps: AC.argoNodeName(this, c, s, 'XR-VMess-WS'), add: AC.clientHostFor(this, c, s), port: String(AC.clientPortFor(this, c, s)), id: c.uuid, aid: '0', scy: 'aes-128-gcm', net: 'ws', type: 'none', host: sni, path: c.path || '/vmws', tls: 'tls', sni: sni };
      if (!AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign') { obj.allowInsecure = true; }
      return 'vmess://' + AC.base64Encode(JSON.stringify(obj));
    },
    buildClash: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { name: AC.argoNodeName(this, c, s, 'XR-VMess-WS'), type: 'vmess', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s), uuid: c.uuid, alterId: 0, cipher: 'aes-128-gcm', tls: true, servername: sni, 'skip-cert-verify': !AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign', network: 'ws', 'ws-opts': { path: c.path || '/vmws', headers: { Host: sni } } };
    },
    buildSingboxClient: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return { tag: AC.argoNodeName(this, c, s, 'XR-VMess-WS'), type: 'vmess', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s), uuid: c.uuid, security: 'aes-128-gcm', alter_id: 0, tls: { enabled: true, server_name: sni, insecure: !AC.isBehindArgo(this, c, s) && s.features.cert.type === 'selfsign' }, transport: { type: 'ws', path: c.path || '/vmws', headers: { Host: sni } } };
    }
  });
})(typeof window !== 'undefined' ? window : global);
