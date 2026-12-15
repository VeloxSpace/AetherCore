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
    syncWarpAppMatrix();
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
    setVal('f-argo-service-url', 'http://127.0.0.1:' + (s.features.argo.port || 8880));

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
      var presetActive = btn.dataset.preset === s.preset;
      btn.classList.toggle('active', presetActive);
      btn.setAttribute('aria-pressed', presetActive ? 'true' : 'false');
    });

    renderProtoGrids();
    renderArgoTargets();
    Rail.render();
  }

  function renderArgoTargets(opts) {
    var box = document.getElementById('argo-target-list');
    var hintEl = document.getElementById('argo-mode-hint');
    var portInp = document.getElementById('f-argo-port');
    if (!box) return;
    var s = AetherCore.state;
    var argoType = (document.querySelector('input[name="argo-type"]:checked') || {}).value || s.features.argo.type || 'temp';
    var candidates = (s.selectedProtocols || []).map(function(id) { return AetherCore.getProto(id); }).filter(function(p) { return p && p.supportsArgo; });

    if (candidates.length === 0) {
      s.features.argo.targetProto = '';
      box.innerHTML = '<div class="argo-empty-err">第 2 步尚未勾选任何支持 Argo 的协议（VMess+WS / VLESS+WS / XHTTP）。请返回第 2 步勾选，或关闭 Argo 隧道开关。</div>';
      if (hintEl) hintEl.textContent = '';
      if (portInp) portInp.readOnly = false;
      return;
    }

    var prevTargetId = s.features.argo.targetProto;
    var prevProto = prevTargetId && candidates.find(function(p) { return p.id === prevTargetId; });
    var eligible = candidates.filter(function(p) { return !(argoType === 'temp' && p.argoFixedOnly); });
    if (eligible.length === 0) {
      s.features.argo.targetProto = '';
      if (hintEl) hintEl.textContent = '说明：XHTTP 必须使用 Cloudflare Zero Trust 固定隧道；TryCloudflare 临时隧道只支持 WebSocket（VMess+WS / VLESS+WS）。';
    } else {
      var cur = candidates.find(function(p) { return p.id === s.features.argo.targetProto; });
      var switchedFromFixedOnly = false;
      if (!cur || (argoType === 'temp' && cur.argoFixedOnly)) {
        switchedFromFixedOnly = Boolean(argoType === 'temp' && prevProto && prevProto.argoFixedOnly);
        cur = eligible.find(function(p) {
          var port = Number((s.protoConfig[p.id] || {}).port || p.defaultPort);
          return port === Number(s.features.argo.port);
        }) || eligible[0];
        s.features.argo.targetProto = cur.id;
      }
      if (switchedFromFixedOnly && opts && opts.notifyOnSwitch && s.features.argo.enabled && prevProto) {
        AetherCore.toast('临时模式不支持 ' + prevProto.name + '，已自动把 Argo 目标换成 ' + cur.name);
      }
      var syncedPort = Number((s.protoConfig[cur.id] || {}).port || cur.defaultPort);
      s.features.argo.port = syncedPort;
      if (portInp) { portInp.value = syncedPort; portInp.readOnly = true; }
      var urlInp = document.getElementById('f-argo-service-url');
      if (urlInp) urlInp.value = 'http://127.0.0.1:' + syncedPort;
      if (hintEl) {
        hintEl.textContent = argoType === 'temp'
          ? '临时模式：XHTTP 已被禁止选作临时隧道；已指定「' + cur.name + ' (:' + syncedPort + ')」自动脱 TLS 走临时隧道，其余节点保留 TLS。'
          : '固定模式：已指定「' + cur.name + ' (:' + syncedPort + ')」自动脱 TLS 走固定隧道；其余勾选节点保留 TLS（可走数字域名 / CDN）。';
      }
    }

    box.innerHTML = candidates.map(function(p) {
      var locked = argoType === 'temp' && p.argoFixedOnly;
      var checked = !locked && s.features.argo.targetProto === p.id;
      var port = Number((s.protoConfig[p.id] || {}).port || p.defaultPort);
      var coreLabel = p.core === 'singbox' ? 'Sing-box' : 'Xray';
      var coreCls = p.core === 'singbox' ? 'core-singbox' : 'core-xray';
      var tagHtml = p.argoFixedOnly
        ? (locked ? '<span class="ptag ptag-locked">仅限固定 · 临时禁用</span>' : '<span class="ptag ptag-cdn">仅限固定隧道</span>')
        : '<span class="ptag ptag-rec">支持临时 / 固定</span>';
      return '<label class="radio-opt' + (locked ? ' disabled' : (checked ? ' selected-argo' : '')) + '">' +
        '<input type="radio" name="argo-target" value="' + p.id + '"' + (checked ? ' checked' : '') + (locked ? ' disabled' : '') + '>' +
        '<span><strong>' + p.name + '</strong> <code style="font-family:var(--font-mono);">:' + port + '</code> ' +
        '<span class="ptag ' + coreCls + '">' + coreLabel + '</span> ' + tagHtml + '</span>' +
      '</label>';
    }).join('');

    if (eligible.length === 0) {
      box.innerHTML += '<div class="argo-empty-err">当前仅勾选了 XHTTP（不支持临时隧道），请把上方模式切换为「固定隧道」，或回第 2 步加选 VMess+WS / VLESS+WS！</div>';
      if (portInp) portInp.readOnly = false;
    }

    box.querySelectorAll('input[name="argo-target"]').forEach(function(r) {
      r.addEventListener('change', function() {
        AetherCore.readState();
        renderArgoTargets();
        Rail.render();
      });
    });
  }

  function renderProtoGrids() {
    var nx = renderGrid('xray', 'proto-grid-xray');
    var ns = renderGrid('singbox', 'proto-grid-singbox');
    // A search that matches nothing in either grid shows the empty
    // state. It lives in its own element outside the grids
    // (#proto-empty-state), so no grid re-render can wipe it and it
    // never depends on which grid exists.
    var filterEl = document.getElementById('proto-search');
    var query = filterEl ? filterEl.value.trim().toLowerCase() : '';
    var emptyEl = document.getElementById('proto-empty-state');
    if (emptyEl) emptyEl.classList.toggle('hidden', !(query && nx + ns === 0));
  }

  function renderGrid(core, containerId) {
    var el = document.getElementById(containerId);
    if (!el) return 0;
    el.innerHTML = '';
    var filterEl = document.getElementById('proto-search');
    var query = filterEl ? filterEl.value.trim().toLowerCase() : '';
    var shown = 0;
    AetherCore.getProtosByCore(core).forEach(function(p) {
      var haystack = [p.id, p.name, p.description, (p.tags || []).map(function(t) { return t[1]; }).join(' ')].join(' ').toLowerCase();
      if (query && haystack.indexOf(query) < 0) return;
      shown++;
      var selected = AetherCore.state.selectedProtocols.indexOf(p.id) >= 0;
      // Naive cannot run under self-signed (no CA-trusted cert): lock
      // the card so it cannot be picked; a locked card that is already
      // selected can still be clicked to remove it.
      var naiveLocked = p.id === 'sb-naive' && !AetherCore.hasRealCert(AetherCore.state);
      var card = document.createElement('div');
      card.className = 'proto-card' + (selected ? ' selected' : '') + (naiveLocked ? ' locked' : '');
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-pressed', selected ? 'true' : 'false');
      card.setAttribute('aria-disabled', naiveLocked && !selected ? 'true' : 'false');
      card.setAttribute('aria-label', p.name + (selected ? '，已选择' : '，未选择') + (naiveLocked && !selected ? '，需要可信 TLS 证书' : ''));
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
      function toggleCard() {
        var idx = AetherCore.state.selectedProtocols.indexOf(p.id);
        if (naiveLocked && idx < 0) {
          AetherCore.toast('搭载此协议先到第一页绑定域名', true);
          return;
        }
        if (idx >= 0) AetherCore.state.selectedProtocols.splice(idx, 1);
        else AetherCore.state.selectedProtocols.push(p.id);
        card.classList.toggle('selected', idx < 0);
        card.setAttribute('aria-pressed', idx < 0 ? 'true' : 'false');
        card.setAttribute('aria-label', p.name + (idx < 0 ? '，已选择' : '，未选择'));
        card.setAttribute('aria-disabled', naiveLocked && idx >= 0 ? 'true' : 'false');
        renderArgoTargets();
        Rail.render();
      }
      card.addEventListener('click', toggleCard);
      card.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleCard(); }
      });
      el.appendChild(card);
    });
    return shown;
  }

  // The card bottom summary used to be built once at render time, so
  // editing the port left a stale listen-port line until the step was
  // re-entered. It is now a pure function of proto + config + state,
  // so the input/change handler can refresh one card's summary in
  // place without re-rendering the card (which would drop input
  // focus). The SNI shown is the effective client SNI from
  // clientSniFor — the Argo domain for a carrier, the card value
  // otherwise — never the literal __ARGO_DOMAIN__ placeholder.
  function connLineFor(p, cfg, st) {
    var connHost = AetherCore.clientHostFor(p, cfg, st);
    var connPort = AetherCore.clientPortFor(p, cfg, st);
    var line = '连接地址：' + (connHost.indexOf('__') === 0 ? '—' : connHost + ':' + connPort);
    if (connHost.indexOf('__') !== 0 && st.cdnIp && connHost === st.cdnIp) {
      line += (/^[\d.]+$/.test(connHost) || connHost.indexOf(':') >= 0) ? '（优选 IP）' : '（优选域名）';
    }
    // v20.11: an XHTTP node with TLS mode 'none' has no TLS, so it
    // has no SNI either — its link carries &security=none and no sni
    // parameter. 'auto' and 'tls' keep showing the SNI.
    if ((p.fields || []).some(function(f) { return f.id === 'sni'; }) && !(cfg && cfg.security === 'none')) {
      var sniVal = AetherCore.clientSniFor(p, cfg, st);
      if (sniVal === '__ARGO_DOMAIN__') {
        sniVal = st.features.argo.type === 'fixed' ? 'Argo 固定隧道域名（未填写）' : 'Argo 隧道域名（部署后分配）';
      }
      line += ' · SNI：' + sniVal;
    }
    if (st.serverIp) line += ' · VPS IP：' + st.serverIp;
    var listenPort = Number((cfg && cfg.port) || (p && p.defaultPort) || 0);
    if (listenPort) line += ' · 监听端口：' + listenPort;
    return line;
  }

  // Refresh one card's bottom summary in place. The summary carries
  // a stable id (cfg-note-<proto>), so the update never depends on
  // the card's note order or on closest() finding the card; the old
  // closest/last-note lookup stays as a fallback if the id is ever
  // missing, and a connLineFor failure is contained and logged instead
  // of silently dropping the update.
  function refreshCardSummary(pid, cardEl) {
    var proto = AetherCore.getProto(pid);
    if (!proto) return;
    var line;
    try {
      line = connLineFor(proto, AetherCore.state.protoConfig[pid] || {}, AetherCore.state);
    } catch (e) {
      if (typeof console !== 'undefined') console.error('[AetherCore] summary refresh failed for ' + pid + ':', e);
      return;
    }
    var note = document.getElementById('cfg-note-' + pid);
    if (note) { note.textContent = line; return; }
    var card = cardEl || null;
    if (card) {
      var notes = card.querySelectorAll('.cfg-note');
      if (notes.length > 0) notes[notes.length - 1].textContent = line;
    }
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
          ctrl = '<div class="inline-group"><input type="number" id="' + elemId + '" class="input" value="' + AetherCore.escapeHtml(val) + '">' +
            '<button type="button" class="btn btn-sm" data-rand-port="' + id + '">随机</button></div>';
        } else if (f.gen) {
          ctrl = '<div class="inline-group"><input type="text" id="' + elemId + '" class="input" value="' + AetherCore.escapeHtml(val) + '">' +
            '<button type="button" class="btn btn-sm" data-regen="' + id + '" data-field="' + f.id + '" data-gen="' + f.gen + '">换一个</button></div>';
        } else {
          // A carrier's client SNI is the Argo domain (clientSniFor):
          // the card value is ignored, so disable the field instead
          // of letting the user fill a value that never takes effect.
          var sniDisabled = (f.id === 'sni' && AetherCore.isArgoProto(p, cfg, AetherCore.state)) ? ' disabled' : '';
          ctrl = '<input type="' + (f.type || 'text') + '" id="' + elemId + '" class="input" value="' + AetherCore.escapeHtml(val) + '"' + sniDisabled + '>';
        }
        var cls = f.id === 'uuid' ? 'field field-wide' : 'field';
        return '<div class="' + cls + '"><label for="' + elemId + '">' + f.label + '</label>' + ctrl + '</div>';
      }).join('');

      var extraNotes = [];
      if (p.cipher) extraNotes.push('加密方式：' + p.cipher);
      if (id === 'xr-socks5') extraNotes.push('注意：Socks5 为纯明文协议（账号密码也明文传输），严禁从国内直连过墙；仅限中转落地、本地转发与链式代理。监听地址选 127.0.0.1 可只对本机开放。');
      if (AetherCore.isArgoProto(p, cfg, AetherCore.state)) {
        extraNotes.push('当前已绑定至 Argo 隧道承载节点（服务端已自动脱去 TLS，本地监听端口同步给 cloudflared）');
        if ((p.fields || []).some(function(f) { return f.id === 'sni'; })) {
          extraNotes.push('SNI 使用 Argo 隧道域名');
        }
      }
      if (p.supportsPortHop) {
        var hopOn = AetherCore.state.features.portHop.enabled;
        var hopRange = AetherCore.features.portHop.rangeFor(AetherCore.state, id) || '20000-21000';
        extraNotes.push(id === 'sb-hysteria2'
          ? (hopOn ? '已联动 UDP 端口跳跃 ' + hopRange + '（服务端 DNAT + 客户端 mport 原生支持）' : '提示：可在第 3 步开启 UDP 端口跳跃（随机或自定义范围，Hysteria2 全客户端支持）')
          : (hopOn ? '已联动服务端 DNAT 跳跃 ' + hopRange + '（提示：客户端链接仅连主端口，部分客户端可能不支持）' : '提示：第 3 步支持为该 UDP 协议开启服务端 DNAT 跳跃（注意：部分客户端可能不支持）'));
      }
      var hopHtml = extraNotes.length > 0 ? '<div class="cfg-note">' + AetherCore.escapeHtml(extraNotes.join('\n')).replace(/\n/g, '<br>') + '</div>' : '';

      var connLine = connLineFor(p, cfg, AetherCore.state);

      card.innerHTML =
        '<div class="cfg-hd"><div class="cfg-hd-left">' + AetherCore.icon(p.icon || 'layers') + '<span>' + p.name + '</span></div>' +
        '<div class="cfg-hd-right"><span class="core-badge core-' + p.core + '">' + p.core + '</span>' +
        '<button type="button" class="cfg-remove-btn" data-req-remove="' + id + '" title="关闭并移除此节点" aria-label="关闭此节点">&times;</button></div></div>' +
        '<div class="cfg-confirm-bar hidden" id="cfg-confirm-' + id + '">' +
        '<span>是否关闭部署节点 <strong>' + p.name + '</strong>？</span>' +
        '<div class="inline-group"><button type="button" class="btn btn-sm btn-danger" data-confirm-remove="' + id + '">确认关闭</button>' +
        '<button type="button" class="btn btn-sm" data-cancel-remove="' + id + '">取消</button></div></div>' +
        '<div class="cfg-grid">' + fieldsHtml + '</div>' + hopHtml +
        '<div class="cfg-note" id="cfg-note-' + id + '">' + AetherCore.escapeHtml(connLine) + '</div>';
      container.appendChild(card);
    });

    container.querySelectorAll('[data-req-remove]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var bar = document.getElementById('cfg-confirm-' + btn.getAttribute('data-req-remove'));
        if (bar) bar.classList.remove('hidden');
      });
    });

    container.querySelectorAll('[data-cancel-remove]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var bar = document.getElementById('cfg-confirm-' + btn.getAttribute('data-cancel-remove'));
        if (bar) bar.classList.add('hidden');
      });
    });

    container.querySelectorAll('[data-confirm-remove]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var pid = btn.getAttribute('data-confirm-remove');
        var p = AetherCore.getProto(pid);
        AetherCore.state.selectedProtocols = AetherCore.state.selectedProtocols.filter(function(x) { return x !== pid; });
        renderProtoGrids();
        renderConfigPanels();
        renderArgoTargets();
        Rail.render();
        AetherCore.toast('已关闭节点: ' + (p ? p.name : pid));
      });
    });

    container.querySelectorAll('[data-rand-port]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var pid = btn.getAttribute('data-rand-port');
        var used = AetherCore.state.selectedProtocols.map(function(x) { return Number((AetherCore.state.protoConfig[x] || {}).port || 0); });
        var np = AetherCore.randomPort(used);
        AetherCore.state.protoConfig[pid].port = np;
        var input = document.getElementById('pc-' + pid + '-port');
        if (input) input.value = np;
        renderArgoTargets();
        Rail.render();
        // Refresh this card's bottom summary in place, by its stable
        // id — the random port must show up without a full re-render
        // (which would drop focus).
        refreshCardSummary(pid, btn.closest ? btn.closest('.cfg-card') : null);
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
      var syncStep4 = function() {
        AetherCore.readState();
        renderArgoTargets();
        Rail.render();
        // Refresh this card's bottom summary in place: the port/SNI in
        // it must track the field just edited, without a full
        // re-render (which would drop the input focus).
        var protoId = el.id.slice(3, el.id.lastIndexOf('-'));
        refreshCardSummary(protoId, el.closest ? el.closest('.cfg-card') : null);
      };
      el.addEventListener('change', syncStep4);
      if (el.tagName === 'INPUT') el.addEventListener('input', syncStep4);
    });
  }

  function toggleSection(id, show) { var el = document.getElementById(id); if (el) el.classList.toggle('hidden', !show); }
  // The 11-app matrix only applies to per-app modes. Global /
  // dual-stack modes (all, ipv4_warp, ipv6_warp) route everything
  // through WARP, so the matrix collapses; selective and custom keep
  // it. The mode is read from the checked radio itself, so the
  // collapse never depends on readState having run first.
  function syncWarpAppMatrix() {
    var field = document.getElementById('warp-apps-field');
    if (!field) return;
    var checked = document.querySelector('input[name="warp-mode"]:checked');
    var mode = checked ? checked.value : AetherCore.state.features.warp.mode;
    field.classList.toggle('hidden', mode === 'all' || mode === 'ipv4_warp' || mode === 'ipv6_warp');
  }
  function switchCertType(val) { toggleSection('cert-acme-opts', val === 'acme'); toggleSection('cert-manual-opts', val === 'manual'); }
  function switchCertProvider(val) { toggleSection('cert-cf-opts', val === 'cf'); toggleSection('cert-ali-opts', val === 'ali'); }

  return {
    syncFormFromState: syncFormFromState,
    renderProtoGrids: renderProtoGrids,
    renderArgoTargets: renderArgoTargets,
    renderConfigPanels: renderConfigPanels,
    syncWarpAppMatrix: syncWarpAppMatrix,
    toggleSection: toggleSection,
    switchCertType: switchCertType,
    switchCertProvider: switchCertProvider
  };
})();
