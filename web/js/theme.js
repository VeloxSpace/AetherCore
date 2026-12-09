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
    if (lbl) lbl.textContent = theme === 'dark' ? '极简白' : '曜石黑';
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
    document.documentElement.setAttribute('data-theme', saved);
    syncButton();
    hydrateIcons();
  }

  return { init: init, toggle: toggle, hydrateIcons: hydrateIcons };
})();
