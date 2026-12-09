#!/usr/bin/env bash
# ==============================================================
# AetherCore — 统一运维 CLI (/usr/local/bin/aether)
# ==============================================================
set -euo pipefail

AC_DIR="/etc/aethercore"
AC_HOME="/opt/aethercore"

show_status() {
  echo "=== AetherCore 服务状态 ==="
  for svc in ac-xray ac-singbox ac-argo ac-sub; do
    if systemctl list-unit-files 2>/dev/null | grep -q "^${svc}.service"; then
      printf "  %-12s : %s\n" "$svc" "$(systemctl is-active "$svc" 2>/dev/null || echo inactive)"
    fi
  done
  [ -f "${AC_DIR}/xray_version" ] && echo "  Xray 版本    : $(cat "${AC_DIR}/xray_version")"
  [ -f "${AC_DIR}/singbox_version" ] && echo "  Sing-box 版本: $(cat "${AC_DIR}/singbox_version")"
  [ -f "${AC_DIR}/warp.json" ] && echo "  原生 WARP    : 已配置 (零后台守护进程)"
}

show_sub() {
  [ -f "${AC_DIR}/state.json" ] || { echo "未找到 state.json"; exit 1; }
  local ip tok port
  ip=$(curl -s4 --max-time 4 https://api4.ipify.org 2>/dev/null || echo "YOUR_VPS_IP")
  tok=$(python3 -c "import json;print(json.load(open('/etc/aethercore/state.json'))['sub']['token'])")
  port=$(python3 -c "import json;print(json.load(open('/etc/aethercore/state.json'))['sub']['port'])")
  echo "Base64 订阅 : http://${ip}:${port}/${tok}/base64"
  echo "Clash Meta  : http://${ip}:${port}/${tok}/clash.yaml"
  echo "Sing-box    : http://${ip}:${port}/${tok}/singbox.json"
}

upgrade_cores() {
  local target="${1:-all}"
  local arch_xr="64" arch_sb="amd64"
  case "$(uname -m)" in
    aarch64|arm64) arch_xr="arm64-v8a"; arch_sb="arm64" ;;
    armv7l|armhf)  arch_xr="arm32-v7a"; arch_sb="armv7" ;;
  esac
  if [[ "$target" == "all" || "$target" == "xray" ]] && [ -x /usr/local/bin/xray ]; then
    local ver
    ver=$(curl -fsSL "https://api.github.com/repos/XTLS/Xray-core/releases/latest" | python3 -c "import sys,json;print(json.load(sys.stdin)['tag_name'])")
    curl -fsSL -o /tmp/ac-xray.zip "https://github.com/XTLS/Xray-core/releases/download/${ver}/Xray-linux-${arch_xr}.zip"
    unzip -qo /tmp/ac-xray.zip -d /usr/local/xray/
    chmod +x /usr/local/xray/xray
    rm -f /tmp/ac-xray.zip
    echo "$ver" > "${AC_DIR}/xray_version"
    xray run -test -c "${AC_DIR}/xray.json" >/dev/null
    systemctl restart ac-xray
    echo "[OK] Xray 已无损升级至 ${ver}"
  fi
  if [[ "$target" == "all" || "$target" == "singbox" ]] && [ -x /usr/local/bin/sing-box ]; then
    local ver pkg
    ver=$(curl -fsSL "https://api.github.com/repos/SagerNet/sing-box/releases/latest" | python3 -c "import sys,json;print(json.load(sys.stdin)['tag_name'].lstrip('v'))")
    pkg="sing-box-${ver}-linux-${arch_sb}"
    curl -fsSL -o /tmp/ac-sb.tar.gz "https://github.com/SagerNet/sing-box/releases/download/v${ver}/${pkg}.tar.gz"
    tar -xzf /tmp/ac-sb.tar.gz -C /tmp/
    install -m 755 "/tmp/${pkg}/sing-box" /usr/local/bin/sing-box
    rm -rf /tmp/ac-sb.tar.gz "/tmp/${pkg}"
    echo "v${ver}" > "${AC_DIR}/singbox_version"
    sing-box check -c "${AC_DIR}/sing-box.json"
    systemctl restart ac-singbox
    echo "[OK] Sing-box 已无损升级至 v${ver}"
  fi
}

cmd="${1:-menu}"
case "$cmd" in
  status)  show_status ;;
  nodes)   cat "${AC_DIR}/nodes.txt" ;;
  sub)     show_sub ;;
  argo)    cat "${AC_DIR}/argo_domain" 2>/dev/null || echo "未启用 Argo" ;;
  warp)
    mode="${2:-}"
    [ -n "$mode" ] || { echo "用法: aether warp <ai_stream|ai_only|ipv4_warp|ipv6_warp|all|off>"; exit 1; }
    python3 "${AC_HOME}/server/apply_cfg.py" --switch-warp "$mode" ;;
  upgrade) upgrade_cores "${2:-all}" ;;
  restart) systemctl restart ac-xray ac-singbox ac-argo ac-sub 2>/dev/null || true; echo "[OK] 服务已重启" ;;
  del|uninstall)
    for s in ac-xray ac-singbox ac-argo ac-sub; do
      systemctl disable --now "$s" 2>/dev/null || true
      rm -f "/etc/systemd/system/${s}.service"
    done
    systemctl daemon-reload
    rm -rf /etc/aethercore /opt/aethercore /usr/local/xray /usr/local/bin/sing-box /usr/local/bin/xray /usr/local/bin/aether /var/log/aethercore
    echo "[OK] AetherCore 已完整卸载" ;;
  *)
    echo "======================================="
    echo "  AetherCore 命令行运维工具 (aether)"
    echo "======================================="
    echo "  aether status          查看运行状态与版本"
    echo "  aether nodes           输出全部节点链接"
    echo "  aether sub             查看订阅链接"
    echo "  aether warp <mode>     热切换原生 WARP 分流"
    echo "                         (ai_stream|ai_only|ipv4_warp|ipv6_warp|all|off)"
    echo "  aether argo            查看 Argo 域名"
    echo "  aether upgrade [core]  无损升级 Xray / Sing-box"
    echo "  aether restart         重启全部服务"
    echo "  aether del             彻底卸载" ;;
esac
