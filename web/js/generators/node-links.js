// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Node Links Generator
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.generators = AC.generators || {};

  AC.generators.nodeLinks = {
    generate: function(state) {
      AC.ensureAllProtoDefaults(state);
      var out = [];
      state.selectedProtocols.forEach(function(id) {
        var p = AC.getProto(id);
        if (!p || typeof p.buildLink !== 'function') return;
        var link = p.buildLink(state.protoConfig[id] || {}, state);
        // A builder may return null when the protocol cannot run under
        // the current certificate (e.g. Naive under self-signed): the
        // node is skipped everywhere instead of shipping a dead link.
        if (!link) return;
        out.push({ id: id, name: p.name, icon: p.icon, core: p.core, link: link });
      });
      return out;
    }
  };
})(typeof window !== 'undefined' ? window : global);
