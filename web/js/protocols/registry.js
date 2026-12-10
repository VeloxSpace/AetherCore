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

  // v15: a node is "behind" something only when it is the Argo target.
  // The CDN preferred IP used to reroute every supportsCDN protocol to
  // cdnIp:443 (see clientHostFor/clientPortFor below) — live, that made
  // all five CDN protocols dial 162.159.82.8:443 even though Step 4 shows
  // a different listen port for each, and all four TLS ones failed
  // (V2rayN -1, Clash Timeout) because the edge has no cert for the
  // configured SNI. Pan's rule, 2026-12-11: the preferred IP lands on
  // the Argo node only; every other TLS node stays direct, and the
  // certificate decides how it is reached. So this is Argo-only now;
  // a direct node under a self-signed cert gets its pcs / allowInsecure
  // / skip-cert-verify back instead of having them suppressed.
  AC.isBehindArgo = function(proto, cfg, state) {
    return AC.isArgoProto(proto, cfg, state);
  };

  AC.clientHostFor = function(proto, cfg, state) {
    if (AC.isArgoProto(proto, cfg, state)) {
      if (state.cdnIp) return state.cdnIp;
      if (state.features.argo.type === 'fixed' && state.features.argo.domain) return state.features.argo.domain;
      return '__ARGO_DOMAIN__';
    }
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
    return Number(cfg.port || proto.defaultPort);
  };

  // v17: per-node XHTTP Vision + ML-KEM档. The three XHTTP forms
  // (xr-xhttp-tls / -udp / -reality) each carry a `vision` field
  // ('vision' = on, '' = off). The档 is always Vision AND ML-KEM
  // together, never Vision alone: Xray only allows
  // flow=xtls-rprx-vision on raw TCP + TLS/REALITY, or — with VLESS
  // Encryption enabled — on any transport (xtls.github.io VLESS
  // docs: "XTLS is available only in TCP+TLS/REALITY" or "VLESS
  // Encryption: no underlying transport restrictions"). XHTTP is
  // not raw TCP, so Vision alone on any of the three forms is
  // rejected by Xray ("XTLS only supports TLS and REALITY directly
  // for now"); Vision + ML-KEM is legal on all three, including
  // UDP/H3 (non-TCP: Xray only penetrates the encryption layer,
  // no kernel splice — the flow still applies).
  AC.XHTTP_VISION_IDS = ['xr-xhttp-tls', 'xr-xhttp-udp', 'xr-xhttp-reality'];
  AC.isXhttpVision = function(proto, cfg) {
    return !!proto && AC.XHTTP_VISION_IDS.indexOf(proto.id) >= 0 && !!cfg && cfg.vision === 'vision';
  };
  // ML-KEM effective for one node: the global Step-1 switch, or this
  // node's own Vision档 (selecting the档 auto-enables ML-KEM for
  // that node — the user never has to go back to Step 1).
  AC.mlkemFor = function(proto, cfg, state) {
    var s = state || AC.state;
    return !!(s.mlkem768 || AC.isXhttpVision(proto, cfg));
  };
  // ML-KEM keys must be generated at deploy time whenever any
  // selected node needs them — global switch on, or any XHTTP node
  // with the档 on. Keys stay one pair per deployment (a single
  // `xray vlessenc` run); per-node independence is the selection,
  // not the key pair — every Vision node shares the same decryption
  // / encryption strings, exactly as the global switch does today.
  AC.needsMlkem = function(state) {
    var s = state || AC.state;
    if (s.mlkem768) return true;
    return (s.selectedProtocols || []).some(function(id) {
      return AC.isXhttpVision(AC.getProto(id), (s.protoConfig || {})[id] || {});
    });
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
