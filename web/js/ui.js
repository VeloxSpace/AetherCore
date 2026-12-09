// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — UI Form Sync & Protocol Panel Renderer
   ====================================================== */
var UI = (function() {
  function syncFormFromState() {
    var s = AetherCore.state;
    var setVal = function(id, v) { var el = document.getElementById(id); if (el) el.value = v || ''; };
    var setChk = function(id, v) { var el = document.getElementById(id); if (el) el.checked = !!v; };
    var setRad = function(name, v) {
      var el = document.querySelector('input[name="' + name + '"][value="' + v + '"]');
      if (el) el.checked = true;
    };

    setVal('f-server-ip', s.serverIp);
    setVal('f-domain', s.domain);
    setVal('f-cdn-ip', s.cdnIp);
    setVal('f-node-prefix', s.nodePrefix);
    setVal('f-xray-ver', s.xrayVersion);
    setVal('f-singbox-ver', s.singboxVersion);
    setVal('f-ip-mode', s.ipMode);
    setVal('f-repo-slug', s.repoSlug);
    setChk('f-bbr', s.bbr);
    setChk('f-firewall', s.firewall);
    setChk('f-swap-guard', s.swapGuard);
    setChk('f-mlkem768', s.mlkem768);

    setChk('f-warp-en', s.features.warp.enabled);
    toggleSection('warp-opts', s.features.warp.enabled);
    setRad('warp-mode', s.features.warp.mode);
    document.querySelectorAll('input[name="warp-app"]').forEach(function(cb) {
      cb.checked = (s.features.warp.apps || []).indexOf(cb.value) >= 0;
    });
    setChk('f-warp-v6', s.features.warp.googleV6Resolve);
    setChk('f-warp-watchdog', s.features.warp.watchdog);
    setVal('f-warp-custom', s.features.warp.customDomains);
    setVal('f-warp-endpoint', s.features.warp.endpoint);

    setChk('f-argo-en', s.features.argo.enabled);
    toggleSection('argo-opts', s.features.argo.enabled);
    setRad('argo-type', s.features.argo.type);
    setRad('argo-proto', s.features.argo.protocol || 'http2');
    toggleSection('argo-fixed-opts', s.features.argo.type === 'fixed');
    setVal('f-argo-domain', s.features.argo.domain);
    setVal('f-argo-token', s.features.argo.token);
    setVal('f-argo-port', s.features.argo.port);

    setChk('f-porthop-en', s.features.portHop.enabled);
    toggleSection('porthop-opts', s.features.portHop.enabled);
    setVal('f-porthop-range', s.features.portHop.range);

    setRad('cert-type', s.features.cert.type);
    switchCertType(s.features.cert.type);
    setVal('f-cert-email', s.features.cert.email);
    setVal('f-cert-provider', s.features.cert.provider);
    switchCertProvider(s.features.cert.provider);
    setVal('f-cf-token', s.features.cert.cfToken);
    setVal('f-ali-key', s.features.cert.aliKey);
    setVal('f-ali-secret', s.features.cert.aliSecret);
    setVal('f-cert-path', s.features.cert.certPath);
    setVal('f-key-path', s.features.cert.keyPath);

    setChk('f-sub-en', s.features.sub.enabled);
    toggleSection('sub-opts', s.features.sub.enabled);
    setVal('f-sub-port', s.features.sub.port);
    setVal('f-sub-token', s.features.sub.token);

    document.querySelectorAll('.preset-card').forEach(function(btn) {
      btn.classList.toggle('active', btn.dataset.preset === s.preset);
    });

    renderProtoGrids();
    Rail.render();
  }

  function renderProtoGrids() {
    renderGrid('xray', 'proto-grid-xray');
    renderGrid('singbox', 'proto-grid-singbox');
  }

  function renderGrid(core, containerId) {
    var el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = '';
    AetherCore.getProtosByCore(core).forEach(function(p) {
      var selected = AetherCore.state.selectedProtocols.indexOf(p.id) >= 0;
      var card = document.createElement('div');
      card.className = 'proto-card' + (selected ? ' selected' : '');
      var tagsHtml = (p.tags || []).map(function(t) {
        return '<span class="ptag ptag-' + t[0] + '">' + t[1] + '</span>';
      }).join('');
      card.innerHTML =
        '<div class="proto-top">' +
          '<div class="proto-name-wrap">' + AetherCore.icon(p.icon || 'layers') + '<span>' + p.name + '</span></div>' +
          '<span class="proto-check">&#10003;</span>' +
        '</div>' +
        '<div class="proto-tags">' + tagsHtml + '</div>' +
        '<div class="proto-desc">' + p.description + '</div>';
      card.addEventListener('click', function() {
        var idx = AetherCore.state.selectedProtocols.indexOf(p.id);
        if (idx >= 0) AetherCore.state.selectedProtocols.splice(idx, 1);
        else AetherCore.state.selectedProtocols.push(p.id);
        card.classList.toggle('selected', idx < 0);
        Rail.render();
      });
      el.appendChild(card);
    });
  }

  function renderConfigPanels() {
    var container = document.getElementById('proto-config-list');
    if (!container) return;
    container.innerHTML = '';
    AetherCore.ensureAllProtoDefaults(AetherCore.state);

    if (AetherCore.state.selectedProtocols.length === 0) {
      container.innerHTML = '<div class="card">请先返回第 2 步选择至少一个代理协议</div>';
      return;
    }

    AetherCore.state.selectedProtocols.forEach(function(id) {
      var p = AetherCore.getProto(id);
      if (!p) return;
      var cfg = AetherCore.state.protoConfig[id] || {};
      var card = document.createElement('div');
      card.className = 'cfg-card';

      var fieldsHtml = (p.fields || []).map(function(f) {
        var val = cfg[f.id] !== undefined ? cfg[f.id] : (f.default || '');
        var elemId = 'pc-' + id + '-' + f.id;
        var ctrl = '';
        if (f.type === 'select') {
          ctrl = '<select id="' + elemId + '" class="select">' +
            f.options.map(function(o) {
              return '<option value="' + o + '"' + (String(val) === String(o) ? ' selected' : '') + '>' + (o || '无') + '</option>';
            }).join('') + '</select>';
        } else if (f.id === 'port') {
          ctrl = '<div class="inline-group"><input type="number" id="' + elemId + '" class="input" value="' + val + '">' +
            '<button type="button" class="btn btn-sm" data-rand-port="' + id + '">随机</button></div>';
        } else if (f.gen) {
          ctrl = '<div class="inline-group"><input type="text" id="' + elemId + '" class="input" value="' + String(val).replace(/"/g, '&quot;') + '">' +
            '<button type="button" class="btn btn-sm" data-regen="' + id + '" data-field="' + f.id + '" data-gen="' + f.gen + '">换一个</button></div>';
        } else {
          ctrl = '<input type="' + (f.type || 'text') + '" id="' + elemId + '" class="input" value="' + String(val).replace(/"/g, '&quot;') + '">';
        }
        return '<div class="field"><label for="' + elemId + '">' + f.label + '</label>' + ctrl + '</div>';
      }).join('');

      card.innerHTML =
        '<div class="cfg-hd"><div class="cfg-hd-left">' + AetherCore.icon(p.icon || 'layers') + '<span>' + p.name + '</span></div>' +
        '<span class="core-badge core-' + p.core + '">' + p.core + '</span></div><div class="cfg-grid">' + fieldsHtml + '</div>';
      container.appendChild(card);
    });

    container.querySelectorAll('[data-rand-port]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var pid = btn.getAttribute('data-rand-port');
        var used = AetherCore.state.selectedProtocols.map(function(x) { return Number((AetherCore.state.protoConfig[x] || {}).port || 0); });
        var np = AetherCore.randomPort(used);
        AetherCore.state.protoConfig[pid].port = np;
        var input = document.getElementById('pc-' + pid + '-port');
        if (input) input.value = np;
        Rail.render();
      });
    });

    container.querySelectorAll('[data-regen]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var pid = btn.getAttribute('data-regen'), fid = btn.getAttribute('data-field'), gen = btn.getAttribute('data-gen');
        var cfg = AetherCore.state.protoConfig[pid];
        var v = gen === 'uuid' ? AetherCore.uuid() : gen === 'shortId' ? AetherCore.randomHex(8) : gen === 'ss2022' ? AetherCore.ss2022Key(cfg.method) : AetherCore.randomPassword(16);
        cfg[fid] = v;
        var input = document.getElementById('pc-' + pid + '-' + fid);
        if (input) input.value = v;
      });
    });

    container.querySelectorAll('input, select').forEach(function(el) {
      el.addEventListener('change', function() { AetherCore.readState(); Rail.render(); });
    });
  }

  function toggleSection(id, show) { var el = document.getElementById(id); if (el) el.classList.toggle('hidden', !show); }
  function switchCertType(val) { toggleSection('cert-acme-opts', val === 'acme'); toggleSection('cert-manual-opts', val === 'manual'); }
  function switchCertProvider(val) { toggleSection('cert-cf-opts', val === 'cf'); toggleSection('cert-ali-opts', val === 'ali'); }

  return {
    syncFormFromState: syncFormFromState,
    renderProtoGrids: renderProtoGrids,
    renderConfigPanels: renderConfigPanels,
    toggleSection: toggleSection,
    switchCertType: switchCertType,
    switchCertProvider: switchCertProvider
  };
})();
