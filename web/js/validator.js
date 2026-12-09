// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Real-Time Diagnostics Validator
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  var HOST_RE = /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;

  function isValidIpv4(ip) {
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
    if (!m) return false;
    return [m[1], m[2], m[3], m[4]].every(function(n) { return Number(n) >= 0 && Number(n) <= 255; });
  }

  function isValidIp(ip) {
    var s = String(ip || '').trim().replace(/^\[|\]$/g, '');
    if (isValidIpv4(s)) return true;
    return s.indexOf(':') >= 0 && /^[0-9a-fA-F:]+$/.test(s);
  }

  function isValidHost(host) {
    var h = String(host || '').trim();
    return HOST_RE.test(h);
  }

  AC.validate = function(state) {
    var errors = [];
    var warnings = [];
    var s = state || AC.state;

    if (s.serverIp && !isValidIp(s.serverIp)) {
      errors.push('VPS 公网 IP 格式无效（仅填写纯 IPv4/IPv6，勿带端口或空格）。');
    }
    if (s.domain && !isValidHost(s.domain)) {
      errors.push('绑定域名格式无效（示例：node.example.com，请勿带 https://、路径或端口）。');
    }

    if (!s.selectedProtocols || s.selectedProtocols.length === 0) {
      errors.push('请至少选择一个代理协议。');
      return { errors: errors, warnings: warnings };
    }

    if (s.features.sub.enabled) {
      var sp = Number(s.features.sub.port);
      if (!Number.isInteger(sp) || sp < 1 || sp > 65535) {
        errors.push('订阅服务端口无效（需在 1–65535 之间）。');
      } else if (sp === 80 && (s.features.cert.type === 'sslip' || (s.features.cert.type === 'acme' && s.features.cert.provider === 'http'))) {
        errors.push('订阅服务端口 80 与 ACME/sslip.io HTTP-01 验证所需的 80 端口冲突。');
      }
    }

    var portMap = {};
    var udpPorts = [];
    s.selectedProtocols.forEach(function(id) {
      var p = AC.getProto(id);
      if (!p) return;
      var c = s.protoConfig[id] || {};
      var port = Number(c.port || p.defaultPort);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        errors.push(p.name + ' 端口无效（需在 1–65535 之间）。');
        return;
      }
      var protoKey = (p.transport || 'tcp') + ':' + port;
      if (portMap[protoKey]) {
        errors.push('端口冲突：' + p.name + ' 与 ' + portMap[protoKey] + ' 均占用了 ' + protoKey + '。');
      } else {
        portMap[protoKey] = p.name;
      }
      if (p.transport === 'udp') udpPorts.push({ id: id, name: p.name, port: port, supportsPortHop: p.supportsPortHop });
      if (s.features.sub.enabled && Number(s.features.sub.port) === port) {
        errors.push('订阅端口 ' + port + ' 与 ' + p.name + ' 端口冲突。');
      }
    });

    var needsDomainProtos = s.selectedProtocols.filter(function(id) {
      var p = AC.getProto(id); return p && p.needsDomain;
    });
    if (needsDomainProtos.length > 0 && !s.domain && !s.features.argo.enabled && s.features.cert.type !== 'sslip') {
      var names = needsDomainProtos.map(function(id) { return AC.getProto(id).name; }).join('、');
      warnings.push(names + ' 建议绑定域名或改用 sslip.io 签发受信任 TLS 证书。');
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
      } else if (s.features.cert.provider === 'cf' && /\s/.test(s.features.cert.cfToken)) {
        errors.push('CF API Token 不应包含空格或换行。');
      } else if (s.features.cert.provider === 'ali' && (!s.features.cert.aliKey || !s.features.cert.aliSecret)) {
        warnings.push('已选阿里云 DNS 验证，请填写 Ali Key 与 Secret。');
      }
    } else if (s.features.cert.type === 'manual' && (!s.features.cert.certPath || !s.features.cert.keyPath)) {
      errors.push('选择手动证书路径时，必须填写证书与私钥路径。');
    }

    if (s.features.argo.enabled) {
      var argoPort = Number(s.features.argo.port || 8880);
      if (!Number.isInteger(argoPort) || argoPort < 1 || argoPort > 65535) {
        errors.push('Argo 本地映射端口无效（需在 1–65535 之间）。');
      }
      var argoMatches = s.selectedProtocols.map(function(id) { return AC.getProto(id); }).filter(function(p) {
        if (!p || !p.supportsArgo) return false;
        var c = s.protoConfig[p.id] || {};
        return Number(c.port || p.defaultPort) === argoPort;
      });
      if (argoMatches.length === 0) {
        warnings.push('Argo 指向本地端口 ' + argoPort + '，当前无支持 Argo 的 WS / XHTTP / gRPC 协议监听该端口（单机仅运行 1 个统一 Argo 隧道实例）。');
      } else {
        if (s.features.argo.type === 'temp') {
          var fixedOnlyHit = argoMatches.find(function(p) { return p.argoFixedOnly; });
          if (fixedOnlyHit) {
            errors.push('临时隧道 (trycloudflare.com) 仅支持 WebSocket（VMess-WS / VLESS-WS）；' + fixedOnlyHit.name + ' 不支持临时 Argo，请改用固定隧道或更换为 VMess-WS。');
          }
        }
        var argoProtosCount = s.selectedProtocols.filter(function(id) { var p = AC.getProto(id); return p && p.supportsArgo; }).length;
        if (argoProtosCount > 1) {
          warnings.push('当前勾选了 ' + argoProtosCount + ' 个可走 Argo 的协议：AetherCore 仅启用 1 个 Argo 隧道，仅端口为 ' + argoPort + ' 的协议会脱 TLS 走隧道；其余将保留 TLS 走直连 / 数字域名 / CDN。');
        }
      }
      if (s.features.argo.type === 'fixed') {
        if (!s.features.argo.domain || !s.features.argo.token) {
          errors.push('Argo 固定隧道必须填写固定域名和 Tunnel Token。');
        } else {
          if (!isValidHost(s.features.argo.domain)) {
            errors.push('Argo 固定域名格式无效（仅填写域名，勿带 https:// 或路径）。');
          }
          var tok = String(s.features.argo.token).trim();
          if (/\s/.test(tok) || tok.length < 20) {
            errors.push('Argo Tunnel Token 格式异常（请仅粘贴纯 Token 字符串，勿带 cloudflared 命令或空格）。');
          }
        }
      }
    }

    if (s.features.portHop.enabled) {
      var m = /^(\d+)-(\d+)$/.exec((s.features.portHop.range || '').trim());
      if (!m || Number(m[1]) >= Number(m[2]) || Number(m[1]) < 1 || Number(m[2]) > 65535) {
        errors.push('端口跳跃范围应为 "起始-结束"（1–65535，如 20000-50000）。');
      } else {
        var phStart = Number(m[1]), phEnd = Number(m[2]);
        udpPorts.forEach(function(u) {
          if (!u.supportsPortHop && u.port >= phStart && u.port <= phEnd) {
            errors.push('UDP 端口跳跃范围 ' + phStart + '-' + phEnd + ' 覆盖了 ' + u.name + ' 端口 ' + u.port + '。');
          }
        });
      }
      if (!s.selectedProtocols.some(function(id) { var p = AC.getProto(id); return p && p.supportsPortHop; })) {
        warnings.push('已开启 UDP 端口跳跃，但未勾选 Hysteria2 / TUIC，规则将不会生效。');
      }
    }

    if (s.features.warp.enabled) {
      if (s.features.warp.endpoint && !/^(\[[0-9a-fA-F:]+\]|[^:\s]+):\d{1,5}$/.test(String(s.features.warp.endpoint).trim())) {
        errors.push('WARP Endpoint 格式无效（示例：162.159.195.1:2408）。');
      }
      if (s.features.warp.customDomains && /https?:\/\//i.test(s.features.warp.customDomains)) {
        errors.push('WARP 自定义域名列表仅填写域名后缀（如 ipinfo.io），勿带 http:// 或 https://。');
      }
      if (s.features.warp.mode === 'custom' && !s.features.warp.customDomains) {
        warnings.push('WARP 分流选择了“仅自定义规则”，请填写至少一个域名后缀。');
      }
      if (s.features.warp.mode === 'selective' && (!s.features.warp.apps || s.features.warp.apps.length === 0) && !s.features.warp.customDomains) {
        warnings.push('已启用 WARP 靶向分流但未勾选任何应用，仅本地 40000 探针可用。');
      }
    }

    return { errors: errors, warnings: warnings };
  };
})(typeof window !== 'undefined' ? window : global);
