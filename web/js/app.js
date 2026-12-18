// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — App Entrypoint
   ====================================================== */
document.addEventListener('DOMContentLoaded', function() {
  // A render error during init must never kill navigation: if the form
  // sync throws, the buttons below still get their listeners, so the
  // wizard stays usable and the error surfaces in the console instead
  // of freezing the whole page on step 1 (v8's bare `AC` reference in
  // ui.js did exactly that — ReferenceError before any binding ran).
  try { Theme.init(); } catch (e) { if (typeof console !== 'undefined') console.error('[AetherCore] theme init failed:', e); }
  try { UI.syncFormFromState(); } catch (e) { if (typeof console !== 'undefined') console.error('[AetherCore] form sync failed:', e); }

  // v20.11: mark the Step-1 inputs whose values fail validation with
  // a red border + aria-invalid, and clear both as soon as the value
  // becomes valid. The field map comes from the validator
  // (step1FieldErrors), so the marking can never disagree with the
  // 1 -> 2 gate in Wizard.go.
  function markStep1Invalid() {
    var diag = AetherCore.validate(AetherCore.state);
    var fieldIds = { serverIp: 'f-server-ip', domain: 'f-domain', cdnIp: 'f-cdn-ip' };
    Object.keys(fieldIds).forEach(function(k) {
      var el = document.getElementById(fieldIds[k]);
      if (!el) return;
      if (diag.step1FieldErrors && diag.step1FieldErrors[k]) {
        el.classList.add('invalid');
        el.setAttribute('aria-invalid', 'true');
      } else {
        el.classList.remove('invalid');
        el.removeAttribute('aria-invalid');
      }
    });
  }

  document.getElementById('btn-theme-toggle').addEventListener('click', Theme.toggle);

  document.querySelectorAll('.preset-card').forEach(function(card) {
    card.addEventListener('click', function() {
      var presetResult = AetherCore.togglePreset(card.dataset.preset);
      UI.syncFormFromState();
      AetherCore.toast((presetResult === 'deselected' ? '已取消模板：' : '已应用模板：') + AetherCore.presets[card.dataset.preset].name);
    });
  });

  document.getElementById('btn-import-cmd').addEventListener('click', function() {
    var input = document.getElementById('f-import-cmd').value;
    var res = AetherCore.generators.cmdline.importCommand(input);
    if (res.ok) {
      UI.syncFormFromState();
      AetherCore.toast('已从 ' + res.source + ' 还原配置');
    } else {
      AetherCore.toast(res.error, true);
    }
  });

  document.getElementById('btn-reset-all').addEventListener('click', function() {
    AetherCore.state = AetherCore.defaultState();
    document.getElementById('f-import-cmd').value = '';
    UI.syncFormFromState();
    AetherCore.toast('已重置为默认配置');
  });

  document.querySelectorAll('.step-tab').forEach(function(el) {
    el.addEventListener('click', function() { Wizard.go(Number(el.dataset.step)); });
  });
  document.getElementById('btn-prev').addEventListener('click', Wizard.prev);
  document.getElementById('btn-next').addEventListener('click', Wizard.next);
  document.getElementById('btn-generate').addEventListener('click', Wizard.generate);
  document.getElementById('btn-rail-gen').addEventListener('click', function() { Wizard.go(5); });

  document.getElementById('f-warp-en').addEventListener('change', function(e) {
    UI.toggleSection('warp-opts', e.target.checked); AetherCore.readState(); Rail.render();
  });
  document.getElementById('f-argo-en').addEventListener('change', function(e) {
    UI.toggleSection('argo-opts', e.target.checked); UI.renderArgoTargets(); AetherCore.readState(); Rail.render();
  });
  document.querySelectorAll('input[name="argo-type"]').forEach(function(r) {
    r.addEventListener('change', function(e) {
      UI.toggleSection('argo-fixed-opts', e.target.value === 'fixed');
      AetherCore.state.features.argo.type = e.target.value;
      if (e.target.value !== 'fixed') {
        // Same as preset switching: a temp tunnel keeps no fixed
        // domain/token, so clear the fields outright instead of
        // leaving stale values that readState would pick back up.
        var dEl = document.getElementById('f-argo-domain');
        if (dEl) dEl.value = '';
        var tEl = document.getElementById('f-argo-token');
        if (tEl) tEl.value = '';
      }
      UI.renderArgoTargets({ notifyOnSwitch: true });
      AetherCore.readState();
      Rail.render();
    });
  });
  document.getElementById('f-porthop-en').addEventListener('change', function(e) {
    UI.toggleSection('porthop-opts', e.target.checked); AetherCore.readState(); Rail.render();
  });
  var randHopBtn = document.getElementById('btn-rand-porthop');
  if (randHopBtn) {
    randHopBtn.addEventListener('click', function() {
      var start = 15000 + Math.floor(Math.random() * 3000) * 10;
      var range = start + '-' + Math.min(start + 999, 60000);
      var inp = document.getElementById('f-porthop-range');
      if (inp) inp.value = range;
      AetherCore.readState();
      Rail.render();
      AetherCore.toast('已生成随机跳跃范围: ' + range);
    });
  }
  document.querySelectorAll('input[name="cert-type"]').forEach(function(r) {
    r.addEventListener('change', function(e) {
      // The Naive card locks/unlocks with the cert type, so the grids
      // must be re-rendered when it changes (same for the manual domain
      // field below, which also feeds hasRealCert).
      UI.switchCertType(e.target.value); AetherCore.readState(); UI.renderProtoGrids(); Rail.render();
      markStep1Invalid();
    });
  });
  document.getElementById('f-cert-provider').addEventListener('change', function(e) {
    UI.switchCertProvider(e.target.value); AetherCore.readState(); Rail.render();
  });
  document.getElementById('f-sub-en').addEventListener('change', function(e) {
    UI.toggleSection('sub-opts', e.target.checked); AetherCore.readState(); Rail.render();
  });
  // Deleting the bound domain (typical right after a reverse import)
  // must not strand an ACME/manual cert and Naive in red errors, and
  // a few-second toast is not enough for someone who does not know
  // where to click: show a persistent notice under the domain field
  // with the two fallback choices as buttons, until the user picks
  // one or fills the domain back in. Nothing is auto-selected.
  function refreshDomainCertNotice() {
    var box = document.getElementById('domain-cert-notice');
    if (!box) return;
    AetherCore.readState();
    var s = AetherCore.state;
    if (!AetherCore.domainCertIssue(s)) { box.classList.add('hidden'); return; }
    var isV6 = s.serverIp && s.serverIp.indexOf(':') >= 0;
    var hasNaive = s.selectedProtocols.indexOf('sb-naive') >= 0;
    document.getElementById('domain-cert-notice-text').textContent =
      '域名已取消，但当前证书需要域名。请选一个：' +
      (isV6 ? '当前是 IPv6，sslip.io 用不了，只能改用自签证书' : 'sslip.io 真证书不用域名' + (hasNaive ? '、Naive 保留' : '')) +
      '；自签证书' + (hasNaive ? '会取消 Naive（Naive 需真证书）' : '无需域名') +
      '。也可以把域名重新填回去。';
    document.getElementById('btn-domain-cert-sslip').classList.toggle('hidden', !!isV6);
    box.classList.remove('hidden');
  }
  [['btn-domain-cert-sslip', 'sslip'], ['btn-domain-cert-selfsign', 'selfsign']].forEach(function(pair) {
    var btn = document.getElementById(pair[0]);
    if (!btn) return;
    btn.addEventListener('click', function() {
      AetherCore.readState();
      var res = AetherCore.applyDomainCertChoice(AetherCore.state, pair[1]);
      if (!res) return;
      document.querySelectorAll('input[name="cert-type"]').forEach(function(r) { r.checked = r.value === res.switched; });
      UI.switchCertType(res.switched);
      UI.renderProtoGrids(); Rail.render(); markStep1Invalid(); refreshDomainCertNotice();
      AetherCore.toast(res.switched === 'sslip' ? '证书已改用 sslip.io 真证书' : '证书已改用自签' + (res.naiveRemoved ? '，Naive 已取消（需真证书）' : ''));
    });
  });

  document.querySelectorAll('#step-1 input, #step-1 select, #step-3 input, #step-3 select').forEach(function(el) {
    var syncDiag = function() { AetherCore.readState(); UI.renderProtoGrids(); UI.syncWarpAppMatrix(); Rail.render(); markStep1Invalid(); refreshDomainCertNotice(); };
    el.addEventListener('change', syncDiag);
    if (el.tagName === 'INPUT' && el.type !== 'checkbox' && el.type !== 'radio') {
      el.addEventListener('input', syncDiag);
    }
  });

  var protoSearch = document.getElementById('proto-search');
  if (protoSearch) protoSearch.addEventListener('input', UI.renderProtoGrids);

  document.querySelectorAll('.out-tab').forEach(function(tab) {
    tab.addEventListener('click', function() {
      document.querySelectorAll('.out-tab').forEach(function(t) { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
      document.querySelectorAll('.out-panel').forEach(function(p) { p.classList.remove('active'); });
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      var panel = document.getElementById('out-' + tab.dataset.tab);
      if (panel) panel.classList.add('active');
    });
  });

  document.getElementById('btn-toggle-dl').addEventListener('click', function() {
    AetherCore.state.dlTool = AetherCore.state.dlTool === 'curl' ? 'wget' : 'curl';
    Wizard.renderCmdline();
  });
  document.querySelectorAll('.sc-btn').forEach(function(chip) {
    chip.addEventListener('click', function() {
      document.querySelectorAll('.sc-btn').forEach(function(c) { c.classList.remove('active'); });
      chip.classList.add('active');
      AetherCore.state.shortcut = chip.dataset.sc;
      Wizard.renderCmdline();
    });
  });
  document.getElementById('btn-copy-cmdline').addEventListener('click', function() { AetherCore.copyText(document.getElementById('out-cmdline-box').textContent, '一行命令'); });
  document.getElementById('btn-copy-argo-url').addEventListener('click', function() { AetherCore.copyText(document.getElementById('f-argo-service-url').value, 'Service URL'); });
  document.getElementById('f-argo-port').addEventListener('input', function() { var u = document.getElementById('f-argo-service-url'); if (u) u.value = 'http://127.0.0.1:' + (this.value || ''); });
  document.getElementById('btn-copy-script').addEventListener('click', function() { AetherCore.copyText(document.getElementById('out-script-content').value, '安装脚本'); });
  document.getElementById('btn-dl-script').addEventListener('click', function() { AetherCore.downloadFile('aethercore-setup.sh', document.getElementById('out-script-content').value); });
  document.getElementById('btn-copy-all-nodes').addEventListener('click', function() { AetherCore.copyText(AetherCore.generators.nodeLinks.generate(AetherCore.state).map(function(x) { return x.link; }).join('\n'), '全部节点链接'); });
  document.getElementById('btn-copy-clash').addEventListener('click', function() { AetherCore.copyText(document.getElementById('out-clash-content').value, 'Clash 配置'); });
  document.getElementById('btn-dl-clash').addEventListener('click', function() { AetherCore.downloadFile('clash.yaml', document.getElementById('out-clash-content').value); });
  document.getElementById('btn-copy-sb').addEventListener('click', function() { AetherCore.copyText(document.getElementById('out-singbox-content').value, 'Sing-box 配置'); });
  document.getElementById('btn-dl-sb').addEventListener('click', function() { AetherCore.downloadFile('singbox-client.json', document.getElementById('out-singbox-content').value); });
  document.getElementById('btn-copy-agg').addEventListener('click', function() { AetherCore.copyText(document.getElementById('out-agg-content').value, 'Base64 订阅'); });
});
