// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Theme & SVG Icon Hydration
   ====================================================== */
var Theme = (function() {
  function hydrateIcons() {
    document.querySelectorAll('[data-icon]').forEach(function(el) {
      var name = el.getAttribute('data-icon');
      if (!el.querySelector('svg')) el.insertAdjacentHTML('afterbegin', AetherCore.icon(name));
    });
  }

  function syncButton() {
    var theme = document.documentElement.getAttribute('data-theme') || 'light';
    var ico = document.getElementById('theme-icon');
    var lbl = document.getElementById('theme-label');
    if (ico) ico.innerHTML = AetherCore.icon(theme === 'dark' ? 'sun' : 'moon');
    // v14: the label names the CURRENT theme, not the target — the old
    // target label read as the current one, so a light page showed
    // "曜石黑" and looked out of sync on load. The icon still shows the
    // switch target (moon = go dark, sun = go light).
    if (lbl) lbl.textContent = theme === 'dark' ? '曜石黑' : '极简白';
  }

  function toggle() {
    var cur = document.documentElement.getAttribute('data-theme') || 'light';
    var next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('ac-theme', next); } catch (e) {}
    syncButton();
  }

  function init() {
    var saved = 'light';
    try { saved = localStorage.getItem('ac-theme') || 'light'; } catch (e) {}
    // Only an exact 'dark' counts; any other stored value falls back
    // to light, so a stale or hand-edited value cannot leave the
    // attribute, the label and the skin disagreeing.
    if (saved !== 'dark') saved = 'light';
    document.documentElement.setAttribute('data-theme', saved);
    syncButton();
    hydrateIcons();
  }

  return { init: init, toggle: toggle, hydrateIcons: hydrateIcons };
})();
