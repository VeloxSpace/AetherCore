// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Live Summary Rail & Diagnostics Renderer
   ====================================================== */
var Rail = (function() {
  var WARP_LABELS = {
    selective: '靶向分流',
    ipv4_warp: 'IPv4 走 WARP',
    ipv6_warp: 'IPv6 走 WARP',
    all: '全局 WARP',
    custom: '自定义域名'
  };

  function render() {
    var s = AetherCore.state;
    var res = AetherCore.validate(s);
    var box = document.getElementById('diag-container');
    if (box) {
      var html = '';
      if (res.errors.length > 0) {
        html += '<div class="diag-box error"><strong>配置有误（需修正）</strong><ul>' +
          res.errors.map(function(e) { return '<li>' + AetherCore.escapeHtml(e) + '</li>'; }).join('') + '</ul></div>';
      } else if (res.warnings.length > 0) {
        html += '<div class="diag-box warn"><strong>智能优化建议</strong><ul>' +
          res.warnings.map(function(w) { return '<li>' + AetherCore.escapeHtml(w) + '</li>'; }).join('') + '</ul></div>';
      } else {
        html += '<div class="diag-box ok">配置检查通过，可直接生成部署命令</div>';
      }
      box.innerHTML = html;
      var mob = document.getElementById('diag-mobile');
      if (mob) mob.innerHTML = (res.errors.length > 0 || res.warnings.length > 0) ? html : '';
    }

    var hasXr = s.selectedProtocols.some(function(id) { var p = AetherCore.getProto(id); return p && p.core === 'xray'; });
    var hasSb = s.selectedProtocols.some(function(id) { var p = AetherCore.getProto(id); return p && p.core === 'singbox'; });
    var cores = [];
    if (hasXr) cores.push('Xray');
    if (hasSb) cores.push('Sing-box');

    var setT = function(id, txt) { var el = document.getElementById(id); if (el) el.textContent = txt; };
    setT('rail-cores', cores.length ? cores.join(' + ') : '未选择');
    setT('rail-warp', s.features.warp.enabled ? ((WARP_LABELS[s.features.warp.mode] || '已开启') + (s.features.warp.mode === 'selective' ? ' (' + (s.features.warp.apps || []).length + ' 项)' : '')) : '未开启');
    setT('rail-argo', s.features.argo.enabled ? (s.features.argo.type === 'fixed' ? '固定隧道' : '临时隧道') : '未开启');
    setT('rail-cert', s.features.cert.type === 'sslip' ? 'sslip.io 真证书' : (s.features.cert.type === 'acme' ? 'Let\'s Encrypt' : (s.features.cert.type === 'manual' ? '手动证书' : 'P-384 自签')));
    // v14: the rail only reflected protocol topology — the Step-1 values
    // (IP, domain, CDN, prefix, versions, switches) were invisible here
    // even though they decide what gets deployed. One compact row each;
    // unset shows '—', never an invented value.
    setT('rail-ip', s.serverIp || '—');
    setT('rail-ipmode', s.ipMode === 'v4' ? '强制 IPv4' : (s.ipMode === 'v6' ? '强制 IPv6' : '自动'));
    setT('rail-domain', s.domain || '—');
    setT('rail-cdn', s.cdnIp || '—');
    setT('rail-prefix', s.nodePrefix || 'Aether');
    setT('rail-versions', 'Xray ' + (s.xrayVersion || 'latest') + ' · SB ' + (s.singboxVersion || 'latest'));
    setT('rail-switches', 'BBR ' + (s.bbr ? '开' : '关') + ' SWAP ' + (s.swapGuard ? '开' : '关') + ' ML-KEM ' + (s.mlkem768 ? '开' : '关') + ' 防火墙 ' + (s.firewall ? '开' : '关'));

    var list = document.getElementById('rail-protos');
    if (list) {
      list.innerHTML = s.selectedProtocols.map(function(id) {
        var p = AetherCore.getProto(id);
        if (!p) return '';
        var cfg = s.protoConfig[id] || {};
        var port = cfg.port || p.defaultPort;
        var coreTag = p.core === 'singbox' ? 'SB' : 'XR';
        var argoBadge = AetherCore.isArgoProto(p, cfg, s) ? ' <span class="rail-argo-tag">Argo</span>' : '';
        return '<div class="rail-chip"><span>' + AetherCore.escapeHtml(p.name) + ' <span class="rail-core-tag">' + coreTag + '</span>' + argoBadge + '</span><span>:' + AetherCore.escapeHtml(port) + '</span></div>';
      }).join('');
    }
  }

  return { render: render };
})();
