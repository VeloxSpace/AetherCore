// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Native WireGuard WARP + App Split Routing + Watchdog
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.features = AC.features || {};

  var APP_RULES = {
    openai:  { label: 'ChatGPT / OpenAI', domains: ['openai.com', 'chatgpt.com', 'oaistatic.com', 'oaiusercontent.com', 'ai.com', 'auth0.com'], kw: ['openai', 'chatgpt'] },
    gemini:  { label: 'Gemini', domains: ['gemini.google.com', 'gemini.google', 'gemini.gstatic.com', 'bard.google.com', 'deepmind.com', 'deepmind.google', 'generativeai.google', 'generativelanguage.googleapis.com', 'aistudio.google.com', 'alkalimakersuite-pa.clients6.google.com', 'geller-pa.googleapis.com', 'proactivebackend-pa.googleapis.com', 'robinfrontend-pa.googleapis.com', 'webchannel-robinfrontend-pa.googleapis.com', 'alkalicore-pa.clients6.google.com', 'firebaseinstallations.googleapis.com', 'accounts.google.com', 'oauth2.googleapis.com', 'googleusercontent.com', 'gstatic.com'], kw: [] },
    claude:  { label: 'Claude', domains: ['anthropic.com', 'claude.ai'], kw: ['claude'] },
    netflix: { label: 'Netflix', domains: ['netflix.com', 'netflix.net', 'nflxvideo.net', 'nflximg.net', 'nflxext.com', 'nflxso.net'], kw: ['netflix'] },
    disney:  { label: 'Disney+', domains: ['disneyplus.com', 'disney.com', 'dssott.com', 'bamgrid.com'], kw: ['disneyplus'] },
    tiktok:  { label: 'TikTok', domains: ['tiktok.com', 'tiktokv.com', 'tiktokcdn.com', 'byteoversea.com', 'musical.ly'], kw: ['tiktok'] },
    youtube: { label: 'YouTube', domains: ['youtube.com', 'youtu.be', 'googlevideo.com', 'ytimg.com', 'youtube-nocookie.com'], kw: ['youtube', 'googlevideo'] },
    meta:    { label: 'Meta / IG', domains: ['instagram.com', 'cdninstagram.com', 'facebook.com', 'fb.com', 'fb.me', 'fbcdn.net', 'threads.net', 'meta.com', 'meta.ai'], kw: ['instagram', 'facebook'] },
    xreddit: { label: 'X / Reddit', domains: ['twitter.com', 'x.com', 'twimg.com', 'reddit.com', 'redditmedia.com'], kw: ['twitter', 'reddit'] },
    prime:   { label: 'Prime / Spotify', domains: ['primevideo.com', 'amazonvideo.com', 'spotify.com', 'scdn.co', 'spotifycdn.com'], kw: ['primevideo', 'spotify'] },
    google:  { label: 'Google / Play', domains: ['google.com', 'googleapis.com', 'gstatic.com', 'googleusercontent.com', 'android.com', 'goog', 'g.co', 'goo.gl', 'ggpht.com', 'xn--ngstr-lra8j.com', 'recaptcha.net', 'ggpht.cn', 'gvt0.com', 'gvt1.com', 'gvt2.com', 'gvt3.com', 'gvt4.com', 'gvt5.com', 'gvt6.com', 'gvt7.com', 'gvt8.com', 'gvt9.com', 'appspot.com', 'firebaseio.com', 'firebaseapp.com', 'web.app', 'app-measurement.com', 'crashlytics.com', 'widevine.com', '1e100.net'], kw: ['google', 'gmail', 'gstatic', 'googleapis', 'gvt', '1e100'] }
  };

  AC.features.warp = {
    APP_RULES: APP_RULES,

    collectRules: function(warpCfg) {
      var apps = Array.isArray(warpCfg.apps) ? warpCfg.apps : [];
      var domains = [], kw = [];
      if (warpCfg.mode === 'selective') {
        apps.forEach(function(k) {
          var g = APP_RULES[k];
          if (g) { domains = domains.concat(g.domains); kw = kw.concat(g.kw); }
        });
      }
      if (warpCfg.customDomains) {
        warpCfg.customDomains.split(/[\s,]+/).forEach(function(d) {
          var clean = d.trim().replace(/^\.+/, '');
          if (clean) domains.push(clean);
        });
      }
      var uniq = function(arr) { var s = {}; return arr.filter(function(x) { return s[x] ? false : (s[x] = true); }); };
      return { domains: uniq(domains), keywords: uniq(kw) };
    },

    buildXrayParts: function(state) {
      var warp = state.features.warp;
      if (!warp.enabled) {
        return {
          extraInbounds: [],
          outbounds: [{ tag: 'direct', protocol: 'freedom' }, { tag: 'block', protocol: 'blackhole' }],
          routing: { domainStrategy: 'AsIs', rules: [{ type: 'field', ip: ['geoip:private'], outboundTag: 'block' }] }
        };
      }
      var warpOut = {
        tag: 'warp', protocol: 'wireguard',
        settings: {
          secretKey: '__WARP_PRIV__',
          address: ['__WARP_ADDR4__/32', '__WARP_ADDR6__/128'],
          peers: [{ publicKey: 'bmXOC+F1FxEMF9dyiK2H5/1SUtzH0JuVo51h2wPfgyo=', endpoint: warp.endpoint || '162.159.195.1:2408' }],
          reserved: '__WARP_RESERVED__', mtu: 1280
        }
      };
      var rules = [
        { type: 'field', ip: ['geoip:private'], outboundTag: 'block' },
        { type: 'field', inboundTag: ['warp-probe-in'], outboundTag: 'warp' }
      ];
      var col = AC.features.warp.collectRules(warp);
      var xrDomains = col.domains.map(function(d) { return 'domain:' + d; }).concat(col.keywords);
      if (warp.mode === 'ipv4_warp') rules.push({ type: 'field', ip: ['0.0.0.0/0'], outboundTag: 'warp' });
      else if (warp.mode === 'ipv6_warp') rules.push({ type: 'field', ip: ['::/0'], outboundTag: 'warp' });
      else if (warp.mode === 'all') rules.push({ type: 'field', network: 'tcp,udp', outboundTag: 'warp' });
      else if (xrDomains.length > 0) rules.push({ type: 'field', domain: xrDomains, outboundTag: 'warp' });

      return {
        extraInbounds: [{ tag: 'warp-probe-in', listen: '127.0.0.1', port: 40001, protocol: 'socks', settings: { auth: 'noauth', udp: true } }],
        outbounds: [{ tag: 'direct', protocol: 'freedom' }, warpOut, { tag: 'block', protocol: 'blackhole' }],
        routing: { domainStrategy: 'IPIfNonMatch', rules: rules }
      };
    },

    buildSingboxParts: function(state) {
      var warp = state.features.warp;
      if (!warp.enabled) {
        return {
          endpoints: [], extraInbounds: [],
          outbounds: [{ type: 'direct', tag: 'direct' }],
          route: { rules: [{ ip_is_private: true, action: 'reject' }], final: 'direct' }
        };
      }
      var epRaw = warp.endpoint || '162.159.195.1:2408';
      var lastColon = epRaw.lastIndexOf(':');
      var epHost = lastColon > 0 ? epRaw.slice(0, lastColon).replace(/^\[|\]$/g, '') : '162.159.195.1';
      var epPort = lastColon > 0 ? (parseInt(epRaw.slice(lastColon + 1), 10) || 2408) : 2408;

      var warpEndpoint = {
        type: 'wireguard', tag: 'warp-out', system: false,
        address: ['__WARP_ADDR4__/32', '__WARP_ADDR6__/128'],
        private_key: '__WARP_PRIV__', mtu: 1280,
        peers: [{ address: epHost, port: epPort, public_key: 'bmXOC+F1FxEMF9dyiK2H5/1SUtzH0JuVo51h2wPfgyo=', allowed_ips: ['0.0.0.0/0', '::/0'], reserved: '__WARP_RESERVED__', persistent_keepalive_interval: 25 }]
      };

      var rules = [{ action: 'sniff' }];
      if (warp.googleV6Resolve && (warp.mode === 'all' || (warp.apps && warp.apps.indexOf('gemini') >= 0))) {
        rules.push({ domain_suffix: ['gemini.google.com', 'gemini.google', 'aistudio.google.com', 'generativelanguage.googleapis.com'], action: 'resolve', strategy: 'prefer_ipv6' });
      }
      rules.push({ inbound: ['warp-probe-in'], outbound: 'warp-out' });
      rules.push({ ip_is_private: true, action: 'reject' });

      var col = AC.features.warp.collectRules(warp);
      if (warp.mode === 'ipv4_warp') rules.push({ ip_cidr: ['0.0.0.0/0'], outbound: 'warp-out' });
      else if (warp.mode === 'ipv6_warp') rules.push({ ip_cidr: ['::/0'], outbound: 'warp-out' });
      else if (warp.mode !== 'all') {
        if (col.domains.length > 0 || col.keywords.length > 0) {
          var r = { outbound: 'warp-out' };
          if (col.domains.length > 0) r.domain_suffix = col.domains;
          if (col.keywords.length > 0) r.domain_keyword = col.keywords;
          rules.push(r);
        }
      }

      return {
        endpoints: [warpEndpoint],
        extraInbounds: [{ type: 'socks', tag: 'warp-probe-in', listen: '127.0.0.1', listen_port: 40000 }],
        outbounds: [{ type: 'direct', tag: 'direct' }],
        route: { rules: rules, final: warp.mode === 'all' ? 'warp-out' : 'direct' }
      };
    },

    generate: function(state) {
      if (!state.features.warp.enabled) {
        return [
          'if systemctl list-unit-files 2>/dev/null | grep "^ac-warp-watchdog.service" >/dev/null || [ -f "${AC_DIR}/warp.json" ] || [ -f "${AC_DIR}/warp_sb.json" ] || [ -f "${AC_DIR}/warp_xr.json" ]; then',
          '  log_step "清理并彻底关闭旧原生 WARP 与 Watchdog"',
          '  systemctl disable --now ac-warp-watchdog 2>/dev/null || true',
          '  rm -f /etc/systemd/system/ac-warp-watchdog.service /usr/local/bin/ac-warp-watchdog.sh "${AC_DIR}/warp.json" "${AC_DIR}/warp_sb.json" "${AC_DIR}/warp_xr.json"',
          '  systemctl daemon-reload 2>/dev/null || true',
          'fi',
          ''
        ].join('\n');
      }
      var hasXr = state.selectedProtocols.some(function(id) { var p = AC.getProto(id); return p && p.core === 'xray'; });
      var hasSb = state.selectedProtocols.some(function(id) { var p = AC.getProto(id); return p && p.core === 'singbox'; });
      var lines = [
        'register_one_warp() {',
        '  local out_file="$1" label="$2"',
        '  [ -f "$out_file" ] && { log_info "复用已有 ${label} 原生凭据 (${out_file})"; return 0; }',
        '  local kp="" priv pub tos serial reg',
        '  if [ -x /usr/local/bin/sing-box ]; then',
        '    kp=$(/usr/local/bin/sing-box generate wg-keypair 2>/dev/null || true)',
        '  fi',
        '  if [ -z "$kp" ]; then',
        '    # No sing-box binary (Xray-only deploy): generate the WireGuard',
        '    # keypair with stdlib python3 (RFC 7748 X25519) so direct API',
        '    # registration still works instead of falling back to wgcf.',
        '    kp=$(python3 - << \'PYKP\' 2>/dev/null || true',
        'import base64, secrets',
        'p = 2 ** 255 - 19',
        'priv = bytearray(secrets.token_bytes(32))',
        'priv[0] &= 248; priv[31] &= 127; priv[31] |= 64',
        'n = int.from_bytes(priv, "little")',
        'x1 = 9; x2, z2, x3, z3, swap = 1, 0, x1, 1, 0',
        'for t in range(254, -1, -1):',
        '    bit = (n >> t) & 1; swap ^= bit',
        '    if swap: x2, x3 = x3, x2; z2, z3 = z3, z2',
        '    swap = bit',
        '    a = (x2 + z2) % p; aa = a * a % p; b = (x2 - z2) % p; bb = b * b % p',
        '    e = (aa - bb) % p; c = (x3 + z3) % p; d = (x3 - z3) % p',
        '    da = d * a % p; cb = c * b % p',
        '    x3 = (da + cb) ** 2 % p; z3 = x1 * (da - cb) ** 2 % p',
        '    x2 = aa * bb % p; z2 = e * (aa + 121665 * e) % p',
        'if swap: x2, x3 = x3, x2; z2, z3 = z3, z2',
        'pub = (x2 * pow(z2, p - 2, p) % p).to_bytes(32, "little")',
        'print("PrivateKey: " + base64.b64encode(bytes(priv)).decode())',
        'print("PublicKey: " + base64.b64encode(pub).decode())',
        'PYKP',
        '    )',
        '  fi',
        '  priv=$(echo "$kp" | awk -F\': *\' \'/PrivateKey|private_key/{print $2}\' || true)',
        '  pub=$(echo "$kp" | awk -F\': *\' \'/PublicKey|public_key/{print $2}\' || true)',
        '  tos=$(date -u +"%Y-%m-%dT%H:%M:%S.000Z")',
        '  serial=$(python3 -c \'import secrets; print(secrets.token_hex(8))\' 2>/dev/null || echo "0123456789abcdef")',
        '  if [ -n "$priv" ] && [ -n "$pub" ]; then',
        '    reg=$(curl -fsS --max-time 20 -X POST "https://api.cloudflareclient.com/v0a2158/reg" -H "Content-Type: application/json" -H "User-Agent: okhttp/3.12.1" -H "CF-Client-Version: a-6.11-2223" --data "{\\"key\\":\\"${pub}\\",\\"install_id\\":\\"\\",\\"fcm_token\\":\\"\\",\\"tos\\":\\"${tos}\\",\\"model\\":\\"PC\\",\\"serial_number\\":\\"${serial}\\",\\"locale\\":\\"en_US\\"}" 2>/dev/null || true)',
        '    if [ -n "$reg" ] && WARP_PRIV="$priv" WARP_REG="$reg" WARP_OUT="$out_file" python3 - << \'PYREG\' 2>/dev/null',
        'import json, os, base64, sys',
        'try:',
        '    d = json.loads(os.environ["WARP_REG"])',
        '    c = d["config"]',
        '    v4 = c["interface"]["addresses"]["v4"].split("/")[0]',
        '    v6 = (c["interface"]["addresses"].get("v6") or "2606:4700:110::2").split("/")[0]',
        '    res = list(base64.b64decode(c["client_id"]))[:3]',
        '    fd = os.open(os.environ["WARP_OUT"], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)',
        '    with os.fdopen(fd, "w") as f:',
        '        json.dump({"priv": os.environ["WARP_PRIV"], "addr4": v4, "addr6": v6, "reserved": res}, f, indent=2)',
        'except Exception:',
        '    sys.exit(1)',
        'PYREG',
        '    then log_info "${label} Cloudflare API 原生注册成功"; return 0; fi',
        '  fi',
        '  log_warn "${label} 直连 API 受限，降级使用 wgcf 获取原生凭据..."',
        '  if ! command -v wgcf &>/dev/null; then',
        '    local wver; wver=$(curl -fsSLI -o /dev/null -w \'%{url_effective}\' "https://github.com/ViRb3/wgcf/releases/latest" 2>/dev/null | sed -n \'s#.*/tag/v\\([0-9][^/]*\\)$#\\1#p\' || true)',
        '    [ -n "$wver" ] || wver="2.2.25"',
        '    (curl -fsSL -o /usr/local/bin/wgcf "https://github.com/ViRb3/wgcf/releases/download/v${wver}/wgcf_${wver}_linux_${WG_ARCH}" && chmod +x /usr/local/bin/wgcf) || true',
        '  fi',
        '  rm -rf /tmp/ac-wgcf && mkdir -p /tmp/ac-wgcf',
        '  if command -v wgcf &>/dev/null && (cd /tmp/ac-wgcf && wgcf register --accept-tos <<< "y" >/dev/null 2>&1 && wgcf generate >/dev/null 2>&1) && [ -f /tmp/ac-wgcf/wgcf-profile.conf ]; then',
        '    WARP_OUT="$out_file" python3 - << \'PYWG\' 2>/dev/null || true',
        'import re, json, base64',
        'prof = open("/tmp/ac-wgcf/wgcf-profile.conf").read(); acct = open("/tmp/ac-wgcf/wgcf-account.toml").read()',
        'priv = re.search(r"PrivateKey\\s*=\\s*(\\S+)", prof).group(1)',
        'addrs = re.findall(r"Address\\s*=\\s*([^/\\s]+)", prof)',
        'm = re.search(r"client_id\\s*=\\s*\'([^\']+)\'", acct)',
        'fd = os.open(os.environ["WARP_OUT"], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)',
        'with os.fdopen(fd, "w") as f:',
        '    json.dump({"priv": priv, "addr4": next((a for a in addrs if "." in a), "172.16.0.2"), "addr6": next((a for a in addrs if ":" in a), "2606:4700:110::2"), "reserved": list(base64.b64decode(m.group(1)))[:3] if m else [0,0,0]}, f, indent=2)',
        'PYWG',
        '  fi',
        '  rm -rf /tmp/ac-wgcf',
        '  [ -f "$out_file" ] && log_info "${label} wgcf 原生凭据生成成功" || log_warn "${label} WARP 注册暂时受限"',
        '}',
        'register_warp_native() {',
        '  log_step "直连 Cloudflare API 注册独立原生 WireGuard WARP (双核隔离防碰撞)"',
        (hasSb ? '  register_one_warp "${AC_DIR}/warp_sb.json" "Sing-box"' : '  rm -f "${AC_DIR}/warp_sb.json"'),
        (hasXr ? '  sleep 1; register_one_warp "${AC_DIR}/warp_xr.json" "Xray"' : '  rm -f "${AC_DIR}/warp_xr.json"'),
        '  # 保留主副本兼容逻辑：取任一可用凭据软同步至 warp.json 供外部探查',
        '  if [ -f "${AC_DIR}/warp_sb.json" ]; then cp -f "${AC_DIR}/warp_sb.json" "${AC_DIR}/warp.json"; elif [ -f "${AC_DIR}/warp_xr.json" ]; then cp -f "${AC_DIR}/warp_xr.json" "${AC_DIR}/warp.json"; fi',
        '  chmod 600 "${AC_DIR}/warp"*.json 2>/dev/null || true',
        '}',
        'register_warp_native',
        ''
      ];
      if (state.features.warp.watchdog) {
        lines = lines.concat([
          'cat > /usr/local/bin/ac-warp-watchdog.sh << \'WDEOF\'',
          '#!/usr/bin/env bash',
          'FAIL_SB=0; FAIL_XR=0; LAST_SB=0; LAST_XR=0',
          'is_warp_enabled() {',
          '  python3 -c "import json; print(1 if json.load(open(\'/etc/aethercore/state.json\')).get(\'warp\',{}).get(\'enabled\', False) else 0)" 2>/dev/null || echo 0',
          '}',
          'while true; do',
          '  sleep 60',
          '  if [ "$(is_warp_enabled)" != "1" ]; then FAIL_SB=0; FAIL_XR=0; continue; fi',
          '  if systemctl is-active --quiet ac-singbox 2>/dev/null && { [ -f /etc/aethercore/warp_sb.json ] || [ -f /etc/aethercore/warp.json ]; }; then',
          '    OUT=$(curl -4 -s --max-time 8 -x "socks5h://127.0.0.1:40000" https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null || true)',
          '    if [[ "$OUT" == *"warp=on"* ]]; then FAIL_SB=0; else',
          '      FAIL_SB=$((FAIL_SB + 1)); NOW=$(date +%s)',
          '      if [ "$FAIL_SB" -ge 3 ] && [ $((NOW - LAST_SB)) -ge 600 ]; then',
          '        LAST_SB=$NOW; systemctl restart ac-singbox 2>/dev/null || true; FAIL_SB=0',
          '      fi',
          '    fi',
          '  else',
          '    FAIL_SB=0',
          '  fi',
          '  if systemctl is-active --quiet ac-xray 2>/dev/null && { [ -f /etc/aethercore/warp_xr.json ] || [ -f /etc/aethercore/warp.json ]; }; then',
          '    OUT=$(curl -4 -s --max-time 8 -x "socks5h://127.0.0.1:40001" https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null || true)',
          '    if [[ "$OUT" == *"warp=on"* ]]; then FAIL_XR=0; else',
          '      FAIL_XR=$((FAIL_XR + 1)); NOW=$(date +%s)',
          '      if [ "$FAIL_XR" -ge 3 ] && [ $((NOW - LAST_XR)) -ge 600 ]; then',
          '        LAST_XR=$NOW; systemctl restart ac-xray 2>/dev/null || true; FAIL_XR=0',
          '      fi',
          '    fi',
          '  else',
          '    FAIL_XR=0',
          '  fi',
          'done',
          'WDEOF',
          'chmod +x /usr/local/bin/ac-warp-watchdog.sh',
          'cat > /etc/systemd/system/ac-warp-watchdog.service << \'WDSVC\'',
          '[Unit]\nDescription=AetherCore WARP Watchdog\nAfter=network.target',
          '[Service]\nType=simple\nExecStart=/usr/local/bin/ac-warp-watchdog.sh\nRestart=always\nRestartSec=5',
          '[Install]\nWantedBy=multi-user.target',
          'WDSVC',
          'start_service ac-warp-watchdog',
          ''
        ]);
      } else {
        lines.push('systemctl disable --now ac-warp-watchdog 2>/dev/null || true; rm -f /etc/systemd/system/ac-warp-watchdog.service /usr/local/bin/ac-warp-watchdog.sh', '');
      }
      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
