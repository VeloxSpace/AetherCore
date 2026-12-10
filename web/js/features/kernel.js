// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
/* ======================================================
   AetherCore — Kernel & System Environment Installer
   ====================================================== */
(function(root) {
  var AC = root.AetherCore = root.AetherCore || {};
  AC.features = AC.features || {};

  AC.features.kernel = {
    generate: function(state) {
      var needXray = state.selectedProtocols.some(function(id) {
        var p = AC.getProto(id); return p && p.core === 'xray';
      });
      var needSB = state.selectedProtocols.some(function(id) {
        var p = AC.getProto(id); return p && p.core === 'singbox';
      });

      var lines = [
        'detect_system() {',
        '  if command -v apt-get &>/dev/null; then PKG_I="apt-get install -y -qq"; PKG_U="apt-get update -qq"',
        '  elif command -v dnf &>/dev/null; then PKG_I="dnf install -y -q"; PKG_U="true"',
        '  elif command -v yum &>/dev/null; then PKG_I="yum install -y -q"; PKG_U="true"',
        '  elif command -v apk &>/dev/null; then log_error "当前版本仅支持 systemd，Alpine/OpenRC 暂不支持"',
        '  else log_error "不支持的包管理器"; fi',
        '  case "$(uname -m)" in',
        '    x86_64|amd64) XR_ARCH="64"; SB_ARCH="amd64"; CF_ARCH="amd64"; WG_ARCH="amd64" ;;',
        '    aarch64|arm64) XR_ARCH="arm64-v8a"; SB_ARCH="arm64"; CF_ARCH="arm64"; WG_ARCH="arm64" ;;',
        '    armv7l|armhf) XR_ARCH="arm32-v7a"; SB_ARCH="armv7"; CF_ARCH="arm"; WG_ARCH="armv7" ;;',
        '    *) log_error "不支持的架构: $(uname -m)" ;;',
        '  esac',
        '}',
        '',
        'detect_vps_ip() {',
        '  if [ -n "${VPS_IP:-}" ]; then return 0; fi',
        '  local ip4="" ip6=""',
        '  ip4=$(curl -s4 --max-time 6 https://api4.ipify.org 2>/dev/null || curl -s4 --max-time 6 https://ip.sb 2>/dev/null || true)',
        '  ip6=$(curl -s6 --max-time 6 https://api6.ipify.org 2>/dev/null || curl -s6 --max-time 6 https://ip.sb 2>/dev/null || true)',
        '  case "' + (state.ipMode || 'auto') + '" in',
        '    v4) VPS_IP="${ip4:-$ip6}" ;;',
        '    v6) VPS_IP="${ip6:-$ip4}" ;;',
        '    *)  VPS_IP="${ip4:-$ip6}" ;;',
        '  esac',
        '  [ -n "$VPS_IP" ] || log_error "无法自动探测 VPS 公网 IP，请在配置中手动填写"',
        '  log_info "VPS 公网 IP: $VPS_IP"',
        '}',
        ''
      ];

      if (needXray) {
        lines = lines.concat([
          'install_xray() {',
          '  log_step "安装 Xray-core"',
          '  install -d -m 700 /usr/local/share/aethercore',
          '  if { [ -e /usr/local/bin/xray ] || [ -d /usr/local/xray ]; } && [ ! -f /usr/local/share/aethercore/owns-xray ]; then log_error "检测到非 AetherCore 管理的 Xray，拒绝覆盖"; fi',
          '  local ver="' + (state.xrayVersion || 'latest') + '"',
          '  [[ "$ver" == latest || "$ver" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+([.-][A-Za-z0-9.-]+)?$ ]] || log_error "Xray 版本格式无效"',
          '  if [ "$ver" = "latest" ]; then',
          '    ver=$(curl -fsSL "https://api.github.com/repos/XTLS/Xray-core/releases/latest" | python3 -c "import sys,json;print(json.load(sys.stdin)[\'tag_name\'])" 2>/dev/null || true)',
          '    [ -n "$ver" ] || ver="v25.5.16"',
          '  fi',
          '  local url="https://github.com/XTLS/Xray-core/releases/download/${ver}/Xray-linux-${XR_ARCH}.zip"',
          '  curl -fsSL -o /tmp/ac-xray.zip "$url" || log_error "Xray 下载失败: $url"',
          '  mkdir -p /usr/local/xray /usr/local/share/xray',
          '  unzip -qo /tmp/ac-xray.zip -d /usr/local/xray/',
          '  chmod +x /usr/local/xray/xray',
          '  ln -sf /usr/local/xray/xray /usr/local/bin/xray',
          '  cp -f /usr/local/xray/*.dat /usr/local/share/xray/ 2>/dev/null || true',
          '  rm -f /tmp/ac-xray.zip',
          '  echo "$ver" > "${AC_DIR}/xray_version"',
          '  touch /usr/local/share/aethercore/owns-xray && chmod 600 /usr/local/share/aethercore/owns-xray',
          '  log_info "Xray ${ver} 安装成功"',
          '}',
          ''
        ]);
      }

      if (needSB) {
        lines = lines.concat([
          'install_singbox() {',
          '  log_step "安装 Sing-box"',
          '  install -d -m 700 /usr/local/share/aethercore',
          '  if [ -e /usr/local/bin/sing-box ] && [ ! -f /usr/local/share/aethercore/owns-singbox ]; then log_error "检测到非 AetherCore 管理的 Sing-box，拒绝覆盖"; fi',
          '  local ver="' + (state.singboxVersion || 'latest') + '"',
          '  [[ "$ver" == latest || "$ver" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+([.-][A-Za-z0-9.-]+)?$ ]] || log_error "Sing-box 版本格式无效"',
          '  if [ "$ver" = "latest" ]; then',
          '    ver=$(curl -fsSL "https://api.github.com/repos/SagerNet/sing-box/releases/latest" | python3 -c "import sys,json;print(json.load(sys.stdin)[\'tag_name\'].lstrip(\'v\'))" 2>/dev/null || true)',
          '    [ -n "$ver" ] || ver="1.11.4"',
          '  else',
          '    ver="${ver#v}"',
          '  fi',
          '  local pkg="sing-box-${ver}-linux-${SB_ARCH}"',
          '  local url="https://github.com/SagerNet/sing-box/releases/download/v${ver}/${pkg}.tar.gz"',
          '  curl -fsSL -o /tmp/ac-sb.tar.gz "$url" || log_error "Sing-box 下载失败: $url"',
          '  tar -xzf /tmp/ac-sb.tar.gz -C /tmp/',
          '  install -m 755 "/tmp/${pkg}/sing-box" /usr/local/bin/sing-box',
          '  rm -rf /tmp/ac-sb.tar.gz "/tmp/${pkg}"',
          '  echo "v${ver}" > "${AC_DIR}/singbox_version"',
          '  touch /usr/local/share/aethercore/owns-singbox && chmod 600 /usr/local/share/aethercore/owns-singbox',
          '  log_info "Sing-box v${ver} 安装成功"',
          '}',
          ''
        ]);
      }

      return lines.join('\n');
    }
  };
})(typeof window !== 'undefined' ? window : global);
