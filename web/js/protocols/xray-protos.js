/* ======================================================
   AetherCore — Xray-core Protocols (9 Protocols)
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  function xrayTlsStream(network, transportObj, useTls, sni) {
    var stream = { network: network };
    if (transportObj) {
      stream[network === 'xhttp' ? 'xhttpSettings' : network === 'ws' ? 'wsSettings' : 'grpcSettings'] = transportObj;
    }
    if (useTls) {
      stream.security = 'tls';
      stream.tlsSettings = {
        serverName: sni || undefined,
        certificates: [{ certificateFile: '/etc/aethercore/certs/cert.pem', keyFile: '/etc/aethercore/certs/key.pem' }]
      };
    } else {
      stream.security = 'none';
    }
    return stream;
  }

  function isBehindArgoOrCdn(proto, cfg, state) {
    if (proto.supportsArgo && state.features.argo.enabled && Number(cfg.port) === Number(state.features.argo.port)) return true;
    return Boolean(proto.supportsCDN && state.cdnIp);
  }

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
      { id: 'flow', label: '流控模式', type: 'select', options: ['xtls-rprx-vision', ''], default: 'xtls-rprx-vision' }
    ],
    buildInbound: function(c) {
      return {
        tag: 'xr-vless-reality', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [{ id: c.uuid, flow: c.flow || '' }], decryption: 'none' },
        streamSettings: {
          network: 'tcp', security: 'reality',
          realitySettings: {
            show: false, target: c.dest || 'www.apple.com:443', xver: 0,
            serverNames: [c.sni || 'www.apple.com'], privateKey: '__XR_REALITY_PRIV__', shortIds: [c.shortId]
          }
        },
        sniffing: { enabled: true, destOverride: ['http', 'tls', 'quic'] }
      };
    },
    buildLink: function(c, s) {
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?encryption=none&security=reality&sni=' + encodeURIComponent(c.sni) +
        '&fp=chrome&pbk=__XR_REALITY_PUB__&sid=' + c.shortId + '&type=tcp' +
        (c.flow ? '&flow=' + c.flow : '') + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-Reality'));
    },
    buildClash: function(c, s) {
      return {
        name: AC.nodeLabel(s, 'XR-Reality'), type: 'vless', server: AC.directHost(s), port: Number(c.port),
        uuid: c.uuid, tls: true, servername: c.sni, 'client-fingerprint': 'chrome', network: 'tcp',
        flow: c.flow || undefined, 'reality-opts': { 'public-key': '__XR_REALITY_PUB__', 'short-id': c.shortId }
      };
    },
    buildSingboxClient: function(c, s) {
      return {
        tag: AC.nodeLabel(s, 'XR-Reality'), type: 'vless', server: AC.directHost(s), server_port: Number(c.port),
        uuid: c.uuid, flow: c.flow || undefined,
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
      { id: 'shortId', label: 'Short ID', type: 'text', gen: 'shortId' }
    ],
    buildInbound: function(c) {
      return {
        tag: 'xr-xhttp-reality', listen: '0.0.0.0', port: Number(c.port), protocol: 'vless',
        settings: { clients: [{ id: c.uuid }], decryption: 'none' },
        streamSettings: {
          network: 'xhttp', xhttpSettings: { path: c.path || '/xhttp-r', mode: c.mode || 'auto' }, security: 'reality',
          realitySettings: { show: false, target: c.dest || 'www.apple.com:443', xver: 0, serverNames: [c.sni || 'www.apple.com'], privateKey: '__XR_REALITY_PRIV__', shortIds: [c.shortId] }
        },
        sniffing: { enabled: true, destOverride: ['http', 'tls', 'quic'] }
      };
    },
    buildLink: function(c, s) {
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?encryption=none&security=reality&sni=' + encodeURIComponent(c.sni) +
        '&fp=chrome&pbk=__XR_REALITY_PUB__&sid=' + c.shortId + '&type=xhttp&mode=' + encodeURIComponent(c.mode || 'auto') +
        '&path=' + encodeURIComponent(c.path || '/xhttp-r') + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-XHTTP-Reality'));
    }
  });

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
        settings: { clients: [{ id: c.uuid }], decryption: 'none' },
        streamSettings: xrayTlsStream('xhttp', { path: c.path || '/xhttp', mode: c.mode || 'auto' }, !useArgo, c.sni || s.domain),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.clientHostFor(this, c, s), AC.clientPortFor(this, c, s)) +
        '?encryption=none&security=tls&sni=' + encodeURIComponent(sni) + '&host=' + encodeURIComponent(sni) +
        '&fp=chrome&type=xhttp&mode=' + encodeURIComponent(c.mode || 'auto') + '&path=' + encodeURIComponent(c.path || '/xhttp') +
        '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-XHTTP-TLS'));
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
        streamSettings: xrayTlsStream('ws', { path: c.path || '/vlws' }, !useArgo, c.sni || s.domain),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      var insec = (!isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign') ? '&allowInsecure=1' : '';
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.clientHostFor(this, c, s), AC.clientPortFor(this, c, s)) +
        '?encryption=none&security=tls&sni=' + encodeURIComponent(sni) + '&host=' + encodeURIComponent(sni) +
        '&type=ws&path=' + encodeURIComponent(c.path || '/vlws') + insec + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-VLESS-WS'));
    },
    buildClash: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return {
        name: AC.nodeLabel(s, 'XR-VLESS-WS'), type: 'vless', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s),
        uuid: c.uuid, tls: true, servername: sni, 'skip-cert-verify': s.features.cert.type === 'selfsign',
        network: 'ws', 'ws-opts': { path: c.path || '/vlws', headers: { Host: sni } }
      };
    },
    buildSingboxClient: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return {
        tag: AC.nodeLabel(s, 'XR-VLESS-WS'), type: 'vless', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s),
        uuid: c.uuid, tls: { enabled: true, server_name: sni, insecure: s.features.cert.type === 'selfsign' },
        transport: { type: 'ws', path: c.path || '/vlws', headers: { Host: sni } }
      };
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
        streamSettings: xrayTlsStream('grpc', { serviceName: c.serviceName || 'acgrpc' }, true, c.sni || s.domain),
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
      return {
        name: AC.nodeLabel(s, 'XR-gRPC'), type: 'vless', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s),
        uuid: c.uuid, tls: true, servername: AC.clientSniFor(this, c, s), 'skip-cert-verify': s.features.cert.type === 'selfsign',
        network: 'grpc', 'grpc-opts': { 'grpc-service-name': c.serviceName || 'acgrpc' }
      };
    },
    buildSingboxClient: function(c, s) {
      return {
        tag: AC.nodeLabel(s, 'XR-gRPC'), type: 'vless', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s),
        uuid: c.uuid, tls: { enabled: true, server_name: AC.clientSniFor(this, c, s), insecure: s.features.cert.type === 'selfsign' },
        transport: { type: 'grpc', service_name: c.serviceName || 'acgrpc' }
      };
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
        streamSettings: xrayTlsStream('ws', { path: c.path || '/vmws' }, !useArgo, c.sni || s.domain),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return 'vmess://' + AC.base64Encode(JSON.stringify({
        v: '2', ps: AC.nodeLabel(s, 'XR-VMess-WS'), add: AC.clientHostFor(this, c, s),
        port: String(AC.clientPortFor(this, c, s)), id: c.uuid, aid: '0', scy: 'auto',
        net: 'ws', type: 'none', host: sni, path: c.path || '/vmws', tls: 'tls', sni: sni
      }));
    },
    buildClash: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return {
        name: AC.nodeLabel(s, 'XR-VMess-WS'), type: 'vmess', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s),
        uuid: c.uuid, alterId: 0, cipher: 'auto', tls: true, servername: sni,
        'skip-cert-verify': !isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign',
        network: 'ws', 'ws-opts': { path: c.path || '/vmws', headers: { Host: sni } }
      };
    },
    buildSingboxClient: function(c, s) {
      var sni = AC.clientSniFor(this, c, s);
      return {
        tag: AC.nodeLabel(s, 'XR-VMess-WS'), type: 'vmess', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s),
        uuid: c.uuid, security: 'auto', alter_id: 0,
        tls: { enabled: true, server_name: sni, insecure: !isBehindArgoOrCdn(this, c, s) && s.features.cert.type === 'selfsign' },
        transport: { type: 'ws', path: c.path || '/vmws', headers: { Host: sni } }
      };
    }
  });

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
        streamSettings: xrayTlsStream('tcp', null, true, c.sni || s.domain),
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      var sni = c.sni || s.domain || AC.directHost(s);
      var insec = s.features.cert.type === 'selfsign' ? '&allowInsecure=1' : '';
      return 'trojan://' + encodeURIComponent(c.password) + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?security=tls&sni=' + encodeURIComponent(sni) + insec + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-Trojan'));
    },
    buildClash: function(c, s) {
      return {
        name: AC.nodeLabel(s, 'XR-Trojan'), type: 'trojan', server: AC.directHost(s), port: Number(c.port),
        password: c.password, sni: c.sni || s.domain || AC.directHost(s), 'skip-cert-verify': s.features.cert.type === 'selfsign'
      };
    },
    buildSingboxClient: function(c, s) {
      return {
        tag: AC.nodeLabel(s, 'XR-Trojan'), type: 'trojan', server: AC.directHost(s), server_port: Number(c.port),
        password: c.password, tls: { enabled: true, server_name: c.sni || s.domain || AC.directHost(s), insecure: s.features.cert.type === 'selfsign' }
      };
    }
  });

  AC.registerProto({
    id: 'xr-ss2022', name: 'Shadowsocks 2022 (Xray)', core: 'xray', transport: 'tcp', icon: 'lock',
    description: '现代 AEAD-2022 加密协议，极低开销无证书依赖',
    tags: [['light', '轻量']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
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
    description: '标准 Socks5 入站（落地解锁、本地转发与中转常用）',
    tags: [['light', '通用']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    needsCert: false, needsDomain: false, defaultPort: 10808,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 10808 },
      { id: 'username', label: '用户名', type: 'text', default: 'aether' },
      { id: 'password', label: '密码', type: 'text', gen: 'password' }
    ],
    buildInbound: function(c) {
      return {
        tag: 'xr-socks5', listen: '0.0.0.0', port: Number(c.port), protocol: 'socks',
        settings: { auth: 'password', accounts: [{ user: c.username || 'aether', pass: c.password }], udp: true },
        sniffing: { enabled: true, destOverride: ['http', 'tls'] }
      };
    },
    buildLink: function(c, s) {
      return 'socks://' + AC.base64Encode((c.username || 'aether') + ':' + c.password) + '@' +
        AC.formatHostPort(AC.directHost(s), c.port) + '#' + encodeURIComponent(AC.nodeLabel(s, 'XR-Socks5'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'XR-Socks5'), type: 'socks5', server: AC.directHost(s), port: Number(c.port), username: c.username || 'aether', password: c.password, udp: true };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'XR-Socks5'), type: 'socks', server: AC.directHost(s), server_port: Number(c.port), username: c.username || 'aether', password: c.password };
    }
  });
})(typeof window !== 'undefined' ? window : global);
