// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Sing-box QUIC Protocols (Hysteria2 & TUIC)
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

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
        users: [{ password: c.password }], masquerade: 'https://www.bing.com', tls: AC.sbCertTls(AC.certDomain(s))
      };
    },
    buildLink: function(c, s) {
      var phRange = (AC.features && AC.features.portHop && AC.features.portHop.rangeFor) ? AC.features.portHop.rangeFor(s, 'sb-hysteria2') : s.features.portHop.range;
      var hop = (s.features.portHop.enabled && phRange) ? '&mport=' + phRange : '';
      var insec = s.features.cert.type === 'selfsign' ? '&insecure=1' : '';
      var certDom = AC.certDomain(s) || (s.features.cert.type === 'selfsign' ? 'www.cloudflare.com' : '');
      var sni = certDom ? '&sni=' + encodeURIComponent(certDom) : '';
      return 'hysteria2://' + encodeURIComponent(c.password) + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?' + ('1=1' + sni + insec + hop).replace(/^1=1&?/, '') + '#' + encodeURIComponent(AC.nodeLabel(s, 'Hysteria2'));
    },
    buildClash: function(c, s) {
      var phRange = (AC.features && AC.features.portHop && AC.features.portHop.rangeFor) ? AC.features.portHop.rangeFor(s, 'sb-hysteria2') : s.features.portHop.range;
      var obj = { name: AC.nodeLabel(s, 'Hysteria2'), type: 'hysteria2', server: AC.directHost(s), port: Number(c.port), password: c.password, 'skip-cert-verify': s.features.cert.type === 'selfsign', sni: AC.certDomain(s) || 'www.cloudflare.com' };
      if (s.features.portHop.enabled && phRange) obj.ports = phRange;
      return obj;
    },
    buildSingboxClient: function(c, s) {
      var phRange = (AC.features && AC.features.portHop && AC.features.portHop.rangeFor) ? AC.features.portHop.rangeFor(s, 'sb-hysteria2') : s.features.portHop.range;
      var obj = {
        tag: AC.nodeLabel(s, 'Hysteria2'), type: 'hysteria2', server: AC.directHost(s), server_port: Number(c.port),
        password: c.password, up_mbps: Number(c.upMbps) || 200, down_mbps: Number(c.downMbps) || 500,
        tls: { enabled: true, insecure: s.features.cert.type === 'selfsign', server_name: AC.certDomain(s) || 'www.cloudflare.com' }
      };
      if (s.features.portHop.enabled && phRange) obj.server_ports = [String(phRange).replace('-', ':')];
      return obj;
    }
  });

  AC.registerProto({
    id: 'sb-tuic', name: 'TUIC v5', core: 'singbox', transport: 'udp', icon: 'zap',
    description: '0-RTT QUIC 协议，支持 BBR 拥塞控制（服务端可设 DNAT 重定向，客户端链接仅连主端口）',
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
      // TUIC runs over QUIC/h3: the server TLS must advertise alpn h3
      // (clients already send it); without it the handshake can fail.
      var tls = AC.sbCertTls(AC.certDomain(s));
      tls.alpn = ['h3'];
      return { type: 'tuic', tag: 'sb-tuic', listen: '::', listen_port: Number(c.port), users: [{ uuid: c.uuid, password: c.password }], congestion_control: c.cc || 'bbr', tls: tls };
    },
    buildLink: function(c, s) {
      var insec = s.features.cert.type === 'selfsign' ? '&allow_insecure=1' : '';
      var certDom = AC.certDomain(s) || (s.features.cert.type === 'selfsign' ? 'www.cloudflare.com' : '');
      var sni = certDom ? '&sni=' + encodeURIComponent(certDom) : '';
      return 'tuic://' + c.uuid + ':' + encodeURIComponent(c.password) + '@' + AC.formatHostPort(AC.directHost(s), c.port) +
        '?congestion_control=' + (c.cc || 'bbr') + '&alpn=h3&udp_relay_mode=native' + sni + insec + '#' + encodeURIComponent(AC.nodeLabel(s, 'TUIC'));
    },
    buildClash: function(c, s) {
      return { name: AC.nodeLabel(s, 'TUIC'), type: 'tuic', server: AC.directHost(s), port: Number(c.port), uuid: c.uuid, password: c.password, 'congestion-controller': c.cc || 'bbr', 'udp-relay-mode': 'native', alpn: ['h3'], sni: AC.certDomain(s) || 'www.cloudflare.com', 'skip-cert-verify': s.features.cert.type === 'selfsign' };
    },
    buildSingboxClient: function(c, s) {
      return { tag: AC.nodeLabel(s, 'TUIC'), type: 'tuic', server: AC.directHost(s), server_port: Number(c.port), uuid: c.uuid, password: c.password, congestion_control: c.cc || 'bbr', udp_relay_mode: 'native', tls: { enabled: true, alpn: ['h3'], insecure: s.features.cert.type === 'selfsign', server_name: AC.certDomain(s) || 'www.cloudflare.com' } };
    }
  });
})(typeof window !== 'undefined' ? window : global);
