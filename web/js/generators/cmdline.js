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

      // v20.4: history output pastes several AC_CFG lines, oldest first.
      // Take the LAST one (the newest deployment), not the first.
      var re = /AC_CFG=['"]?([A-Za-z0-9\-_]+=*)['"]?/g;
      var m = null, last = null;
      while ((m = re.exec(raw)) !== null) last = m;
      m = last;
      if (m) {
        try {
          var data = decodePayload(m[1]);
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
      var unknownProtos = [];
      if (kv.AC_PROTOS) {
        kv.AC_PROTOS.split(',').forEach(function(item) {
          var parts = item.trim().split(':');
          var pid = resolveProtoId(parts[0]);
          if (pid) {
            if (foundProtos.indexOf(pid) < 0) foundProtos.push(pid);
            pCfg[pid] = pCfg[pid] || {};
            if (parts[1] && parseInt(parts[1], 10) > 0) pCfg[pid].port = parseInt(parts[1], 10);
          } else if (parts[0]) {
            unknownProtos.push(parts[0]);
          }
        });
      }

      if (foundProtos.length === 0 && !kv.AC_WARP && !kv.AC_ARGO) {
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
        if (parseInt(kv.AC_SUB, 10) > 0) s.features.sub.port = parseInt(kv.AC_SUB, 10);
      }
      return { ok: true, source: 'AetherCore 环境变量' };
    }
  };
})(typeof window !== 'undefined' ? window : global);
