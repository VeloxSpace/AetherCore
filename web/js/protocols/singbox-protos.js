/* ======================================================
   AetherCore — Sing-box Protocols (8 Protocols)
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  function sbCertTls(sni) {
    return {
      enabled: true,
      server_name: sni || undefined,
      certificate_path: '/etc/aethercore/certs/cert.pem',
      key_path: '/etc/aethercore/certs/key.pem'
    };
  }

  function sbRealityTls(c) {
    var parts = (c.dest || 'www.apple.com:443').split(':');
    return {
      enabled: true,
      server_name: c.sni || 'www.apple.com',
      reality: {
        enabled: true,
        handshake: { server: parts[0], server_port: Number(parts[1]) || 443 },
        private_key: '__SB_REALITY_PRIV__',
        short_id: [c.shortId]
      }
    };
  }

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
      return { type: 'vless', tag: 'sb-vless-reality', listen: '::', listen_port: Number(c.port), users: [{ uuid: c.uuid, flow: c.flow || undefined }], tls: sbRealityTls(c) };
    },
    buildLink: function(c, s) {
      return 'vless://' + c.uuid + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?encryption=none&security=reality&sni=' + encodeURIComponent(c.sni) +
        '&fp=chrome&pbk=__SB_REALITY_PUB__&sid=' + c.shortId + '&type=tcp' +
        (c.flow ? '&flow=' + c.flow : '') + '#' + encodeURIComponent(AC.nodeLabel(s, 'SB-Reality'));
    },
    buildClash: function(c, s) {
      return {
        name: AC.nodeLabel(s, 'SB-Reality'), type: 'vless', server: AC.directHost(s), port: Number(c.port),
        uuid: c.uuid, tls: true, servername: c.sni, 'client-fingerprint': 'chrome', network: 'tcp',
        flow: c.flow || undefined, 'reality-opts': { 'public-key': '__SB_REALITY_PUB__', 'short-id': c.shortId }
      };
    },
    buildSingboxClient: function(c, s) {
      return {
        tag: AC.nodeLabel(s, 'SB-Reality'), type: 'vless', server: AC.directHost(s), server_port: Number(c.port),
        uuid: c.uuid, flow: c.flow || undefined,
        tls: { enabled: true, server_name: c.sni, utls: { enabled: true, fingerprint: 'chrome' }, reality: { enabled: true, public_key: '__SB_REALITY_PUB__', short_id: c.shortId } }
      };
    }
  });

  AC.registerProto({
    id: 'sb-hysteria2', name: 'Hysteria2', core: 'singbox', transport: 'udp', icon: 'activity',
    description: 'QUIC 高速抗丢包协议，支持合法 UDP 端口跳跃与流控',
    tags: [['quic', 'QUIC'], ['rec', '高速']],
    supportsPortHop: true, supportsArgo: false, supportsCDN: false,
    needsCert: true, needsDomain: false, defaultPort: 8443,
    fields: [
      { id: 'port', label: '核心监听端口', type: 'number', default: 8443 },
      { id: 'password', label: '认证密码', type: 'text', gen: 'password' },
      { id: 'upMbps', label: '上行速率 (Mbps)', type: 'number', default: 200 },
      { id: 'downMbps', label: '下行速率 (Mbps)', type: 'number', default: 500 }
    ],
    buildInbound: function(c, s) {
      return {
        type: 'hysteria2', tag: 'sb-hysteria2', listen: '::', listen_port: Number(c.port),
        up_mbps: Number(c.upMbps) || 200, down_mbps: Number(c.downMbps) || 500,
        users: [{ password: c.password }], masquerade: 'https://www.bing.com', tls: sbCertTls(s.domain)
      };
    },
    buildLink: function(c, s) {
      var hop = s.features.portHop.enabled ? '&mport=' + s.features.portHop.range : '';
      var insec = s.features.cert.type === 'selfsign' ? '&insecure=1' : '';
      var sni = s.domain ? '&sni=' + encodeURIComponent(s.domain) : '';
      return 'hysteria2://' + encodeURIComponent(c.password) + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?' + ('1=1' + sni + insec + hop).replace(/^1=1&?/, '') + '#' + encodeURIComponent(AC.nodeLabel(s, 'Hysteria2'));
    },
    buildClash: function(c, s) {
      var obj = { name: AC.nodeLabel(s, 'Hysteria2'), type: 'hysteria2', server: AC.directHost(s), port: Number(c.port), password: c.password, 'skip-cert-verify': s.features.cert.type === 'selfsign', sni: s.domain || AC.directHost(s) };
      if (s.features.portHop.enabled) obj.ports = s.features.portHop.range;
      return obj;
    },
    buildSingboxClient: function(c, s) {
      var obj = {
        tag: AC.nodeLabel(s, 'Hysteria2'), type: 'hysteria2', server: AC.directHost(s), server_port: Number(c.port),
        password: c.password, up_mbps: Number(c.upMbps) || 200, down_mbps: Number(c.downMbps) || 500,
        tls: { enabled: true, insecure: s.features.cert.type === 'selfsign', server_name: s.domain || AC.directHost(s) }
      };
      if (s.features.portHop.enabled) obj.server_ports = [String(s.features.portHop.range).replace('-', ':')];
      return obj;
    }
  });

  AC.registerProto({
    id: 'sb-tuic', name: 'TUIC v5', core: 'singbox', transport: 'udp', icon: 'zap',
    description: '0-RTT QUIC 协议，支持 BBR 拥塞控制与 UDP 端口跳跃',
    tags: [['quic', 'QUIC']],
    supportsPortHop: true, supportsArgo: false, supportsCDN: false,
    needsCert: true, needsDomain: false, defaultPort: 9443,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 9443 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'password', label: '密码', type: 'text', gen: 'password' },
      { id: 'cc', label: '拥塞控制', type: 'select', options: ['bbr', 'cubic', 'new_reno'], default: 'bbr' }
    ],
    buildInbound: function(c, s) {
      return { type: 'tuic', tag: 'sb-tuic', listen: '::', listen_port: Number(c.port), users: [{ uuid: c.uuid, password: c.password }], congestion_control: c.cc || 'bbr', tls: sbCertTls(s.domain) };
    },
    buildLink: function(c, s) {
      var port = s.features.portHop.enabled ? s.features.portHop.range.split('-')[0] : c.port;
      var insec = s.features.cert.type === 'selfsign' ? '&allow_insecure=1' : '';
      return 'tuic://' + c.uuid + ':' + encodeURIComponent(c.password) + '@' + AC.formatHostPort(AC.directHost(s), port) +
        '?congestion_control=' + (c.cc || 'bbr') + '&alpn=h3&udp_relay_mode=native' + insec + '#' + encodeURIComponent(AC.nodeLabel(s, 'TUIC'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'TUIC'), type: 'tuic', server: AC.directHost(s), port: Number(c.port), uuid: c.uuid, password: c.password, 'congestion-controller': c.cc || 'bbr', 'udp-relay-mode': 'native', alpn: ['h3'], 'skip-cert-verify': s.features.cert.type === 'selfsign' };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'TUIC'), type: 'tuic', server: AC.directHost(s), server_port: Number(c.port), uuid: c.uuid, password: c.password, congestion_control: c.cc || 'bbr', udp_relay_mode: 'native', tls: { enabled: true, alpn: ['h3'], insecure: s.features.cert.type === 'selfsign', server_name: s.domain || AC.directHost(s) } };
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
      return { type: 'anytls', tag: 'sb-anytls', listen: '::', listen_port: Number(c.port), users: [{ name: 'ac', password: c.password }], tls: sbCertTls(s.domain) };
    },
    buildLink: function(c, s) {
      var insec = s.features.cert.type === 'selfsign' ? '?insecure=1' : '';
      return 'anytls://' + encodeURIComponent(c.password) + '@' + AC.formatHostPort(AC.directHost(s), c.port) + insec + '#' + encodeURIComponent(AC.nodeLabel(s, 'AnyTLS'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'AnyTLS'), type: 'anytls', server: AC.directHost(s), port: Number(c.port), password: c.password, 'skip-cert-verify': s.features.cert.type === 'selfsign', sni: s.domain || AC.directHost(s) };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'AnyTLS'), type: 'anytls', server: AC.directHost(s), server_port: Number(c.port), password: c.password, tls: { enabled: true, insecure: s.features.cert.type === 'selfsign', server_name: s.domain || AC.directHost(s) } };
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
      return { type: 'anytls', tag: 'sb-any-reality', listen: '::', listen_port: Number(c.port), users: [{ name: 'ac', password: c.password }], tls: sbRealityTls(c) };
    },
    buildLink: function(c, s) {
      return 'anytls://' + encodeURIComponent(c.password) + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?security=reality&sni=' + encodeURIComponent(c.sni) + '&fp=chrome&pbk=__SB_REALITY_PUB__&sid=' + c.shortId +
        '#' + encodeURIComponent(AC.nodeLabel(s, 'Any-Reality'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'Any-Reality'), type: 'anytls', server: AC.directHost(s), port: Number(c.port), password: c.password, sni: c.sni, 'client-fingerprint': 'chrome', 'reality-opts': { 'public-key': '__SB_REALITY_PUB__', 'short-id': c.shortId } };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'Any-Reality'), type: 'anytls', server: AC.directHost(s), server_port: Number(c.port), password: c.password, tls: { enabled: true, server_name: c.sni, utls: { enabled: true, fingerprint: 'chrome' }, reality: { enabled: true, public_key: '__SB_REALITY_PUB__', short_id: c.shortId } } };
    }
  });

  AC.registerProto({
    id: 'sb-vmess-ws', name: 'VMess+WS (Sing-box)', core: 'singbox', transport: 'tcp', icon: 'cloud',
    description: 'Sing-box 原生 VMess-WS，配合 Argo 隧道或 CDN 轻量稳定',
    tags: [['cdn', 'CDN/Argo'], ['rec', 'Argo首选']],
    supportsPortHop: false, supportsArgo: true, supportsCDN: true,
    needsCert: false, needsDomain: false, defaultPort: 8880,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 8880 },
      { id: 'uuid', label: 'UUID', type: 'text', gen: 'uuid' },
      { id: 'path', label: 'WS 路径', type: 'text', default: '/sbvm' }
    ],
    buildInbound: function(c, s) {
      var useArgo = s.features.argo.enabled && Number(c.port) === Number(s.features.argo.port);
      var obj = { type: 'vmess', tag: 'sb-vmess-ws', listen: '::', listen_port: Number(c.port), users: [{ uuid: c.uuid, alterId: 0 }], transport: { type: 'ws', path: c.path || '/sbvm' } };
      if (!useArgo && (s.domain || s.features.cert.type !== 'selfsign')) obj.tls = sbCertTls(s.domain);
      return obj;
    },
    buildLink: function(c, s) {
      var useArgo = s.features.argo.enabled && Number(c.port) === Number(s.features.argo.port);
      var useTls = useArgo || Boolean(s.cdnIp) || Boolean(s.domain);
      var sni = AC.clientSniFor(this, c, s);
      return 'vmess://' + AC.base64Encode(JSON.stringify({
        v: '2', ps: AC.nodeLabel(s, 'SB-VMess-WS'), add: AC.clientHostFor(this, c, s), port: String(AC.clientPortFor(this, c, s)),
        id: c.uuid, aid: '0', scy: 'auto', net: 'ws', type: 'none', host: useTls ? sni : '', path: c.path || '/sbvm', tls: useTls ? 'tls' : '', sni: useTls ? sni : ''
      }));
    },
    buildClash: function(c, s) {
      var useArgo = s.features.argo.enabled && Number(c.port) === Number(s.features.argo.port);
      var useTls = useArgo || Boolean(s.cdnIp) || Boolean(s.domain);
      var sni = AC.clientSniFor(this, c, s);
      return { name: AC.nodeLabel(s, 'SB-VMess-WS'), type: 'vmess', server: AC.clientHostFor(this, c, s), port: AC.clientPortFor(this, c, s), uuid: c.uuid, alterId: 0, cipher: 'auto', tls: useTls, servername: useTls ? sni : undefined, network: 'ws', 'ws-opts': { path: c.path || '/sbvm', headers: useTls ? { Host: sni } : {} } };
    },
    buildSingboxClient: function(c, s) {
      var useArgo = s.features.argo.enabled && Number(c.port) === Number(s.features.argo.port);
      var useTls = useArgo || Boolean(s.cdnIp) || Boolean(s.domain);
      var sni = AC.clientSniFor(this, c, s);
      var out = { tag: AC.nodeLabel(s, 'SB-VMess-WS'), type: 'vmess', server: AC.clientHostFor(this, c, s), server_port: AC.clientPortFor(this, c, s), uuid: c.uuid, security: 'auto', alter_id: 0, transport: { type: 'ws', path: c.path || '/sbvm', headers: useTls ? { Host: sni } : {} } };
      if (useTls) out.tls = { enabled: true, server_name: sni };
      return out;
    }
  });

  AC.registerProto({
    id: 'sb-naive', name: 'NaiveProxy', core: 'singbox', transport: 'tcp', icon: 'globe',
    description: '基于 Chrome HTTP/2 TLS 协议栈的高伪装入站（需域名与证书）',
    tags: [['tls', '需域名']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
    needsCert: true, needsDomain: true, defaultPort: 12443,
    fields: [
      { id: 'port', label: '监听端口', type: 'number', default: 12443 },
      { id: 'username', label: '用户名', type: 'text', default: 'aether' },
      { id: 'password', label: '密码', type: 'text', gen: 'password' }
    ],
    buildInbound: function(c, s) {
      return { type: 'naive', tag: 'sb-naive', listen: '::', listen_port: Number(c.port), users: [{ username: c.username || 'aether', password: c.password }], tls: sbCertTls(s.domain) };
    },
    buildLink: function(c, s) {
      return 'naive+https://' + encodeURIComponent(c.username || 'aether') + ':' + encodeURIComponent(c.password) +
        '@' + AC.formatHostPort(s.domain || AC.directHost(s), c.port) + '#' + encodeURIComponent(AC.nodeLabel(s, 'Naive'));
    }
  });

  AC.registerProto({
    id: 'sb-ss2022', name: 'Shadowsocks 2022 (Sing-box)', core: 'singbox', transport: 'tcp', icon: 'lock',
    description: 'Sing-box 原生 SS2022，支持直接走原生 WARP 出口分流',
    tags: [['light', '轻量']],
    supportsPortHop: false, supportsArgo: false, supportsCDN: false,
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
