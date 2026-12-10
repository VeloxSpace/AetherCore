// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Protocol Registry & Shared Helpers
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.protocols = [];

  AC.registerProto = function(def) { AC.protocols.push(def); };
  AC.getProtosByCore = function(core) { return AC.protocols.filter(function(p) { return p.core === core; }); };

  AC.ensureProtoDefaults = function(proto, cfg) {
    cfg = cfg || {};
    (proto.fields || []).forEach(function(f) {
      if (cfg[f.id] === undefined || cfg[f.id] === '') {
        if (f.gen === 'uuid') cfg[f.id] = AC.uuid();
        else if (f.gen === 'password') cfg[f.id] = AC.randomPassword(16);
        else if (f.gen === 'shortId') cfg[f.id] = AC.randomHex(8);
        else if (f.gen === 'ss2022') cfg[f.id] = AC.ss2022Key(cfg.method || '2022-blake3-aes-128-gcm');
        else cfg[f.id] = f.default;
      }
    });
    return cfg;
  };

  AC.ensureAllProtoDefaults = function(state) {
    var s = state || AC.state;
    s.selectedProtocols.forEach(function(id) {
      var p = AC.getProto(id);
      if (p) s.protoConfig[id] = AC.ensureProtoDefaults(p, s.protoConfig[id] || {});
    });
  };

  AC.nodeLabel = function(state, suffix) { return ((state && state.nodePrefix) || 'Aether') + '-' + suffix; };

  AC.argoNodeName = function(proto, cfg, state, baseName) {
    var s = state || AC.state;
    if (!AC.isArgoProto(proto, cfg, s)) return AC.nodeLabel(s, baseName);
    var tag = (s.features && s.features.argo && s.features.argo.type === 'fixed') ? '-Argo-Fixed' : '-Argo-Temp';
    return AC.nodeLabel(s, baseName + tag);
  };

  AC.getArgoPort = function(state) {
    var s = state || AC.state;
    var tpId = s.features && s.features.argo && s.features.argo.targetProto;
    if (tpId && (s.selectedProtocols || []).indexOf(tpId) >= 0) {
      var tp = AC.getProto(tpId);
      if (tp) return Number(((s.protoConfig && s.protoConfig[tpId]) || {}).port || tp.defaultPort);
    }
    return Number((s.features && s.features.argo && s.features.argo.port) || 8880);
  };

  AC.isArgoProto = function(proto, cfg, state) {
    var s = state || AC.state;
    if (!proto || !proto.supportsArgo || !s.features || !s.features.argo || !s.features.argo.enabled) return false;
    var tpId = s.features.argo.targetProto;
    if (tpId && (s.selectedProtocols || []).indexOf(tpId) >= 0) {
      return proto.id === tpId;
    }
    return Number((cfg && cfg.port) || proto.defaultPort) === Number(s.features.argo.port);
  };

  AC.isBehindArgoOrCdn = function(proto, cfg, state) {
    if (AC.isArgoProto(proto, cfg, state)) return true;
    return Boolean(proto.supportsCDN && state.cdnIp);
  };

  AC.clientHostFor = function(proto, cfg, state) {
    if (AC.isArgoProto(proto, cfg, state)) {
      if (state.cdnIp) return state.cdnIp;
      if (state.features.argo.type === 'fixed' && state.features.argo.domain) return state.features.argo.domain;
      return '__ARGO_DOMAIN__';
    }
    if (proto.supportsCDN && state.cdnIp) return state.cdnIp;
    return AC.directHost(state);
  };

  AC.clientSniFor = function(proto, cfg, state) {
    if (AC.isArgoProto(proto, cfg, state)) {
      if (state.features.argo.type === 'fixed' && state.features.argo.domain) return state.features.argo.domain;
      return '__ARGO_DOMAIN__';
    }
    return (cfg && cfg.sni) || AC.certDomain(state) || 'www.cloudflare.com';
  };

  AC.clientPortFor = function(proto, cfg, state) {
    if (AC.isArgoProto(proto, cfg, state)) return 443;
    if (proto.supportsCDN && state.cdnIp) return 443;
    return Number(cfg.port || proto.defaultPort);
  };

  AC.xrayTlsStream = function(network, transportObj, useTls, sni) {
    var stream = { network: network };
    if (transportObj) {
      stream[network === 'xhttp' ? 'xhttpSettings' : network === 'ws' ? 'wsSettings' : 'grpcSettings'] = transportObj;
    }
    if (useTls) {
      stream.security = 'tls';
      stream.tlsSettings = {
        // Under self-signed certs AC.certDomain() is '' (no domain was
        // configured), so sni arrives empty and the inbound used to serve
        // TLS with no serverName at all while clients send SNI
        // www.cloudflare.com. Fall back to the cert's own CN/SAN.
        serverName: sni || 'www.cloudflare.com',
        // WS handshakes over HTTP/1.1: leaving ALPN at the default
        // ['h2', 'http/1.1'] lets the client negotiate h2 and the WS
        // upgrade then fails. Pin WS to http/1.1 only.
        alpn: network === 'xhttp' ? ['h2', 'http/1.1'] : (network === 'ws' ? ['http/1.1'] : undefined),
        certificates: [{ certificateFile: '/etc/aethercore/certs/cert.pem', keyFile: '/etc/aethercore/certs/key.pem' }]
      };
    } else {
      stream.security = 'none';
    }
    return stream;
  };

  AC.sbCertTls = function(sni) {
    return {
      // Same fallback as xrayTlsStream: a self-signed cert is issued for
      // www.cloudflare.com, so never leave server_name empty.
      enabled: true, server_name: sni || 'www.cloudflare.com',
      certificate_path: '/etc/aethercore/certs/cert.pem', key_path: '/etc/aethercore/certs/key.pem'
    };
  };

  AC.sbRealityTls = function(c) {
    var parts = (c.dest || 'www.apple.com:443').split(':');
    return {
      enabled: true, server_name: c.sni || 'www.apple.com',
      reality: {
        enabled: true,
        handshake: { server: parts[0], server_port: Number(parts[1]) || 443 },
        private_key: '__SB_REALITY_PRIV__', short_id: [c.shortId]
      }
    };
  };
})(typeof window !== 'undefined' ? window : global);
