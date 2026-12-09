/* ======================================================
   AetherCore — UI Controller (Dual-Theme + SVG Icons + Summary Rail)
   ====================================================== */
var UI = (function() {
  var WARP_LABELS = {
    ai_stream: '智能分流 (AI + 流媒体)',
    ai_only: '精准分流 (仅 AI)',
    ipv4_warp: 'IPv4 走 WARP',
    ipv6_warp: 'IPv6 走 WARP',
    all: '全局 WARP',
    custom: '自定义域名'
  };

  function hydrateIcons() {
    document.querySelectorAll('[data-icon]').forEach(function(el) {
      var name = el.getAttribute('data-icon');
      if (!el.querySelector('svg')) {
        el.insertAdjacentHTML('afterbegin', AetherCore.icon(name));
      }
    });
  }

  function syncThemeButton() {
    var theme = document.documentElement.getAttribute('data-theme') || 'light';
    var ico = document.getElementById('theme-icon');
    var lbl = document.getElementById('theme-label');
    if (ico) ico.innerHTML = AetherCore.icon(theme === 'dark' ? 'sun' : 'moon');
    if (lbl) lbl.textContent = theme === 'dark' ? '极简白' : '曜石黑';
  }

  function toggleTheme() {
    var cur = document.documentElement.getAttribute('data-theme') || 'light';
    var next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('ac-theme', next); } catch (e) {}
    syncThemeButton();
  }

  function initTheme() {
    var saved = 'light';
    try { saved = localStorage.getItem('ac-theme') || 'light'; } catch (e) {}
    document.documentElement.setAttribute('data-theme', saved);
    syncThemeButton();
  }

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

    setChk('f-warp-en', s.features.warp.enabled);
    toggleSection('warp-opts', s.features.warp.enabled);
    setRad('warp-mode', s.features.warp.mode);
    setChk('f-warp-google', s.features.warp.extraGoogle);
    setChk('f-warp-tiktok', s.features.warp.extraTiktok);
    setChk('f-warp-spotify', s.features.warp.extraSpotify);
    setVal('f-warp-custom', s.features.warp.customDomains);
    setVal('f-warp-endpoint', s.features.warp.endpoint);

    setChk('f-argo-en', s.features.argo.enabled);
    toggleSection('argo-opts', s.features.argo.enabled);
    setRad('argo-type', s.features.argo.type);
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
    renderRailAndDiagnostics();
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
        renderRailAndDiagnostics();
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
        '<div class="cfg-hd">' +
          '<div class="cfg-hd-left">' + AetherCore.icon(p.icon || 'layers') + '<span>' + p.name + '</span></div>' +
          '<span class="core-badge core-' + p.core + '">' + p.core + '</span>' +
        '</div>' +
        '<div class="cfg-grid">' + fieldsHtml + '</div>';
      container.appendChild(card);
    });

    container.querySelectorAll('[data-rand-port]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var pid = btn.getAttribute('data-rand-port');
        var used = AetherCore.state.selectedProtocols.map(function(x) {
          return Number((AetherCore.state.protoConfig[x] || {}).port || 0);
        });
        var np = AetherCore.randomPort(used);
        AetherCore.state.protoConfig[pid].port = np;
        var input = document.getElementById('pc-' + pid + '-port');
        if (input) input.value = np;
        renderRailAndDiagnostics();
      });
    });

    container.querySelectorAll('[data-regen]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var pid = btn.getAttribute('data-regen');
        var fid = btn.getAttribute('data-field');
        var gen = btn.getAttribute('data-gen');
        var cfg = AetherCore.state.protoConfig[pid];
        var v = gen === 'uuid' ? AetherCore.uuid() :
                gen === 'shortId' ? AetherCore.randomHex(8) :
                gen === 'ss2022' ? AetherCore.ss2022Key(cfg.method) :
                AetherCore.randomPassword(16);
        cfg[fid] = v;
        var input = document.getElementById('pc-' + pid + '-' + fid);
        if (input) input.value = v;
      });
    });

    container.querySelectorAll('input, select').forEach(function(el) {
      el.addEventListener('change', function() {
        AetherCore.readState();
        renderRailAndDiagnostics();
      });
    });
  }

  function renderRailAndDiagnostics() {
    var s = AetherCore.state;
    var res = AetherCore.validate(s);
    var box = document.getElementById('diag-container');
    if (box) {
      var html = '';
      if (res.errors.length > 0) {
        html += '<div class="diag-box error"><strong>配置冲突（需修正）</strong><ul>' +
          res.errors.map(function(e) { return '<li>' + e + '</li>'; }).join('') + '</ul></div>';
      } else if (res.warnings.length > 0) {
        html += '<div class="diag-box warn"><strong>智能优化建议</strong><ul>' +
          res.warnings.map(function(w) { return '<li>' + w + '</li>'; }).join('') + '</ul></div>';
      } else {
        html += '<div class="diag-box ok">配置检查通过，可直接生成部署命令</div>';
      }
      box.innerHTML = html;
    }

    var hasXr = s.selectedProtocols.some(function(id) { var p = AetherCore.getProto(id); return p && p.core === 'xray'; });
    var hasSb = s.selectedProtocols.some(function(id) { var p = AetherCore.getProto(id); return p && p.core === 'singbox'; });
    var cores = [];
    if (hasXr) cores.push('Xray');
    if (hasSb) cores.push('Sing-box');

    var setT = function(id, txt) { var el = document.getElementById(id); if (el) el.textContent = txt; };
    setT('rail-cores', cores.length ? cores.join(' + ') : '未选择');
    setT('rail-warp', s.features.warp.enabled ? (WARP_LABELS[s.features.warp.mode] || '已开启') : '未开启');
    setT('rail-argo', s.features.argo.enabled ? (s.features.argo.type === 'fixed' ? '固定隧道' : '临时隧道') : '未开启');
    setT('rail-cert', s.features.cert.type === 'acme' ? 'Let\'s Encrypt' : (s.features.cert.type === 'manual' ? '手动证书' : 'P-384 自签'));

    var list = document.getElementById('rail-protos');
    if (list) {
      list.innerHTML = s.selectedProtocols.map(function(id) {
        var p = AetherCore.getProto(id);
        if (!p) return '';
        var port = (s.protoConfig[id] && s.protoConfig[id].port) || p.defaultPort;
        return '<div class="rail-chip"><span>' + p.name + '</span><span>:' + port + '</span></div>';
      }).join('');
    }
  }

  function toggleSection(id, show) {
    var el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !show);
  }
  function switchCertType(val) {
    toggleSection('cert-acme-opts', val === 'acme');
    toggleSection('cert-manual-opts', val === 'manual');
  }
  function switchCertProvider(val) {
    toggleSection('cert-cf-opts', val === 'cf');
    toggleSection('cert-ali-opts', val === 'ali');
  }

  return {
    hydrateIcons: hydrateIcons,
    initTheme: initTheme,
    toggleTheme: toggleTheme,
    syncFormFromState: syncFormFromState,
    renderProtoGrids: renderProtoGrids,
    renderConfigPanels: renderConfigPanels,
    renderRailAndDiagnostics: renderRailAndDiagnostics,
    toggleSection: toggleSection,
    switchCertType: switchCertType,
    switchCertProvider: switchCertProvider
  };
})();
