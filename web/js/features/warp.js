/* ======================================================
   AetherCore — Native WireGuard WARP & Split Routing
   Zero warp-svc daemon: runs natively inside Sing-box & Xray
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.features = AC.features || {};

  var AI_DOMAINS = [
    'openai.com', 'chatgpt.com', 'oaistatic.com', 'oaiusercontent.com', 'auth0.com',
    'anthropic.com', 'claude.ai', 'gemini.google.com', 'generativelanguage.googleapis.com',
    'aistudio.google.com', 'bard.google.com', 'perplexity.ai', 'copilot.microsoft.com',
    'x.ai', 'grok.com', 'cursor.com', 'cursor.sh', 'groq.com', 'meta.ai'
  ];

  var STREAM_DOMAINS = [
    'netflix.com', 'netflix.net', 'nflxvideo.net', 'nflximg.net', 'nflxext.com', 'nflxso.net',
    'disneyplus.com', 'dssott.com', 'bamgrid.com', 'youtube.com', 'googlevideo.com',
    'ytimg.com', 'youtu.be', 'hulu.com', 'max.com', 'hbomax.com', 'primevideo.com',
    'twitch.tv', 'bahamut.com.tw', 'gamer.com.tw', 'dmm.co.jp', 'abema.tv'
  ];

  var EXTRA_GROUPS = {
    extraGoogle: ['google.com', 'googleapis.com', 'gstatic.com', 'scholar.google.com'],
    extraTiktok: ['tiktok.com', 'tiktokv.com', 'tiktokcdn.com', 'byteoversea.com', 'musical.ly'],
    extraSpotify: ['spotify.com', 'scdn.co', 'spotifycdn.com']
  };

  AC.features.warp = {
    collectDomains: function(warpCfg) {
      var list = [];
      if (warpCfg.mode === 'ai_stream') list = list.concat(AI_DOMAINS, STREAM_DOMAINS);
      else if (warpCfg.mode === 'ai_only') list = list.concat(AI_DOMAINS);
      Object.keys(EXTRA_GROUPS).forEach(function(k) {
        if (warpCfg[k]) list = list.concat(EXTRA_GROUPS[k]);
      });
      if (warpCfg.customDomains) {
        warpCfg.customDomains.split(/[\s,]+/).forEach(function(d) {
          var clean = d.trim().replace(/^\.+/, '');
          if (clean) list.push(clean);
        });
      }
      var seen = {};
      return list.filter(function(d) {
        if (seen[d]) return false;
        seen[d] = true;
        return true;
      });
    },

    buildXrayParts: function(state) {
      var warp = state.features.warp;
      if (!warp.enabled) {
        return {
          outbounds: [{ tag: 'direct', protocol: 'freedom' }, { tag: 'block', protocol: 'blackhole' }],
          routing: { domainStrategy: 'AsIs', rules: [{ type: 'field', ip: ['geoip:private'], outboundTag: 'block' }] }
        };
      }
      var ep = warp.endpoint || 'engage.cloudflareclient.com:2408';
      var warpOut = {
        tag: 'warp', protocol: 'wireguard',
        settings: {
          secretKey: '__WARP_PRIV__',
          address: ['__WARP_ADDR4__/32', '__WARP_ADDR6__/128'],
          peers: [{ publicKey: 'bmXOC+F1FxEMF9dyiK2H5/1SUtzH0JuVo51h2wPfgyo=', endpoint: ep }],
          reserved: '__WARP_RESERVED__',
          mtu: 1280
        }
      };
      var rules = [{ type: 'field', ip: ['geoip:private'], outboundTag: 'block' }];
      var domains = AC.features.warp.collectDomains(warp);
      if (domains.length > 0 && warp.mode !== 'all' && warp.mode !== 'ipv4_warp' && warp.mode !== 'ipv6_warp') {
        rules.push({ type: 'field', domain: domains.map(function(d) { return 'domain:' + d; }), outboundTag: 'warp' });
      }
      if (warp.mode === 'ipv4_warp') rules.push({ type: 'field', ip: ['0.0.0.0/0'], outboundTag: 'warp' });
      else if (warp.mode === 'ipv6_warp') rules.push({ type: 'field', ip: ['::/0'], outboundTag: 'warp' });
      else if (warp.mode === 'all') rules.push({ type: 'field', network: 'tcp,udp', outboundTag: 'warp' });

      return {
        outbounds: [{ tag: 'direct', protocol: 'freedom' }, warpOut, { tag: 'block', protocol: 'blackhole' }],
        routing: { domainStrategy: 'IPIfNonMatch', rules: rules }
      };
    },

    buildSingboxParts: function(state) {
      var warp = state.features.warp;
      if (!warp.enabled) {
        return {
          endpoints: [],
          outbounds: [{ type: 'direct', tag: 'direct' }],
          route: { rules: [{ ip_is_private: true, action: 'reject' }], final: 'direct' }
        };
      }
      var epRaw = warp.endpoint || 'engage.cloudflareclient.com:2408';
      var lastColon = epRaw.lastIndexOf(':');
      var epHost = lastColon > 0 ? epRaw.slice(0, lastColon).replace(/^\[|\]$/g, '') : 'engage.cloudflareclient.com';
      var epPort = lastColon > 0 ? (parseInt(epRaw.slice(lastColon + 1), 10) || 2408) : 2408;

      var warpEndpoint = {
        type: 'wireguard', tag: 'warp-out',
        address: ['__WARP_ADDR4__/32', '__WARP_ADDR6__/128'],
        private_key: '__WARP_PRIV__',
        peers: [{
          address: epHost, port: epPort,
          public_key: 'bmXOC+F1FxEMF9dyiK2H5/1SUtzH0JuVo51h2wPfgyo=',
          allowed_ips: ['0.0.0.0/0', '::/0'],
          reserved: '__WARP_RESERVED__'
        }],
        mtu: 1280
      };

      var rules = [{ ip_is_private: true, action: 'reject' }];
      var domains = AC.features.warp.collectDomains(warp);
      if (domains.length > 0 && warp.mode !== 'all' && warp.mode !== 'ipv4_warp' && warp.mode !== 'ipv6_warp') {
        rules.push({ domain_suffix: domains, outbound: 'warp-out' });
      }
      if (warp.mode === 'ipv4_warp') rules.push({ ip_cidr: ['0.0.0.0/0'], outbound: 'warp-out' });
      else if (warp.mode === 'ipv6_warp') rules.push({ ip_cidr: ['::/0'], outbound: 'warp-out' });

      return {
        endpoints: [warpEndpoint],
        outbounds: [{ type: 'direct', tag: 'direct' }],
        route: { rules: rules, final: warp.mode === 'all' ? 'warp-out' : 'direct' }
      };
    },

    generate: function(state) {
      if (!state.features.warp.enabled) return '';
      return [
        'setup_warp() {',
        '  log_step "获取 Cloudflare WARP 原生 WireGuard 凭据 (wgcf)"',
        '  if [ -f "${AC_DIR}/warp.json" ]; then',
        '    log_info "检测到已有 WARP 凭据，跳过重复注册"',
        '    return 0',
        '  fi',
        '  if ! command -v wgcf &>/dev/null; then',
        '    local ver',
        '    ver=$(curl -fsSL "https://api.github.com/repos/ViRb3/wgcf/releases/latest" | python3 -c "import sys,json;print(json.load(sys.stdin)[\'tag_name\'].lstrip(\'v\'))" 2>/dev/null || echo "2.2.25")',
        '    local wg_url="https://github.com/ViRb3/wgcf/releases/download/v${ver}/wgcf_${ver}_linux_${WG_ARCH}"',
        '    curl -fsSL -o /usr/local/bin/wgcf "$wg_url" || log_error "wgcf 下载失败"',
        '    chmod +x /usr/local/bin/wgcf',
        '  fi',
        '  mkdir -p /tmp/ac-wgcf',
        '  (cd /tmp/ac-wgcf && yes | wgcf register --accept-tos >/dev/null && wgcf generate >/dev/null) || log_error "WARP 注册失败，请稍后重试"',
        '  python3 - << \'PYWARP\'',
        'import re, json, base64',
        'prof = open("/tmp/ac-wgcf/wgcf-profile.conf").read()',
        'acct = open("/tmp/ac-wgcf/wgcf-account.toml").read()',
        'priv = re.search(r"PrivateKey\\s*=\\s*(\\S+)", prof).group(1)',
        'addrs = re.findall(r"Address\\s*=\\s*([^/\\s]+)", prof)',
        'addr4 = next((a for a in addrs if "." in a), "172.16.0.2")',
        'addr6 = next((a for a in addrs if ":" in a), "2606:4700:110::2")',
        'm = re.search(r"client_id\\s*=\\s*\'([^\']+)\'", acct)',
        'reserved = list(base64.b64decode(m.group(1)))[:3] if m else [0, 0, 0]',
        'json.dump({"priv": priv, "addr4": addr4, "addr6": addr6, "reserved": reserved}, open("/etc/aethercore/warp.json", "w"), indent=2)',
        'PYWARP',
        '  rm -rf /tmp/ac-wgcf',
        '  log_info "原生 WARP 凭据已保存至 /etc/aethercore/warp.json"',
        '}',
        'setup_warp',
        ''
      ].join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
