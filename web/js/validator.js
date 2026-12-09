// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Real-Time Diagnostics Validator
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  AC.validate = function(state) {
    var errors = [];
    var warnings = [];
    var s = state || AC.state;

    if (!s.selectedProtocols || s.selectedProtocols.length === 0) {
      errors.push('请至少选择一个代理协议。');
      return { errors: errors, warnings: warnings };
    }

    var portMap = {};
    s.selectedProtocols.forEach(function(id) {
      var p = AC.getProto(id);
      if (!p) return;
      var c = s.protoConfig[id] || {};
      var port = Number(c.port || p.defaultPort);
      if (!port || port < 1 || port > 65535) {
        errors.push(p.name + ' 端口无效（需在 1–65535 之间）。');
        return;
      }
      var protoKey = (p.transport || 'tcp') + ':' + port;
      if (portMap[protoKey]) {
        errors.push('端口冲突：' + p.name + ' 与 ' + portMap[protoKey] + ' 均占用了 ' + protoKey + '。');
      } else {
        portMap[protoKey] = p.name;
      }
      if (s.features.sub.enabled && Number(s.features.sub.port) === port) {
        errors.push('订阅端口 ' + port + ' 与 ' + p.name + ' 端口冲突。');
      }
    });

    var needsDomainProtos = s.selectedProtocols.filter(function(id) {
      var p = AC.getProto(id); return p && p.needsDomain;
    });
    if (needsDomainProtos.length > 0 && !s.domain && !s.features.argo.enabled) {
      var names = needsDomainProtos.map(function(id) { return AC.getProto(id).name; }).join('、');
      warnings.push(names + ' 建议绑定域名与受信任 TLS 证书。');
    }

    if (s.features.cert.type === 'sslip' && portMap['tcp:80']) {
      errors.push('sslip.io 自动证书需临时占用 80 端口，与 ' + portMap['tcp:80'] + ' 冲突。');
    }
    if (s.features.cert.type === 'acme') {
      if (!s.domain) errors.push('Let\'s Encrypt 自动证书（acme.sh）需在第 1 步填写域名。');
      if (s.features.cert.provider === 'http' && portMap['tcp:80']) {
        errors.push('HTTP-01 验证需临时占用 80 端口，与 ' + portMap['tcp:80'] + ' 冲突。');
      } else if (s.features.cert.provider === 'cf' && !s.features.cert.cfToken) {
        warnings.push('已选 Cloudflare DNS 验证，请填写 CF API Token。');
      } else if (s.features.cert.provider === 'ali' && (!s.features.cert.aliKey || !s.features.cert.aliSecret)) {
        warnings.push('已选阿里云 DNS 验证，请填写 Ali Key 与 Secret。');
      }
    }

    if (s.features.argo.enabled) {
      var argoPort = Number(s.features.argo.port || 8880);
      var argoMatch = s.selectedProtocols.some(function(id) {
        var p = AC.getProto(id);
        var c = s.protoConfig[id] || {};
        return p && p.supportsArgo && Number(c.port || p.defaultPort) === argoPort;
      });
      if (!argoMatch) {
        warnings.push('Argo 指向本地端口 ' + argoPort + '，当前无支持 Argo 的 WS/XHTTP 协议监听该端口。');
      }
      if (s.features.argo.type === 'fixed' && (!s.features.argo.token || !s.features.argo.domain)) {
        errors.push('Argo 固定隧道必须填写固定域名和 Tunnel Token。');
      }
    }

    if (s.features.portHop.enabled) {
      var m = /^(\d+)-(\d+)$/.exec(s.features.portHop.range || '');
      if (!m || Number(m[1]) >= Number(m[2]) || Number(m[1]) < 1 || Number(m[2]) > 65535) {
        errors.push('端口跳跃范围应为 "起始-结束"（如 20000-50000）。');
      }
      if (!s.selectedProtocols.some(function(id) { var p = AC.getProto(id); return p && p.supportsPortHop; })) {
        warnings.push('已开启 UDP 端口跳跃，但未勾选 Hysteria2 / TUIC，规则将不会生效。');
      }
    }

    if (s.features.warp.enabled && s.features.warp.mode === 'custom' && !s.features.warp.customDomains) {
      warnings.push('WARP 分流选择了“仅自定义规则”，请填写至少一个域名后缀。');
    }
    if (s.features.warp.enabled && s.features.warp.mode === 'selective' && (!s.features.warp.apps || s.features.warp.apps.length === 0) && !s.features.warp.customDomains) {
      warnings.push('已启用 WARP 靶向分流但未勾选任何应用，仅本地 40000 探针可用。');
    }

    return { errors: errors, warnings: warnings };
  };
})(typeof window !== 'undefined' ? window : global);
