// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Global State & Smart Presets
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  AC.defaultState = function() {
    return {
      step: 1,
      preset: '',
      serverIp: '',
      domain: '',
      cdnIp: '',
      nodePrefix: 'Aether',
      xrayVersion: 'latest',
      singboxVersion: 'latest',
      ipMode: 'auto',
      repoSlug: 'VeloxSpace/AetherCore',
      bbr: true,
      firewall: true,
      swapGuard: true,
      mlkem768: false,
      dlTool: 'curl',
      shortcut: '',

      selectedProtocols: ['xr-vless-reality', 'sb-hysteria2'],
      protoConfig: {},

      features: {
        warp: {
          enabled: false,
          mode: 'selective',
          apps: ['openai', 'gemini', 'claude', 'netflix', 'disney', 'tiktok'],
          googleV6Resolve: true,
          watchdog: true,
          customDomains: '',
          endpoint: '162.159.195.1:2408'
        },
        argo: {
          enabled: false,
          type: 'temp',
          protocol: 'http2',
          targetProto: '',
          domain: '',
          token: '',
          port: 8880
        },
        portHop: {
          enabled: false,
          range: '20000-21000'
        },
        cert: {
          type: 'selfsign',
          email: '',
          provider: 'http',
          cfToken: '',
          aliKey: '',
          aliSecret: '',
          certPath: '',
          keyPath: ''
        },
        sub: {
          enabled: true,
          port: 25500,
          token: ''
        }
      }
    };
  };

  AC.state = AC.defaultState();

  AC.presets = {
    stealth: {
      name: '无域名 · 极简抗封锁',
      selectedProtocols: ['xr-vless-reality', 'sb-hysteria2'],
      protoConfig: { 'xr-vless-reality': { port: 443 }, 'sb-hysteria2': { port: 8443 } },
      warp: { enabled: false },
      argo: { enabled: false },
      portHop: { enabled: true, range: '20000-21000' },
      cert: { type: 'selfsign' }
    },
    ai_warp: {
      name: 'AI / 流媒体 · 原生 WARP 分流',
      selectedProtocols: ['xr-vless-reality', 'sb-hysteria2'],
      protoConfig: { 'xr-vless-reality': { port: 443 }, 'sb-hysteria2': { port: 8443 } },
      warp: { enabled: true, mode: 'selective', apps: ['openai', 'gemini', 'claude', 'netflix', 'disney', 'tiktok'], googleV6Resolve: true, watchdog: true },
      argo: { enabled: false },
      portHop: { enabled: true, range: '20000-21000' },
      cert: { type: 'selfsign' }
    },
    cdn: {
      name: '有域名 · Argo 优选 IP',
      selectedProtocols: ['xr-xhttp-tls', 'xr-vmess-ws'],
      protoConfig: { 'xr-xhttp-tls': { port: 443 }, 'xr-vmess-ws': { port: 2053 } },
      warp: { enabled: false },
      argo: { enabled: false },
      portHop: { enabled: false },
      cert: { type: 'acme', provider: 'cf' }
    },
    argo: {
      name: '免端口 · Argo 隧道救急',
      selectedProtocols: ['sb-vmess-ws'],
      protoConfig: { 'sb-vmess-ws': { port: 8880 } },
      warp: { enabled: false },
      argo: { enabled: true, type: 'temp', protocol: 'http2', targetProto: 'sb-vmess-ws', port: 8880 },
      portHop: { enabled: false },
      cert: { type: 'selfsign' }
    }
  };

  AC.applyPreset = function(key) {
    var p = AC.presets[key];
    if (!p) return false;
    var s = AC.state;
    var d = AC.defaultState().features;
    // A preset owns its feature sections outright: reset each one to
    // defaults first, then apply what the preset lists. Otherwise a
    // stale Argo domain/token or WARP custom rules survive a switch to
    // a preset that turns the feature off, and can be re-enabled later
    // by accident. Top-level fields (VPS IP, domain, ...) and sub are
    // not preset-owned and are left alone.
    s.preset = key;
    s.selectedProtocols = p.selectedProtocols.slice();
    s.protoConfig = Object.assign({}, s.protoConfig, JSON.parse(JSON.stringify(p.protoConfig || {})));
    s.features.warp = JSON.parse(JSON.stringify(d.warp));
    s.features.argo = JSON.parse(JSON.stringify(d.argo));
    s.features.portHop = JSON.parse(JSON.stringify(d.portHop));
    s.features.cert = JSON.parse(JSON.stringify(d.cert));
    if (p.warp) Object.assign(s.features.warp, JSON.parse(JSON.stringify(p.warp)));
    if (p.argo) Object.assign(s.features.argo, p.argo);
    if (p.portHop) Object.assign(s.features.portHop, p.portHop);
    if (p.cert) Object.assign(s.features.cert, p.cert);
    return true;
  };

  // Clicking the selected scenario again only clears the selection;
  // settings the preset applied (and any later edits) stay as they are.
  AC.togglePreset = function(key) {
    if (!AC.presets[key]) return false;
    if (AC.state.preset === key) {
      AC.state.preset = '';
      return 'deselected';
    }
    AC.applyPreset(key);
    return 'selected';
  };

  AC.getProto = function(id) { return (AC.protocols || []).find(function(p) { return p.id === id; }); };
  AC.directHost = function(state) { var s = state || AC.state; return s.serverIp || '__VPS_IP__'; };
  AC.certDomain = function(state) {
    var s = state || AC.state;
    // sslip.io issues for the dashed-IP hostname regardless of any
    // bound domain, so it wins: domain + sslip used to emit links
    // with the domain as SNI against a sslip.io certificate.
    if (s.features && s.features.cert && s.features.cert.type === 'sslip') {
      if (s.serverIp && /^\d+\.\d+\.\d+\.\d+$/.test(s.serverIp)) return s.serverIp.replace(/\./g, '-') + '.sslip.io';
      return '__CERT_DOMAIN__';
    }
    if (s.domain) return s.domain;
    return '';
  };

  // Clearing the bound domain while the cert still needs one (ACME /
  // manual, e.g. right after a reverse import) used to leave two red
  // errors with no pointer: the cert error and Naive's real-cert
  // error. Nothing is auto-selected; the page shows a persistent
  // notice under the domain field until the user picks a fallback
  // (sslip.io keeps a CA cert and Naive; self-sign drops Naive) or
  // fills the domain back in.
  AC.domainCertIssue = function(s) {
    if (!s || s.domain) return false;
    var c = s.features && s.features.cert;
    return !!c && (c.type === 'acme' || c.type === 'manual');
  };
  AC.applyDomainCertChoice = function(s, choice) {
    if (!s || (choice !== 'sslip' && choice !== 'selfsign')) return null;
    s.features.cert.type = choice;
    var naiveRemoved = false;
    if (choice === 'selfsign' && s.selectedProtocols.indexOf('sb-naive') >= 0) {
      s.selectedProtocols = s.selectedProtocols.filter(function(id) { return id !== 'sb-naive'; });
      naiveRemoved = true;
    }
    return { switched: choice, naiveRemoved: naiveRemoved };
  };

  // True only when deployment will write a CA-trusted cert_domain.
  // A manual certificate also needs both configured paths; ACME needs a domain.
  AC.hasRealCert = function(state) {
    var s = state || AC.state;
    var c = s.features && s.features.cert || {};
    return c.type === 'sslip' || (c.type === 'acme' && !!s.domain) ||
      (c.type === 'manual' && !!s.domain && !!c.certPath && !!c.keyPath);
  };

  // A temp tunnel has no fixed domain/token: a stale fixed pair must
  // never survive a mode switch into state.json (preset switching
  // already resets the whole argo section; a mode switch must too).
  // Kept as a named helper so the rule is unit-testable without a DOM.
  AC.clearArgoFixedIfTemp = function(s) {
    var a = s && s.features && s.features.argo;
    if (a && a.type !== 'fixed') { a.domain = ''; a.token = ''; }
    return s;
  };

  AC.readState = function() {
    if (typeof document === 'undefined') return AC.state;
    var s = AC.state;
    var val = function(id, def) { var el = document.getElementById(id); return el ? el.value.trim() : def; };
    var chk = function(id, def) { var el = document.getElementById(id); return el ? !!el.checked : def; };
    var rad = function(name, def) { var el = document.querySelector('input[name="' + name + '"]:checked'); return el ? el.value : def; };

    s.serverIp = val('f-server-ip', '');
    s.domain = val('f-domain', '');
    s.cdnIp = val('f-cdn-ip', '');
    s.nodePrefix = val('f-node-prefix', 'Aether') || 'Aether';
    s.xrayVersion = val('f-xray-ver', 'latest') || 'latest';
    s.singboxVersion = val('f-singbox-ver', 'latest') || 'latest';
    s.ipMode = val('f-ip-mode', 'auto') || 'auto';
    s.repoSlug = val('f-repo-slug', 'VeloxSpace/AetherCore') || 'VeloxSpace/AetherCore';
    s.bbr = chk('f-bbr', true);
    s.firewall = chk('f-firewall', true);
    s.swapGuard = chk('f-swap-guard', true);
    s.mlkem768 = chk('f-mlkem768', false);

    s.features.warp.enabled = chk('f-warp-en', false);
    s.features.warp.mode = rad('warp-mode', 'selective');
    s.features.warp.apps = Array.from(document.querySelectorAll('input[name="warp-app"]:checked')).map(function(c) { return c.value; });
    s.features.warp.googleV6Resolve = chk('f-warp-v6', true);
    s.features.warp.watchdog = chk('f-warp-watchdog', true);
    s.features.warp.customDomains = val('f-warp-custom', '');
    s.features.warp.endpoint = val('f-warp-endpoint', '162.159.195.1:2408') || '162.159.195.1:2408';

    s.features.argo.enabled = chk('f-argo-en', false);
    s.features.argo.type = rad('argo-type', 'temp');
    s.features.argo.protocol = rad('argo-proto', 'http2');
    var argoTargetEl = document.querySelector('input[name="argo-target"]:checked');
    if (argoTargetEl) {
      s.features.argo.targetProto = argoTargetEl.value;
    } else if (s.features.argo.targetProto && s.selectedProtocols.indexOf(s.features.argo.targetProto) < 0) {
      s.features.argo.targetProto = '';
    }
    s.features.argo.domain = val('f-argo-domain', '');
    var rawTok = val('f-argo-token', '');
    var tokM = /eyJ[A-Za-z0-9_-]{30,}/.exec(rawTok);
    s.features.argo.token = tokM ? tokM[0] : rawTok;
    AC.clearArgoFixedIfTemp(s);
    var tp = s.features.argo.targetProto && AC.getProto(s.features.argo.targetProto);
    if (tp && s.selectedProtocols.indexOf(tp.id) >= 0) {
      var tpPort = Number((s.protoConfig[tp.id] && s.protoConfig[tp.id].port) || tp.defaultPort);
      s.features.argo.port = tpPort;
      var portInput = document.getElementById('f-argo-port');
      if (portInput) portInput.value = tpPort;
    } else {
      s.features.argo.port = parseInt(val('f-argo-port', '8880'), 10) || 8880;
    }

    s.features.portHop.enabled = chk('f-porthop-en', false);
    s.features.portHop.range = val('f-porthop-range', '20000-21000') || '20000-21000';

    s.features.cert.type = rad('cert-type', 'selfsign');
    s.features.cert.email = val('f-cert-email', '');
    s.features.cert.provider = val('f-cert-provider', 'http');
    s.features.cert.cfToken = val('f-cf-token', '');
    s.features.cert.aliKey = val('f-ali-key', '');
    s.features.cert.aliSecret = val('f-ali-secret', '');
    s.features.cert.certPath = val('f-cert-path', '');
    s.features.cert.keyPath = val('f-key-path', '');

    s.features.sub.enabled = chk('f-sub-en', true);
    s.features.sub.port = parseInt(val('f-sub-port', '25500'), 10) || 25500;
    s.features.sub.token = val('f-sub-token', '');

    s.selectedProtocols.forEach(function(id) {
      var p = AC.getProto(id);
      if (!p) return;
      s.protoConfig[id] = s.protoConfig[id] || {};
      (p.fields || []).forEach(function(f) {
        var el = document.getElementById('pc-' + id + '-' + f.id);
        if (el) s.protoConfig[id][f.id] = f.type === 'number' ? (parseInt(el.value, 10) || f.default) : el.value.trim();
      });
    });

    return s;
  };
})(typeof window !== 'undefined' ? window : global);
