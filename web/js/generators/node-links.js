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
        out.push({ id: id, name: p.name, icon: p.icon, core: p.core, link: p.buildLink(state.protoConfig[id] || {}, state) });
      });
      return out;
    }
  };
})(typeof window !== 'undefined' ? window : global);
