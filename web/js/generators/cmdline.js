/* ======================================================
   AetherCore — 1-Line Command Codec & Importer
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.generators = AC.generators || {};

  var ARGOSBX_MAP = {
    vlpt: 'xr-vless-reality', xhpt: 'xr-xhttp-reality', vxpt: 'xr-xhttp-tls', vwpt: 'xr-vless-ws',
    vmpt: 'sb-vmess-ws', hypt: 'sb-hysteria2', tupt: 'sb-tuic', anpt: 'sb-anytls',
    arpt: 'sb-any-reality', nvpt: 'sb-naive', sspt: 'sb-ss2022', sopt: 'xr-socks5'
  };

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
      var url = 'https://raw.githubusercontent.com/' + repo + '/main/install.sh';
      var fetchCmd = (state.dlTool === 'wget') ? 'bash <(wget -qO- ' + url + ')' : 'bash <(curl -Ls ' + url + ')';
      var sc = state.shortcut ? (' ' + state.shortcut) : '';
      var repoEnv = repo !== 'VeloxSpace/AetherCore' ? ("AC_REPO='" + repo + "' ") : '';
      return repoEnv + "AC_CFG='" + payload + "' " + fetchCmd + sc;
    },

    importCommand: function(cmdStr) {
      if (!cmdStr || !cmdStr.trim()) return { ok: false, error: '请输入要导入的命令' };
      var raw = cmdStr.trim();
      var m = /(?:AC_CFG|PF_CFG)=['"]?([A-Za-z0-9\-_]+=*)['"]?/.exec(raw);
      if (m) {
        try {
          var data = decodePayload(m[1]);
          var next = AC.defaultState();
          next.serverIp = data.ip || '';
          next.domain = data.dom || '';
          next.cdnIp = data.cdn || '';
          next.nodePrefix = data.pfx || 'Aether';
          next.xrayVersion = data.xv || 'latest';
          next.singboxVersion = data.sv || 'latest';
          next.ipMode = data.im || 'auto';
          next.bbr = data.bbr !== 0;
          next.firewall = data.fw !== 0;
          next.swapGuard = data.sw !== 0;
          next.mlkem768 = !!data.pq;
          next.selectedProtocols = Array.isArray(data.ps) ? data.ps : [];
          next.protoConfig = data.pc || {};
          if (data.f) {
            Object.assign(next.features.warp, data.f.warp || {});
            Object.assign(next.features.argo, data.f.argo || {});
            Object.assign(next.features.portHop, data.f.portHop || {});
            Object.assign(next.features.cert, data.f.cert || {});
            Object.assign(next.features.sub, data.f.sub || {});
          }
          AC.state = next;
          return { ok: true, source: 'AetherCore' };
        } catch (e) {
          return { ok: false, error: '配置解析失败：' + e.message };
        }
      }

      var kv = {};
      var re = /\b([a-zA-Z_][a-zA-Z0-9_]*)=("([^"]*)"|'([^']*)'|(\S+))/g;
      var match;
      while ((match = re.exec(raw)) !== null) {
        kv[match[1]] = match[3] !== undefined ? match[3] : (match[4] !== undefined ? match[4] : match[5]);
      }
      var foundProtos = [], pCfg = {};
      Object.keys(ARGOSBX_MAP).forEach(function(k) {
        if (kv[k] !== undefined) {
          var pid = ARGOSBX_MAP[k];
          foundProtos.push(pid);
          var portNum = parseInt(kv[k], 10);
          pCfg[pid] = {};
          if (portNum > 0) pCfg[pid].port = portNum;
          if (kv.uuid) pCfg[pid].uuid = kv.uuid;
          if (kv.reym) { pCfg[pid].sni = kv.reym; pCfg[pid].dest = kv.reym + ':443'; }
        }
      });
      if (foundProtos.length === 0 && !kv.warp && !kv.argo) {
        return { ok: false, error: '未识别到有效的 AC_CFG 或 argosbx 环境变量参数' };
      }
      var s = AC.defaultState();
      if (foundProtos.length > 0) s.selectedProtocols = foundProtos;
      s.protoConfig = pCfg;
      if (kv.cfip) s.cdnIp = kv.cfip.split(/\s+/)[0];
      if (kv.cdnym) s.domain = kv.cdnym;
      if (kv.name) s.nodePrefix = kv.name;
      if (kv.warp) { s.features.warp.enabled = true; s.features.warp.mode = 'selective'; }
      if (kv.hyjpt) { s.features.portHop.enabled = true; s.features.portHop.range = kv.hyjpt.split(/\s+/)[0].replace(':', '-'); }
      if (kv.argo && kv.argo !== 'n') {
        s.features.argo.enabled = true;
        s.features.argo.type = kv.agk ? 'fixed' : 'temp';
        s.features.argo.token = kv.agk || '';
        s.features.argo.domain = kv.agn || '';
      }
      if (kv.sub === 'y') s.features.sub.enabled = true;
      if (kv.subpt) s.features.sub.port = parseInt(kv.subpt, 10) || 25500;
      AC.state = s;
      return { ok: true, source: 'ArgoSBX 兼容变量' };
    }
  };
})(typeof window !== 'undefined' ? window : global);
