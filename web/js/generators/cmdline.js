// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — 1-Line Command Codec & Importer
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.generators = AC.generators || {};

  // Step-1 values written by the last full AC_CFG import, so a second
  // import can tell an imported value (replace it) from a hand-typed
  // one (keep it). Import bookkeeping only: it lives outside AC.state
  // and is never encoded into AC_CFG.
  var lastImport = null;

  // Replace an object's contents in place (same identity, stale keys
  // dropped) instead of merging, so a new package leaves no leftovers.
  function replaceObj(dst, src) {
    Object.keys(dst).forEach(function(k) { if (!(k in src)) delete dst[k]; });
    Object.assign(dst, src);
  }

  function encodePayload(state) {
    var compact = {
      ip: state.serverIp || '', dom: state.domain || '', cdn: state.cdnIp || '',
      pfx: state.nodePrefix || 'Aether', xv: state.xrayVersion || 'latest', sv: state.singboxVersion || 'latest',
      im: state.ipMode || 'auto', bbr: state.bbr ? 1 : 0, fw: state.firewall ? 1 : 0,
      sw: state.swapGuard ? 1 : 0, pq: state.mlkem768 ? 1 : 0,
      ps: state.selectedProtocols || [], pc: state.protoConfig || {}, f: state.features
    };
    return AC.base64Encode(JSON.stringify(compact)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodePayload(b64url) {
    var b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    return JSON.parse(AC.base64Decode(b64));
  }

  // v20.13: import gates. Other people's commands must not import
  // successfully here: a source gate (install URL / AC_REPO must be
  // VeloxSpace/AetherCore or the configured repoSlug), an AC_CFG
  // schema mirror of the server's validate_compact_cfg, and strong
  // enums on the readable env vars. Rejection never writes state.
  var PROTO_IDS = ['xr-xhttp-tls', 'xr-xhttp-udp', 'xr-vless-ws', 'xr-vless-grpc', 'xr-vmess-ws',
    'xr-vless-reality', 'xr-xhttp-reality', 'xr-trojan', 'xr-socks5', 'xr-ss2022',
    'sb-hysteria2', 'sb-tuic', 'sb-vless-reality', 'sb-vmess-ws', 'sb-anytls',
    'sb-any-reality', 'sb-naive', 'sb-ss2022'];
  var HOST_RE = /^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?))*$/;

  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function isPort(v) { return Number.isInteger(v) && v >= 1 && v <= 65535; }
  function cleanText(v, max) { return typeof v === 'string' && v.length <= max && !/[\x00-\x1f\x7f]/.test(v); }
  function hasBadKey(v, depth) {
    if (!v || typeof v !== 'object' || depth > 8) return false;
    return Object.keys(v).some(function(k) {
      return k === '__proto__' || k === 'constructor' || k === 'prototype' || hasBadKey(v[k], depth + 1);
    });
  }
  function isIpText(v) {
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
    if (m) return m.slice(1).every(function(n) { return Number(n) <= 255; });
    return v.indexOf(':') >= 0 && /^[0-9a-fA-F:]+$/.test(v);
  }

  function validateCfg(data) {
    if (!isObj(data)) return 'AC_CFG 必须是 JSON 对象';
    if (hasBadKey(data, 0)) return 'AC_CFG 包含非法键名';
    var allowed = { ip: 1, dom: 1, cdn: 1, pfx: 1, xv: 1, sv: 1, im: 1, bbr: 1, fw: 1, sw: 1, pq: 1, ps: 1, pc: 1, f: 1 };
    var k, i, sec, obj, v;
    for (k in data) if (!allowed[k]) return 'AC_CFG 包含未知顶层字段：' + k;
    var textKeys = ['ip', 'dom', 'cdn', 'pfx', 'xv', 'sv', 'im'];
    for (i = 0; i < textKeys.length; i++) {
      if (data[textKeys[i]] !== undefined && !cleanText(data[textKeys[i]], 255)) return 'AC_CFG 字段无效：' + textKeys[i];
    }
    if (data.dom && !HOST_RE.test(data.dom)) return 'AC_CFG 域名格式无效';
    if (['auto', 'v4', 'v6'].indexOf(data.im || 'auto') < 0) return 'AC_CFG IP 导出模式无效';
    if (!/^(?:latest|v?[0-9]+\.[0-9]+\.[0-9]+(?:[.-][A-Za-z0-9.-]+)?)$/.test(data.xv || 'latest')) return 'AC_CFG Xray 版本格式无效';
    if (!/^(?:latest|v?[0-9]+\.[0-9]+\.[0-9]+(?:[.-][A-Za-z0-9.-]+)?)$/.test(data.sv || 'latest')) return 'AC_CFG Sing-box 版本格式无效';
    if (data.ip && !isIpText(data.ip)) return 'AC_CFG ip 必须是纯 IPv4/IPv6 地址';
    if (data.cdn && !isIpText(data.cdn) && !/^(?=.{1,253}$)[A-Za-z0-9.-]+$/.test(data.cdn)) return 'AC_CFG cdn 必须是合法 IP 或主机名';
    var ps = data.ps;
    if (!Array.isArray(ps) || ps.length === 0 || ps.length > 18) return 'AC_CFG 协议选择列表无效';
    var seen = {};
    for (i = 0; i < ps.length; i++) {
      if (PROTO_IDS.indexOf(ps[i]) < 0) return 'AC_CFG 包含未知协议：' + ps[i];
      if (seen[ps[i]]) return 'AC_CFG 协议选择列表有重复：' + ps[i];
      seen[ps[i]] = 1;
    }
    var pc = data.pc === undefined ? {} : data.pc;
    if (!isObj(pc)) return 'AC_CFG 协议配置无效';
    for (var pid in pc) {
      if (PROTO_IDS.indexOf(pid) < 0) return 'AC_CFG 包含未知协议配置：' + pid;
      var cfg = pc[pid];
      if (!isObj(cfg) || Object.keys(cfg).length > 40) return 'AC_CFG 协议配置无效：' + pid;
      for (var field in cfg) {
        v = cfg[field];
        if (typeof v === 'string') { if (!cleanText(v, 4096)) return 'AC_CFG 协议字段无效：' + pid + '.' + field; }
        else if (typeof v !== 'number') return 'AC_CFG 协议字段类型无效：' + pid + '.' + field;
      }
      if (cfg.port !== undefined && !isPort(cfg.port)) return 'AC_CFG 协议端口无效：' + pid;
    }
    var f = data.f === undefined ? {} : data.f;
    if (!isObj(f)) return 'AC_CFG features 配置无效';
    var sections = {
      warp: ['enabled', 'mode', 'apps', 'googleV6Resolve', 'watchdog', 'customDomains', 'endpoint'],
      argo: ['enabled', 'type', 'protocol', 'targetProto', 'domain', 'token', 'port'],
      portHop: ['enabled', 'range'],
      cert: ['type', 'email', 'provider', 'cfToken', 'aliKey', 'aliSecret', 'certPath', 'keyPath'],
      sub: ['enabled', 'port', 'token']
    };
    for (sec in f) if (!sections[sec]) return 'AC_CFG features 包含未知段：' + sec;
    for (sec in sections) {
      obj = f[sec] === undefined ? {} : f[sec];
      if (!isObj(obj)) return 'AC_CFG ' + sec + ' 配置无效';
      for (k in obj) {
        if (sections[sec].indexOf(k) < 0) return 'AC_CFG ' + sec + ' 包含未知字段：' + k;
        v = obj[k];
        if (typeof v === 'string') { if (!cleanText(v, 8192)) return 'AC_CFG ' + sec + '.' + k + ' 无效'; }
        else if (Array.isArray(v)) {
          if (v.length > 32 || v.some(function(x) { return typeof x !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(x); })) return 'AC_CFG ' + sec + '.' + k + ' 列表无效';
        } else if (typeof v !== 'boolean' && typeof v !== 'number') return 'AC_CFG ' + sec + '.' + k + ' 类型无效';
      }
    }
    var boolKeys = { warp: ['enabled', 'googleV6Resolve', 'watchdog'], argo: ['enabled'], portHop: ['enabled'], sub: ['enabled'] };
    for (sec in boolKeys) {
      obj = f[sec] || {};
      for (i = 0; i < boolKeys[sec].length; i++) {
        k = boolKeys[sec][i];
        if (obj[k] !== undefined && typeof obj[k] !== 'boolean') return 'AC_CFG ' + sec + '.' + k + ' 必须是布尔值';
      }
    }
    var warp = f.warp || {};
    if (['selective', 'ipv4_warp', 'ipv6_warp', 'all', 'custom'].indexOf(warp.mode || 'selective') < 0) return 'AC_CFG WARP 模式无效';
    var allowedApps = ['openai', 'gemini', 'claude', 'netflix', 'disney', 'tiktok', 'youtube', 'meta', 'xreddit', 'prime', 'google'];
    if (warp.apps !== undefined && (!Array.isArray(warp.apps) || warp.apps.some(function(a) { return allowedApps.indexOf(a) < 0; }))) return 'AC_CFG WARP 应用规则无效';
    if (warp.endpoint) {
      var em = /^(?:\[[0-9A-Fa-f:]+\]|[A-Za-z0-9.-]+):([0-9]{1,5})$/.exec(warp.endpoint);
      if (!em || !isPort(Number(em[1]))) return 'AC_CFG WARP Endpoint 格式无效';
    }
    if (warp.customDomains) {
      var domains = warp.customDomains.trim().split(/[\s,]+/);
      for (i = 0; i < domains.length; i++) {
        if (domains[i] && !/^[A-Za-z0-9.-]{1,253}$/.test(domains[i].replace(/^\./, ''))) return 'AC_CFG WARP 自定义域名格式无效';
      }
    }
    var argo = f.argo || {};
    if (['temp', 'fixed'].indexOf(argo.type || 'temp') < 0 || ['http2', 'quic'].indexOf(argo.protocol || 'http2') < 0) return 'AC_CFG Argo 模式无效';
    if (argo.port !== undefined && !isPort(argo.port)) return 'AC_CFG Argo 端口无效';
    if (argo.domain && !HOST_RE.test(argo.domain)) return 'AC_CFG Argo 域名格式无效';
    var cert = f.cert || {};
    if (['selfsign', 'sslip', 'acme', 'manual'].indexOf(cert.type || 'selfsign') < 0 ||
        ['http', 'cf', 'ali'].indexOf(cert.provider || 'http') < 0) return 'AC_CFG TLS 配置无效';
    if (cert.type === 'acme' && !data.dom) return 'AC_CFG ACME 证书需要填写域名';
    if (cert.type === 'manual' && (!cert.certPath || !cert.keyPath)) return 'AC_CFG 手动证书必须同时提供证书与私钥路径';
    if (cert.type === 'sslip' && (data.ip || '').indexOf(':') >= 0) return 'AC_CFG sslip.io 证书仅支持 IPv4 VPS 地址';
    var hop = f.portHop || {};
    if (hop.enabled) {
      var hm = /^([0-9]{1,5})-([0-9]{1,5})$/.exec(hop.range || '');
      if (!hm || !(Number(hm[1]) >= 1 && Number(hm[1]) < Number(hm[2]) && Number(hm[2]) <= 65535)) return 'AC_CFG UDP 端口跳跃范围无效';
    }
    var sub = f.sub || {};
    if (sub.port !== undefined && !isPort(sub.port)) return 'AC_CFG 订阅端口无效';
    if (sub.token && !/^[A-Za-z0-9._~-]{16,128}$/.test(sub.token)) return 'AC_CFG 订阅 Token 格式无效';
    return '';
  }

  // Source gate: an install URL or AC_REPO in the paste must belong
  // to VeloxSpace/AetherCore or the configured repoSlug (a fork
  // user's own command still imports). Bare env vars / AC_CFG with
  // no URL or repo stay allowed (partial import path).
  function sourceError(raw) {
    var configured = ((AC.state && AC.state.repoSlug) || 'VeloxSpace/AetherCore').trim().toLowerCase();
    var allowed = { 'veloxspace/aethercore': 1 };
    if (/^[a-z0-9_.-]{1,100}\/[a-z0-9_.-]{1,100}$/.test(configured)) allowed[configured] = 1;
    var repoM = /\bAC_REPO=("[^"]*"|'[^']*'|\S+)/.exec(raw);
    if (repoM) {
      var repo = repoM[1].replace(/^['"]|['"]$/g, '').toLowerCase();
      if (!allowed[repo]) return '导入被拒绝：AC_REPO 指向第三方仓库（' + repo + '），别人的指令不能导入。';
    }
    var urls = raw.match(/https?:\/\/[^\s'"<>]+/g) || [];
    var hasAllowedUrl = false;
    for (var i = 0; i < urls.length; i++) {
      var url = urls[i].replace(/[)\]},;]+$/, '');
      var um = /^https:\/\/(?:raw\.githubusercontent\.com|github\.com)\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)(?:\/|$)/.exec(url) ||
        /^https:\/\/([a-z0-9-]+)\.github\.io\/([A-Za-z0-9_.-]+)(?:\/|$)/.exec(url);
      var slug = um ? (um[2] ? um[1] + '/' + um[2] : um[1]).toLowerCase() : '';
      if (!um || !allowed[slug]) return '导入被拒绝：命令来源不是 AetherCore（' + url.slice(0, 80) + '），别人的指令不能导入。';
      hasAllowedUrl = true;
    }
    if (!hasAllowedUrl && (/\b(curl|wget)\b/.test(raw) || /\|\s*(sudo\s+)?(bash|sh)\b/.test(raw) || /\b(bash|sh)\s+<\(/.test(raw))) {
      return '导入被拒绝：命令包含外部脚本下载/执行且来源不是 AetherCore，别人的指令不能导入。';
    }
    return '';
  }

  AC.generators.cmdline = {
    generate: function(state) {
      AC.ensureAllProtoDefaults(state);
      var payload = encodePayload(state);
      var repo = (state.repoSlug || 'VeloxSpace/AetherCore').trim();
      if (!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(repo)) throw new Error('GitHub 仓库格式无效');
      var url = 'https://raw.githubusercontent.com/' + repo + '/main/install.sh';
      var fetchCmd = (state.dlTool === 'wget') ? 'bash <(wget -qO- ' + url + ')' : 'bash <(curl -Ls ' + url + ')';
      var allowedShortcuts = ['', 'status', 'nodes', 'warp selective', 'upgrade', 'update', 'sub-reset', 'restart', 'del'];
      var sc = allowedShortcuts.indexOf(state.shortcut || '') >= 0 && state.shortcut ? (' ' + state.shortcut) : '';
      var repoEnv = repo !== 'VeloxSpace/AetherCore' ? ('AC_REPO=' + AC.shellQuote(repo) + ' ') : '';
      return repoEnv + "AC_CFG='" + payload + "' " + fetchCmd + sc;
    },

    importCommand: function(cmdStr) {
      if (!cmdStr || !cmdStr.trim()) return { ok: false, error: '请输入要导入的命令' };
      var raw = cmdStr.trim();
      // v18: an import must never rebuild the whole state from
      // defaults — the page fields already filled in are the truth
      // until the pasted text says otherwise. Sync them into
      // AC.state first (no-op under node: readState returns the
      // state when there is no document), then merge into it.
      if (AC.readState) AC.readState();

      var srcErr = sourceError(raw);
      if (srcErr) return { ok: false, error: srcErr };

      // v20.4: history output pastes several AC_CFG lines, oldest first.
      // Take the LAST one (the newest deployment), not the first.
      var re = /AC_CFG=['"]?([A-Za-z0-9\-_]+=*)['"]?/g;
      var m = null, last = null;
      while ((m = re.exec(raw)) !== null) last = m;
      m = last;
      if (m) {
        try {
          if (m[1].length > 1500000) return { ok: false, error: '无效或非 AetherCore 格式的 AC_CFG：编码过大' };
          var data = decodePayload(m[1]);
          var cfgErr = validateCfg(data);
          if (cfgErr) return { ok: false, error: '无效或非 AetherCore 格式的 AC_CFG：' + cfgErr };
          // v18: merge into the live state, not a fresh default.
          // The Step-1 fields already filled on the page win: a
          // payload value is applied only when the page field is
          // still empty / at its default, so an AC_CFG pasted after
          // filling the form keeps the VPS IP, domain, CDN value,
          // prefix, kernel versions and IP mode, and only fills
          // the ones left blank. Everything the payload carries
          // beyond those fields (protocol list, per-protocol
          // config, feature switches) is restored as before.
          var s = AC.state;
          // v20.7: a second full AC_CFG import (another server) must win
          // over the first one. Step-1 fields keep the v18 rule (a value
          // already typed on the page wins) unless the current value is
          // exactly what the previous import wrote — then it came from
          // that import, not from the user, so the new package replaces
          // it. protoConfig and feature sections are replaced in place,
          // so no leftover from the old server survives.
          var fromPrev = function(cur, prev) { return !!lastImport && cur === prev; };
          if (data.ip && (!s.serverIp || fromPrev(s.serverIp, lastImport.ip))) s.serverIp = data.ip;
          if (data.dom && (!s.domain || fromPrev(s.domain, lastImport.dom))) s.domain = data.dom;
          if (data.cdn && (!s.cdnIp || fromPrev(s.cdnIp, lastImport.cdn))) s.cdnIp = data.cdn;
          if (data.pfx && (s.nodePrefix === 'Aether' || fromPrev(s.nodePrefix, lastImport.pfx))) s.nodePrefix = data.pfx;
          if (data.xv && (s.xrayVersion === 'latest' || fromPrev(s.xrayVersion, lastImport.xv))) s.xrayVersion = data.xv;
          if (data.sv && (s.singboxVersion === 'latest' || fromPrev(s.singboxVersion, lastImport.sv))) s.singboxVersion = data.sv;
          if (data.im && (s.ipMode === 'auto' || fromPrev(s.ipMode, lastImport.im))) s.ipMode = data.im;
          if (data.bbr !== undefined) s.bbr = data.bbr !== 0;
          if (data.fw !== undefined) s.firewall = data.fw !== 0;
          if (data.sw !== undefined) s.swapGuard = data.sw !== 0;
          if (data.pq !== undefined) s.mlkem768 = !!data.pq;
          if (Array.isArray(data.ps)) s.selectedProtocols = data.ps.slice();
          if (data.pc) {
            Object.keys(s.protoConfig).forEach(function(id) { if (!data.pc[id]) delete s.protoConfig[id]; });
            Object.keys(data.pc).forEach(function(id) {
              var dst = s.protoConfig[id] || (s.protoConfig[id] = {});
              replaceObj(dst, data.pc[id]);
            });
          }
          if (data.f) {
            ['warp', 'argo', 'portHop', 'cert', 'sub'].forEach(function(k) {
              if (data.f[k]) replaceObj(s.features[k], data.f[k]);
            });
          }
          lastImport = { ip: data.ip || '', dom: data.dom || '', cdn: data.cdn || '', pfx: data.pfx || '', xv: data.xv || '', sv: data.sv || '', im: data.im || '' };
          if (s.features.argo.enabled && !s.features.argo.targetProto) {
            var acCands = (s.selectedProtocols || []).map(function(id) { return AC.getProto(id); }).filter(function(p) {
              return p && p.supportsArgo && !(s.features.argo.type === 'temp' && p.argoFixedOnly);
            });
            var acPick = acCands.find(function(p) {
              return Number((s.protoConfig[p.id] && s.protoConfig[p.id].port) || p.defaultPort) === Number(s.features.argo.port);
            }) || acCands[0];
            if (acPick) {
              s.features.argo.targetProto = acPick.id;
              s.features.argo.port = Number((s.protoConfig[acPick.id] && s.protoConfig[acPick.id].port) || acPick.defaultPort);
            }
          }
          return { ok: true, source: 'AetherCore AC_CFG' };
        } catch (e) {
          return { ok: false, error: 'AC_CFG 解析失败：' + e.message };
        }
      }

      // Parse AetherCore readable env vars: AC_PROTOS="xr-vless-reality:443,sb-hysteria2:8443" AC_WARP="selective" ...
      var kv = {};
      var re = /\b(AC_[A-Z0-9_]+)=("([^"]*)"|'([^']*)'|(\S+))/g;
      var match;
      while ((match = re.exec(raw)) !== null) {
        kv[match[1]] = match[3] !== undefined ? match[3] : (match[4] !== undefined ? match[4] : match[5]);
      }

      // v14: intuitive protocol names resolve to internal ids where the
      // mapping is unambiguous (hy2, tuic, naive, trojan, anytls,
      // vless-ws, vless-grpc, xhttp-tls/udp/reality). Names shared by
      // two cores (vless-reality, vmess-ws, ss2022, bare xhttp) stay
      // unmapped — guessing the core would silently pick the wrong one.
      // Those are rejected with a copyable example instead.
      var PROTO_ALIASES = {
        hy2: 'sb-hysteria2', hysteria2: 'sb-hysteria2',
        tuic: 'sb-tuic', tuicv5: 'sb-tuic',
        naive: 'sb-naive', naiveproxy: 'sb-naive',
        trojan: 'xr-trojan',
        anytls: 'sb-anytls',
        anyreality: 'sb-any-reality',
        socks: 'xr-socks5', socks5: 'xr-socks5',
        vlessws: 'xr-vless-ws', vlesswstls: 'xr-vless-ws',
        vlessgrpc: 'xr-vless-grpc', grpc: 'xr-vless-grpc',
        xhttptls: 'xr-xhttp-tls', vlessxhttptls: 'xr-xhttp-tls',
        xhttpudp: 'xr-xhttp-udp', vlessxhttpudp: 'xr-xhttp-udp',
        xhttpreality: 'xr-xhttp-reality', vlessxhttpreality: 'xr-xhttp-reality'
      };
      var resolveProtoId = function(token) {
        if (AC.getProto(token)) return token;
        var norm = String(token || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        return PROTO_ALIASES[norm] || '';
      };

      var foundProtos = [], pCfg = {};
      var unknownProtos = [], envErr = '';
      if (kv.AC_PROTOS) {
        kv.AC_PROTOS.split(',').forEach(function(item) {
          var parts = item.trim().split(':');
          var pid = resolveProtoId(parts[0]);
          if (pid) {
            if (foundProtos.indexOf(pid) < 0) foundProtos.push(pid);
            pCfg[pid] = pCfg[pid] || {};
            if (parts[1]) {
              if (!/^\d+$/.test(parts[1]) || !isPort(Number(parts[1]))) envErr = envErr || 'AC_PROTOS 端口无效：' + item.trim() + '（需在 1–65535 之间）';
              else pCfg[pid].port = Number(parts[1]);
            }
          } else if (parts[0]) {
            unknownProtos.push(parts[0]);
          }
        });
      }
      // v20.13: strong enums, checked before anything is written —
      // a rejected paste must leave the state exactly as it was.
      if (!envErr && kv.AC_WARP && ['selective', 'ipv4_warp', 'ipv6_warp', 'all', 'custom', 'off'].indexOf(kv.AC_WARP) < 0) {
        envErr = 'AC_WARP 模式无效：' + kv.AC_WARP + '（可选 selective / ipv4_warp / ipv6_warp / all / custom / off）';
      }
      if (!envErr && kv.AC_ARGO && ['off', 'fixed', 'temp'].indexOf(kv.AC_ARGO) < 0) {
        envErr = 'AC_ARGO 模式无效：' + kv.AC_ARGO + '（可选 off / fixed / temp）';
      }
      if (!envErr && kv.AC_HOP) {
        var hopM = /^(\d{1,5})[-:](\d{1,5})$/.exec(kv.AC_HOP.trim());
        if (!hopM || !(Number(hopM[1]) >= 1 && Number(hopM[1]) < Number(hopM[2]) && Number(hopM[2]) <= 65535)) {
          envErr = 'AC_HOP 范围无效：' + kv.AC_HOP + '（格式 起始-结束，如 20000-21000）';
        }
      }
      if (!envErr && kv.AC_ARGO_PORT && (!/^\d+$/.test(kv.AC_ARGO_PORT) || !isPort(Number(kv.AC_ARGO_PORT)))) {
        envErr = 'AC_ARGO_PORT 端口无效：' + kv.AC_ARGO_PORT + '（需在 1–65535 之间）';
      }
      if (!envErr && kv.AC_SUB && kv.AC_SUB !== 'off' && kv.AC_SUB !== 'on' && !(/^\d+$/.test(kv.AC_SUB) && isPort(Number(kv.AC_SUB)))) {
        envErr = 'AC_SUB 无效：' + kv.AC_SUB + '（可选 off / on / 1–65535 之间的端口）';
      }
      if (envErr) return { ok: false, error: envErr };

      if (foundProtos.length === 0 && !kv.AC_WARP && !kv.AC_ARGO && !kv.AC_SUB) {
        if (unknownProtos.length > 0) {
          return { ok: false, error: '未识别的协议：' + unknownProtos.join('、') + '。示例：AC_PROTOS="xr-vless-reality:443,sb-hysteria2:8443"' };
        }
        return { ok: false, error: '未识别到有效的 AC_CFG 或 AC_PROTOS 环境变量参数' };
      }

      // v18: an AC_PROTOS import restores the protocol list only —
      // it must not wipe the Step-1 fields already filled in (VPS
      // IP, domain, CDN, prefix, kernel versions, IP mode, switches)
      // or the per-protocol config of untouched nodes. The old code
      // built a fresh defaultState() here, so pasting AC_PROTOS to
      // restore protocols reset everything else to defaults. Start
      // from the live state instead; only the keys the pasted text
      // actually carries are overwritten, and per-protocol config
      // merges so a re-imported node's port changes but its other
      // fields (e.g. the Vision档) survive. An explicit "off" now
      // switches its feature off instead of relying on the fresh
      // default being off.
      var s = AC.state;
      if (foundProtos.length > 0) s.selectedProtocols = foundProtos;
      Object.keys(pCfg).forEach(function(pid) {
        s.protoConfig[pid] = Object.assign({}, s.protoConfig[pid] || {}, pCfg[pid]);
      });
      if (kv.AC_IP) s.serverIp = kv.AC_IP;
      if (kv.AC_DOMAIN) s.domain = kv.AC_DOMAIN;
      if (kv.AC_CDN) s.cdnIp = kv.AC_CDN;
      if (kv.AC_PREFIX) s.nodePrefix = kv.AC_PREFIX;
      if (kv.AC_WARP) {
        if (kv.AC_WARP === 'off') {
          s.features.warp.enabled = false;
        } else {
          s.features.warp.enabled = true;
          s.features.warp.mode = kv.AC_WARP;
        }
      }
      if (kv.AC_HOP) {
        s.features.portHop.enabled = true;
        s.features.portHop.range = kv.AC_HOP.replace(':', '-');
      }
      if (kv.AC_ARGO) {
        if (kv.AC_ARGO === 'off') {
          s.features.argo.enabled = false;
        } else {
          s.features.argo.enabled = true;
          s.features.argo.type = kv.AC_ARGO === 'fixed' ? 'fixed' : 'temp';
          if (kv.AC_ARGO_TOKEN) s.features.argo.token = kv.AC_ARGO_TOKEN;
          if (kv.AC_ARGO_DOMAIN) s.features.argo.domain = kv.AC_ARGO_DOMAIN;
          if (kv.AC_ARGO_PORT && parseInt(kv.AC_ARGO_PORT, 10) > 0) s.features.argo.port = parseInt(kv.AC_ARGO_PORT, 10);
          var envCands = (s.selectedProtocols || []).map(function(id) { return AC.getProto(id); }).filter(function(p) {
            return p && p.supportsArgo && !(s.features.argo.type === 'temp' && p.argoFixedOnly);
          });
          var envPick = (kv.AC_ARGO_PROTO && envCands.find(function(p) { return p.id === kv.AC_ARGO_PROTO; })) ||
            (kv.AC_ARGO_PORT && envCands.find(function(p) { return Number((s.protoConfig[p.id] && s.protoConfig[p.id].port) || p.defaultPort) === parseInt(kv.AC_ARGO_PORT, 10); })) ||
            envCands.find(function(p) { return !p.argoFixedOnly; }) ||
            envCands[0];
          if (envPick) {
            s.features.argo.targetProto = envPick.id;
            s.features.argo.port = Number((s.protoConfig[envPick.id] && s.protoConfig[envPick.id].port) || envPick.defaultPort);
          } else {
            s.features.argo.targetProto = '';
          }
        }
      } else if (s.features.argo.enabled) {
        // v20.11: no AC_ARGO in the paste must not leave Argo on with
        // no carrier — e.g. the "Argo" preset, then a plain AC_PROTOS
        // whose list has no Argo carrier. Same carrier rules as the
        // AC_ARGO branch above (supportsArgo, temp excludes
        // argoFixedOnly). Importing a list that still has a carrier
        // keeps Argo on; an explicit AC_ARGO=off still turns it off.
        var liveCands = (s.selectedProtocols || []).map(function(id) { return AC.getProto(id); }).filter(function(p) {
          return p && p.supportsArgo && !(s.features.argo.type === 'temp' && p.argoFixedOnly);
        });
        if (liveCands.length === 0) s.features.argo.enabled = false;
      }
      if (kv.AC_SUB) {
        s.features.sub.enabled = kv.AC_SUB !== 'off';
        if (/^\d+$/.test(kv.AC_SUB)) s.features.sub.port = Number(kv.AC_SUB);
      }
      return { ok: true, source: 'AetherCore 环境变量' };
    }
  };
})(typeof window !== 'undefined' ? window : global);
