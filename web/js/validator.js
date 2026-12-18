// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Real-Time Diagnostics Validator
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};

  var HOST_RE = /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    // Protocol-port conflicts are listed separately because they are
    // only fixable in Step 4 (the port inputs live in renderConfigPanels).
    // v13: entering Step 4 no longer gates on any validation error at all
    // (see Wizard.go) — the list is kept for the Step 5 message and for
    // the diagnostics rail.
    var portConflicts = [];
    var s = state || AC.state;

    // v14: Step-1 field errors are listed separately so Wizard.go can
    // hard-block 1 -> 2 on exactly these (their fix lives on Step 1,
    // so the gate cannot deadlock); every other error only blocks
    // Step 5 / generation, and entering Step 4 stays warning-only (v13).
    var step1Errors = [];
    // v20.11: step1FieldErrors maps a Step-1 error to its input so
    // the UI can mark the field invalid (red border + aria-invalid)
    // instead of only listing the message in the rail.
    var step1FieldErrors = {};
    var step1Err = function(msg, field) { errors.push(msg); step1Errors.push(msg); if (field) step1FieldErrors[field] = msg; };

    if (s.serverIp && !isValidIp(s.serverIp)) {
      step1Err('VPS 公网 IP 格式无效（仅填写纯 IPv4/IPv6，勿带端口或空格）。', 'serverIp');
    }
    if (s.domain && !isValidHost(s.domain)) {
      step1Err('绑定域名格式无效（示例：node.example.com，请勿带 https://、路径或端口）。', 'domain');
    }
    if (s.cdnIp && !isValidIp(s.cdnIp) && !isValidHost(s.cdnIp)) {
      step1Err('优选 IP 或域名格式无效（仅填写纯 IPv4/IPv6 或域名，勿带端口或空格）。', 'cdnIp');
    }
    if (!['auto', 'v4', 'v6'].includes(s.ipMode || 'auto')) step1Err('IP 导出模式无效。');
    if (!/^(?:latest|v?\d+\.\d+\.\d+(?:[.-][A-Za-z0-9.-]+)?)$/.test(s.xrayVersion || 'latest')) step1Err('Xray 版本格式无效。');
    if (!/^(?:latest|v?\d+\.\d+\.\d+(?:[.-][A-Za-z0-9.-]+)?)$/.test(s.singboxVersion || 'latest')) step1Err('Sing-box 版本格式无效。');
    if (!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(s.repoSlug || 'VeloxSpace/AetherCore')) step1Err('GitHub 仓库格式无效。');
    // v20.11: acme without a domain is a Step-1 error, not a Step-5
    // one — it must block 1 -> 2 (Wizard.go gates on step1Errors),
    // and it marks the domain field. It stays in `errors` too, so
    // Step 5 still hard-blocks on it as a backstop. This check needs
    // no protocol list, so it runs before the no-protocol early
    // return below; the other acme checks (port 80, provider
    // tokens) still live in the acme block further down.
    if (s.features.cert.type === 'acme' && !s.domain) step1Err("Let's Encrypt 自动证书（acme.sh）需在第 1 步填写域名；不用域名请到第 3 步证书管理改选 sslip.io 或自签证书。", 'domain');

    if (!s.selectedProtocols || s.selectedProtocols.length === 0) {
      errors.push('请至少选择一个代理协议。');
      return { errors: errors, warnings: warnings, portConflicts: portConflicts, step1Errors: step1Errors, step1FieldErrors: step1FieldErrors };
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
        var conflict = '端口冲突：' + p.name + ' 与 ' + portMap[protoKey] + ' 均占用了 ' + protoKey + '。';
        errors.push(conflict);
        portConflicts.push(conflict);
      } else {
        portMap[protoKey] = p.name;
      }
      if (p.transport === 'udp' || p.listensUdp) udpPorts.push({ id: id, name: p.name, port: port, supportsPortHop: p.supportsPortHop });
      if (s.features.sub.enabled && Number(s.features.sub.port) === port) {
        errors.push('订阅端口 ' + port + ' 与 ' + p.name + ' 端口冲突。');
      }
      (p.fields || []).forEach(function(f) {
        var fv = c[f.id];
        if (f.id === 'uuid' || f.gen === 'uuid') {
          if (fv !== undefined && String(fv).trim() !== '' && !UUID_RE.test(String(fv).trim())) {
            errors.push(p.name + ' 的 UUID 格式无效（需标准 36 位 UUID，可点“换一个”生成）。');
          } else if (s.step >= 4 && fv !== undefined && String(fv).trim() === '') {
            errors.push(p.name + ' 的 UUID 不能为空（可点“换一个”生成）。');
          }
        } else if (s.step >= 4 && (f.id === 'password' || f.gen === 'password' || f.gen === 'ss2022') && fv !== undefined && String(fv).trim() === '') {
          errors.push(p.name + ' 的 ' + f.label + ' 不能为空。');
        }
      });
    });

    var needsDomainProtos = s.selectedProtocols.filter(function(id) {
      var p = AC.getProto(id); return p && p.needsDomain;
    });
    if (needsDomainProtos.length > 0 && !s.domain && !s.features.argo.enabled && s.features.cert.type !== 'sslip') {
      var names = needsDomainProtos.map(function(id) { return AC.getProto(id).name; }).join('、');
      warnings.push(names + ' 建议绑定域名或改用 sslip.io 签发受信任 TLS 证书。');
    }

    if (s.features.cert.type === 'sslip' && s.serverIp && s.serverIp.indexOf(':') >= 0) {
      errors.push('sslip.io 证书仅支持 IPv4 VPS 地址；当前填写的是 IPv6。请改用域名 ACME 或手动证书。');
    }
    if (s.features.cert.type === 'sslip' && portMap['tcp:80']) {
      errors.push('sslip.io 自动证书需临时占用 80 端口，与 ' + portMap['tcp:80'] + ' 冲突。');
    }
    if (s.features.cert.type === 'acme') {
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

    // Naive's TLS stack has no insecure option at all (sing-box rejects
    // tls.insecure on a naive outbound), and a self-signed cert + bare
    // IP can never pass the name check — so it is not generated at all
    // under self-signed, and selecting it is an error, not a warning.
    if (s.selectedProtocols.indexOf('sb-naive') >= 0 && !AC.hasRealCert(s)) {
      errors.push('NaiveProxy 需真证书才能使用；当前为自签证书，请到第 3 步证书管理改选 sslip.io / ACME（需绑定域名）/ 带域名手动证书，或取消 NaiveProxy。');
    }

    if (s.selectedProtocols.indexOf('xr-socks5') >= 0) {
      warnings.push('Socks5 为纯明文协议，严禁直连过墙（握手与流量全明文，最易被识别封锁）；仅限中转落地、本地转发与链式代理。');
    }

    if (s.features.argo.enabled) {
      var argoPort = AC.getArgoPort(s);
      if (!Number.isInteger(argoPort) || argoPort < 1 || argoPort > 65535) {
        errors.push('Argo 本地映射端口无效（需在 1–65535 之间）。');
      }
      var allArgoProtos = s.selectedProtocols.map(function(id) { return AC.getProto(id); }).filter(function(p) { return p && p.supportsArgo; });
      var argoMatches = allArgoProtos.filter(function(p) {
        return AC.isArgoProto(p, s.protoConfig[p.id] || {}, s);
      });
      if (allArgoProtos.length === 0) {
        errors.push('已开启 Argo 隧道，但第 2 步未选择任何支持 Argo 的协议（VMess+WS / VLESS+WS / XHTTP）。');
      } else if (argoMatches.length === 0) {
        var wsReady = allArgoProtos.some(function(p) { return !p.argoFixedOnly; });
        if (s.features.argo.type === 'temp' && !wsReady) {
          errors.push('临时隧道 (trycloudflare.com) 仅支持 WebSocket（VMess+WS / VLESS+WS）；当前所选 XHTTP 不支持临时 Argo，请改选固定隧道或回第 2 步加选 WS 协议。');
        } else {
          errors.push('已开启 Argo 隧道，请在第 3 步 Argo 区域选择 1 个承载节点（单机单隧道）。');
        }
      } else {
        if (s.features.argo.type === 'temp') {
          var fixedOnlyHit = argoMatches.find(function(p) { return p.argoFixedOnly; });
          if (fixedOnlyHit) {
            errors.push('临时隧道 (trycloudflare.com) 仅支持 WebSocket（VMess-WS / VLESS-WS）；' + fixedOnlyHit.name + ' 不支持临时 Argo，请改用固定隧道或切换为 VMess-WS。');
          }
        }
        if (allArgoProtos.length > 1) {
          var activeNames = argoMatches.map(function(p) { return p.name + ' (:' + argoPort + ')'; }).join('、');
          var restNames = allArgoProtos.filter(function(p) { return argoMatches.indexOf(p) < 0; }).map(function(p) { return p.name; }).join('、');
          if (restNames) {
            warnings.push('已指定「' + activeNames + '」脱 TLS 走 Argo 隧道；其余协议（' + restNames + '）自动保留 TLS（直连 / 数字域名 / CDN）。');
          }
        }
        // XHTTP carrier with TLS mode none: none only strips origin
        // TLS (Argo already does that); the client still speaks TLS
        // to the Cloudflare edge, so the share link/subscription
        // keeps security=tls + SNI — identical to auto under Argo.
        // Warn so the none setting is not mistaken for plaintext.
        var xhttpCarrier = argoMatches.find(function(p) { return p.id === 'xr-xhttp-tls'; });
        if (xhttpCarrier && (s.protoConfig['xr-xhttp-tls'] || {}).security === 'none') {
          warnings.push('XHTTP 承载节点 TLS 模式为 none：none 只去掉源站 TLS（Argo 本来就脱 TLS），客户端到 Cloudflare 边缘仍走 TLS，链接与订阅仍写 security=tls，与 auto 在 Argo 下效果相同；想直连明文请关 Argo。');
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
        errors.push('端口跳跃范围应为 "起始-结束"（1–65535，如 20000-21000）。');
      } else {
        var phStart = Number(m[1]), phEnd = Number(m[2]);
        udpPorts.forEach(function(u) {
          if (!u.supportsPortHop && u.port >= phStart && u.port <= phEnd) {
            errors.push('UDP 端口跳跃范围 ' + phStart + '-' + phEnd + ' 覆盖了 ' + u.name + ' 端口 ' + u.port + '。');
          }
        });
      }
      if (!s.selectedProtocols.some(function(id) { var p = AC.getProto(id); return p && p.supportsPortHop; })) {
        warnings.push('已开启 UDP 端口跳跃，但未勾选 Hysteria2 / TUIC / XHTTP-UDP，规则将不会生效。');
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

    return { errors: errors, warnings: warnings, portConflicts: portConflicts, step1Errors: step1Errors, step1FieldErrors: step1FieldErrors };
  };
})(typeof window !== 'undefined' ? window : global);
