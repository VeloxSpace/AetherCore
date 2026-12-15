// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Wizard & Output Renderer
   ====================================================== */
var Wizard = (function() {
  var totalSteps = 5;

  function go(step) {
    if (step < 1 || step > totalSteps) return;
    var fromStep = AetherCore.state.step;
    // Never let a state-read or rail-render error freeze navigation:
    // the step switch below must still happen.
    try { AetherCore.readState(); } catch (e) { if (typeof console !== 'undefined') console.error('[AetherCore] readState failed:', e); }
    if (step > 2 && AetherCore.state.selectedProtocols.length === 0) {
      AetherCore.toast('请至少选择一个协议', true);
      return;
    }
    // v14: leaving Step 1 for Step 2 hard-blocks on Step-1 field errors
    // only (invalid VPS IP / domain / CDN value / repo slug / kernel
    // version). Their fix lives on Step 1, so this gate cannot deadlock
    // the way the old Step-4 gate did. Every other error still only
    // blocks Step 5 / generation; entering Step 4 stays warning-only.
    if (fromStep === 1 && step === 2) {
      var diag1 = AetherCore.validate(AetherCore.state);
      if (diag1.step1Errors.length > 0) {
        AetherCore.toast('请先修正第 1 步：' + diag1.step1Errors[0] + (diag1.step1Errors.length > 1 ? '（共 ' + diag1.step1Errors.length + ' 项）' : ''), true);
        return;
      }
    }
    // v13: only entering Step 5 hard-blocks on validation. Entering
    // Step 4 never blocks any more — v12 only exempted protocol-port
    // conflicts, but every other error has the same deadlock shape: the
    // LE/ACME "fill in a domain" error can only be fixed in Step 1, the
    // Naive-under-self-signed error in Step 2, the Argo fixed-tunnel
    // error in Step 3, yet all of them used to block 3 -> 4. And v12
    // never reached users at all: web/index.html still referenced every
    // script as ?v=1.5.6, so browsers kept serving the cached pre-v12
    // wizard.js — v13 bumps the cache-buster to ?v=1.5.7 so the new
    // script is actually fetched. Step 4 only warns (first error + count)
    // and lets the user in to fix things; Step 5 / generation still
    // hard-blocks on the full error list.
    if (step === 5) {
      var diag = AetherCore.validate(AetherCore.state);
      if (diag.errors.length > 0) {
        try { Rail.render(); } catch (e) { if (typeof console !== 'undefined') console.error('[AetherCore] rail render failed:', e); }
        AetherCore.toast('请先修正：' + diag.errors[0] + (diag.errors.length > 1 ? '（共 ' + diag.errors.length + ' 项）' : ''), true);
        return;
      }
    }
    if (step === 4) {
      var diag4 = AetherCore.validate(AetherCore.state);
      if (diag4.errors.length > 0) {
        AetherCore.toast('先到第 4 步改，第 5 步生成前须修好：' + diag4.errors[0] + (diag4.errors.length > 1 ? '（共 ' + diag4.errors.length + ' 项）' : ''));
      }
    }

    AetherCore.state.step = step;
    document.querySelectorAll('.step-panel').forEach(function(p) { p.classList.remove('active'); });
    var panel = document.getElementById('step-' + step);
    if (panel) panel.classList.add('active');

    document.querySelectorAll('.step-tab').forEach(function(el) {
      var n = Number(el.dataset.step);
      el.classList.toggle('active', n === step);
      el.classList.toggle('done', n < step);
      if (n === step) el.setAttribute('aria-current', 'step'); else el.removeAttribute('aria-current');
    });

    if (step === 4) UI.renderConfigPanels();
    if (step === 5) { generateAllOutputs(); AetherCore.toast(fromStep === 5 ? '部署配置已重新生成' : '部署配置已生成'); }
    try { Rail.render(); } catch (e) { if (typeof console !== 'undefined') console.error('[AetherCore] rail render failed:', e); }

    document.getElementById('nav-step-info').textContent = '步骤 ' + step + ' / ' + totalSteps;
    document.getElementById('btn-prev').classList.toggle('hidden', step === 1);
    document.getElementById('btn-next').classList.toggle('hidden', step === totalSteps);
    document.getElementById('btn-generate').classList.toggle('hidden', step !== 4);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderCmdline() {
    var box = document.getElementById('out-cmdline-box');
    if (box) box.textContent = AetherCore.generators.cmdline.generate(AetherCore.state);
  }

  // Step-5 node links are long URLs: CSS alone (overflow-wrap:
  // anywhere) still breaks a long unbroken string wherever the line
  // ends, so insert <wbr> after each /, &, ? and = — the browser
  // then breaks at those points and never splits a short token
  // mid-word. <wbr> carries no characters, and the copy button takes
  // item.link (not the displayed text), so the copied link stays
  // byte-identical.
  function breakableUri(link) {
    return String(link).split(/([/&?=])/).map(function(part) {
      if (/^[/&?=]$/.test(part)) return AetherCore.escapeHtml(part) + '<wbr>';
      // A segment longer than 16 chars is split into 16-char chunks
      // with <wbr> between them, so no unbroken run can overflow a
      // narrow container and force a mid-token break. Chunk the raw
      // text first, then escape each chunk, so no HTML entity is
      // ever split across a chunk boundary.
      var chunks = [];
      for (var i = 0; i < part.length; i += 16) chunks.push(part.slice(i, i + 16));
      return chunks.map(function(c) { return AetherCore.escapeHtml(c); }).join('<wbr>');
    }).join('');
  }

  function generateAllOutputs() {
    AetherCore.readState();
    var diag = AetherCore.validate(AetherCore.state);
    if (diag.errors.length > 0) {
      AetherCore.toast('请先修正配置错误：' + diag.errors[0], true);
      var errText = '# 请先修正以下配置错误后重试：\n' + diag.errors.map(function(e) { return '# - ' + e; }).join('\n');
      var cmdEl = document.getElementById('out-cmdline-box'); if (cmdEl) cmdEl.textContent = errText;
      ['out-script-content', 'out-clash-content', 'out-singbox-content', 'out-agg-content'].forEach(function(id) {
        var el = document.getElementById(id); if (el) el.value = errText;
      });
      var nl = document.getElementById('out-nodes-list'); if (nl) nl.innerHTML = '';
      var ah = document.getElementById('agg-http-links'); if (ah) ah.innerHTML = '';
      return;
    }

    renderCmdline();

    var script = AetherCore.generators.bash.generate(AetherCore.state);
    var scriptEl = document.getElementById('out-script-content');
    if (scriptEl) scriptEl.value = script;
    var charsEl = document.getElementById('script-chars');
    if (charsEl) charsEl.textContent = script.length + ' 字符';

    var links = AetherCore.generators.nodeLinks.generate(AetherCore.state);
    var nodesList = document.getElementById('out-nodes-list');
    if (nodesList) {
      nodesList.innerHTML = '';
      links.forEach(function(item) {
        var div = document.createElement('div');
        div.className = 'node-row';
        div.innerHTML = '<div class="node-row-hd"><span>' + AetherCore.escapeHtml(item.name) + '</span><button type="button" class="btn btn-sm">复制链接</button></div><div class="node-uri"></div>'; 
        div.querySelector('.node-uri').innerHTML = breakableUri(item.link);
        div.querySelector('button').addEventListener('click', function() { AetherCore.copyText(item.link, item.name); });
        nodesList.appendChild(div);
      });
    }

    var clashEl = document.getElementById('out-clash-content');
    if (clashEl) clashEl.value = AetherCore.generators.clash.generate(AetherCore.state);

    var sbEl = document.getElementById('out-singbox-content');
    if (sbEl) sbEl.value = AetherCore.generators.singboxSub.generate(AetherCore.state);

    var aggEl = document.getElementById('out-agg-content');
    if (aggEl) aggEl.value = AetherCore.generators.aggregate.generate(AetherCore.state);

    var aggLinksBox = document.getElementById('agg-http-links');
    if (aggLinksBox) {
      var ip = AetherCore.state.serverIp || 'VPS_IP';
      var port = AetherCore.state.features.sub.port || 25500;
      var tok = AetherCore.state.features.sub.token || 'TOKEN';
      // Same scheme/host the deployed sub server uses: HTTPS only when
      // a CA-issued certificate will exist (sslip / own-domain ACME /
      // manual with a domain, i.e. a cert_domain file will be written).
      // Self-signed serves the subscription over plain HTTP: the cert
      // is untrusted and the URL is fetched by IP, so HTTPS fails the
      // hostname check in Throne / SFW / Clash, which have no "allow
      // insecure certificate" switch for subscription fetching.
      var certType = AetherCore.state.features.cert.type;
      var hasCaCert = (certType === 'sslip' || certType === 'acme' || (certType === 'manual' && AetherCore.state.domain));
      var subScheme = hasCaCert ? 'https' : 'http';
      var subHost = hasCaCert ? (AetherCore.certDomain(AetherCore.state) || ip) : ip;
      if (subHost.indexOf(':') >= 0 && subHost.charAt(0) !== '[') subHost = '[' + subHost + ']';
      tok = encodeURIComponent(tok);
      var items = [
        ['Base64 通用', subScheme + '://' + subHost + ':' + port + '/' + tok + '/base64'],
        ['Clash Meta / Mihomo', subScheme + '://' + subHost + ':' + port + '/' + tok + '/clash.yaml'],
        ['Sing-box', subScheme + '://' + subHost + ':' + port + '/' + tok + '/singbox.json']
      ];
      aggLinksBox.innerHTML = items.map(function(row) {
        return '<div class="agg-item"><span class="agg-k">' + AetherCore.escapeHtml(row[0]) + '</span><span class="agg-v">' + AetherCore.escapeHtml(row[1]) + '</span><button type="button" class="btn btn-sm" data-url="' + AetherCore.escapeHtml(row[1]) + '">复制</button></div>';
      }).join('');
      aggLinksBox.querySelectorAll('button').forEach(function(b) {
        b.addEventListener('click', function() { AetherCore.copyText(b.dataset.url, '订阅链接'); });
      });
    }
  }

  return {
    go: go,
    next: function() { go(AetherCore.state.step + 1); },
    prev: function() { go(AetherCore.state.step - 1); },
    generate: function() { go(5); },
    renderCmdline: renderCmdline
  };
})();
