/* ======================================================
   AetherCore — Aggregate Subscription Generator
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.generators = AC.generators || {};

  AC.generators.aggregate = {
    generate: function(state) {
      var links = AC.generators.nodeLinks.generate(state).map(function(x) { return x.link; });
      return AC.base64Encode(links.join('\n'));
    }
  };
})(typeof window !== 'undefined' ? window : global);
