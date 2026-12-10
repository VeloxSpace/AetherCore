// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Aggregate Subscription Generator
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.generators = AC.generators || {};

  AC.generators.aggregate = {
    // Same placeholder map the deploy-time PYSUB render uses, so the
    // panel aggregate and the dynamic subscription render identically.
    // A blank serverIp leaves the placeholder in place (preview only);
    // the deployed render fills it from the real VPS IP.
    substitute: function(link, state) {
      var repl = {
        '__VPS_IP__': state.serverIp || '__VPS_IP__',
        'VPS_IP': state.serverIp || 'VPS_IP',
        '__CERT_DOMAIN__': AC.certDomain(state) || 'www.cloudflare.com',
        // The panel cannot know the cert fingerprint yet (the cert is
        // created on the VPS at deploy time), so the preview keeps the
        // literal placeholder; the deploy-time render fills it in.
        '__CERT_SHA256__': '__CERT_SHA256__',
        '__ARGO_DOMAIN__': (state.features.argo && state.features.argo.domain) || state.serverIp || '__ARGO_DOMAIN__'
      };
      var out = link;
      if (out.indexOf('vmess://') === 0) {
        try {
          var raw = out.slice(8);
          var obj = JSON.parse(AC.base64Decode(raw));
          Object.keys(obj).forEach(function(k) {
            if (typeof obj[k] === 'string') {
              Object.keys(repl).forEach(function(pk) { obj[k] = obj[k].split(pk).join(repl[pk]); });
            }
          });
          out = 'vmess://' + AC.base64Encode(JSON.stringify(obj));
        } catch (e) { /* malformed link: fall through to plain replace */ }
      }
      Object.keys(repl).forEach(function(pk) { out = out.split(pk).join(repl[pk]); });
      return out;
    },
    generate: function(state) {
      var self = this;
      var links = AC.generators.nodeLinks.generate(state).map(function(x) { return self.substitute(x.link, state); });
      return AC.base64Encode(links.join('\n'));
    }
  };
})(typeof window !== 'undefined' ? window : global);
