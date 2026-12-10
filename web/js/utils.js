// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Utilities
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  function getBytes(n) {
    var arr = new Uint8Array(n);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(arr);
    } else {
      for (var i = 0; i < n; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return arr;
  }

  AC.uuid = function() {
    var b = getBytes(16);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var hex = Array.from(b, function(x) { return x.toString(16).padStart(2, '0'); }).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
  };

  // POSIX-shell single-quote encoder. Never interpolate user input into
  // double-quoted shell fragments: $(), backticks and backslashes remain active there.
  AC.shellQuote = function(value) {
    return "'" + String(value == null ? '' : value).replace(/'/g, "'\"'\"'") + "'";
  };

  AC.escapeHtml = function(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function(ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  };

  AC.randomHex = function(len) {
    var b = getBytes(Math.ceil((len || 8) / 2));
    return Array.from(b, function(x) { return x.toString(16).padStart(2, '0'); }).join('').slice(0, len || 8);
  };

  AC.randomPassword = function(len) {
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    var b = getBytes(len || 16);
    var out = '';
    for (var i = 0; i < b.length; i++) out += chars[b[i] % chars.length];
    return out;
  };

  AC.base64Encode = function(str) {
    if (typeof Buffer !== 'undefined') return Buffer.from(str, 'utf8').toString('base64');
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  };

  AC.base64Decode = function(b64) {
    if (typeof Buffer !== 'undefined') return Buffer.from(b64, 'base64').toString('utf8');
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  };

  AC.ss2022Key = function(method) {
    var byteLen = (method && method.indexOf('128') >= 0) ? 16 : 32;
    var b = getBytes(byteLen);
    if (typeof Buffer !== 'undefined') return Buffer.from(b).toString('base64');
    var bin = '';
    for (var i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
    return btoa(bin);
  };

  AC.randomPort = function(excludeList) {
    var used = {};
    (excludeList || []).forEach(function(p) { used[Number(p)] = true; });
    for (var i = 0; i < 60; i++) {
      var p = 10000 + Math.floor(Math.random() * 50000);
      if (!used[p]) return p;
    }
    return 24433;
  };

  AC.formatHostPort = function(host, port) {
    var h = String(host || '__VPS_IP__').trim();
    if (h.indexOf(':') >= 0 && h.charAt(0) !== '[') h = '[' + h + ']';
    return h + ':' + port;
  };

  AC.toast = function(msg, isErr) {
    if (typeof document === 'undefined') return;
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast' + (isErr ? ' error' : '');
    clearTimeout(AC._toastTimer);
    AC._toastTimer = setTimeout(function() { el.classList.add('hidden'); }, 2400);
  };

  AC.copyText = function(text, label) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).then(function() {
        AC.toast('已复制 ' + (label || '内容'));
      }).catch(function() { AC.fallbackCopy(text, label); });
    } else {
      AC.fallbackCopy(text, label);
    }
  };

  AC.fallbackCopy = function(text, label) {
    if (typeof document === 'undefined') return;
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); AC.toast('已复制 ' + (label || '内容')); }
    catch (e) { AC.toast('复制失败，请手动复制', true); }
    document.body.removeChild(ta);
  };

  AC.downloadFile = function(filename, content) {
    if (typeof document === 'undefined') return;
    var blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };
})(typeof window !== 'undefined' ? window : global);
