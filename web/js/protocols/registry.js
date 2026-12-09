/* ======================================================
   AetherCore — Protocol Registry & Shared Helpers
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.protocols = [];

  AC.registerProto = function(def) {
    AC.protocols.push(def);
  };

  AC.getProtosByCore = function(core) {
    return AC.protocols.filter(function(p) { return p.core === core; });
  };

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
      if (!p) return;
      s.protoConfig[id] = AC.ensureProtoDefaults(p, s.protoConfig[id] || {});
    });
  };

  AC.nodeLabel = function(state, suffix) {
    var prefix = (state && state.nodePrefix) || 'Aether';
    return prefix + '-' + suffix;
  };

  AC.clientHostFor = function(proto, cfg, state) {
    if (proto.supportsArgo && state.features.argo.enabled && Number(cfg.port || proto.defaultPort) === Number(state.features.argo.port)) {
      if (state.cdnIp) return state.cdnIp;
      if (state.features.argo.type === 'fixed' && state.features.argo.domain) return state.features.argo.domain;
      return '__ARGO_DOMAIN__';
    }
    if (proto.supportsCDN && state.cdnIp) return state.cdnIp;
    return AC.directHost(state);
  };

  AC.clientSniFor = function(proto, cfg, state) {
    if (proto.supportsArgo && state.features.argo.enabled && Number(cfg.port || proto.defaultPort) === Number(state.features.argo.port)) {
      if (state.features.argo.type === 'fixed' && state.features.argo.domain) return state.features.argo.domain;
      return '__ARGO_DOMAIN__';
    }
    return cfg.sni || state.domain || AC.directHost(state);
  };

  AC.clientPortFor = function(proto, cfg, state) {
    if (proto.supportsArgo && state.features.argo.enabled && Number(cfg.port || proto.defaultPort) === Number(state.features.argo.port)) {
      return 443;
    }
    if (proto.supportsCDN && state.cdnIp) return 443;
    return Number(cfg.port || proto.defaultPort);
  };
})(typeof window !== 'undefined' ? window : global);
