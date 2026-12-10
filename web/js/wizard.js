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
    AetherCore.readState();
    if (step > 2 && AetherCore.state.selectedProtocols.length === 0) {
      AetherCore.toast('请至少选择一个协议', true);
      return;
    }
    if (step === 5 || (step === 4 && fromStep < 4)) {
      var diag = AetherCore.validate(AetherCore.state);
      if (diag.errors.length > 0) {
        Rail.render();
        AetherCore.toast('请先修正：' + diag.errors[0], true);
        return;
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
    });

    if (step === 4) UI.renderConfigPanels();
    if (step === 5) generateAllOutputs();
    Rail.render();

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
        div.innerHTML = '<div class="node-row-hd"><span>' + item.name + '</span><button type="button" class="btn btn-sm">复制链接</button></div><div class="node-uri"></div>';
        div.querySelector('.node-uri').textContent = item.link;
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
      // Same scheme/host the deployed sub server uses: HTTPS whenever a
      // certificate will exist (any cert type, including self-signed),
      // host is the cert domain when one exists, else the VPS IP. A
      // self-signed subscription still needs the client to allow an
      // insecure certificate when it fetches the URL.
      var needsCert = AetherCore.state.selectedProtocols.some(function(id) {
        var p = AetherCore.getProto(id);
        if (!p) return false;
        if (p.needsCert) return true;
        if (id === 'sb-vmess-ws') return !AetherCore.isArgoProto(p, (AetherCore.state.protoConfig && AetherCore.state.protoConfig[id]) || {}, AetherCore.state);
        return false;
      });
      var subScheme = needsCert ? 'https' : 'http';
      var subHost = AetherCore.certDomain(AetherCore.state) || ip;
      var items = [
        ['Base64 通用', subScheme + '://' + subHost + ':' + port + '/' + tok + '/base64'],
        ['Clash Meta', subScheme + '://' + subHost + ':' + port + '/' + tok + '/clash.yaml'],
        ['Sing-box', subScheme + '://' + subHost + ':' + port + '/' + tok + '/singbox.json']
      ];
      aggLinksBox.innerHTML = items.map(function(row) {
        return '<div class="agg-item"><span class="agg-k">' + row[0] + '</span><span class="agg-v">' + row[1] + '</span><button type="button" class="btn btn-sm" data-url="' + row[1] + '">复制</button></div>';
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
