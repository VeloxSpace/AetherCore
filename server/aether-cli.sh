#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 VeloxSpace
# ==============================================================
# AetherCore — 统一运维 CLI (/usr/local/bin/aether)
# ==============================================================
set -euo pipefail

AC_DIR="/etc/aethercore"
AC_HOME="/opt/aethercore"

show_status() {
  echo "=== AetherCore 服务状态 ==="
  for svc in ac-xray ac-singbox ac-argo ac-sub ac-warp-watchdog; do
    if systemctl list-unit-files 2>/dev/null | grep -q "^${svc}.service"; then
      printf "  %-17s : %s\n" "$svc" "$(systemctl is-active "$svc" 2>/dev/null || echo inactive)"
    fi
  done
  [ -f "${AC_DIR}/xray_version" ] && echo "  Xray 版本         : $(cat "${AC_DIR}/xray_version")"
  [ -f "${AC_DIR}/singbox_version" ] && echo "  Sing-box 版本     : $(cat "${AC_DIR}/singbox_version")"
  if [ -f "${AC_DIR}/warp.json" ]; then
    local wip; wip=$(timeout 4 curl -4 -s --max-time 3 -x socks5h://127.0.0.1:40000 https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null | awk -F= '/^ip=/{print $2}' || true)
    echo "  原生 WARP 出口    : ${wip:-已配置 (127.0.0.1:40000 探针待检)}"
  fi
}

show_sub() {
  [ -f "${AC_DIR}/state.json" ] || { echo "未找到 state.json"; exit 1; }
  local host scheme tok port
  # Host: cert domain when one exists, else the real VPS IP. Scheme:
  # HTTPS only for a CA-issued certificate (cert_domain file exists).
  # Self-signed deployments serve the subscription over plain HTTP:
  # the cert is not trusted by any client and the URL is fetched by
  # IP, so HTTPS always fails the hostname check in Throne / SFW /
  # Clash, which offer no "allow insecure certificate" switch for
  # subscription fetching.
  host=$(cat "${AC_DIR}/cert_domain" 2>/dev/null || curl -s4 --max-time 4 https://api4.ipify.org 2>/dev/null || echo "YOUR_VPS_IP")
  if [ -f "${AC_DIR}/cert_domain" ] && [ -f "${AC_DIR}/certs/cert.pem" ] && [ -f "${AC_DIR}/certs/key.pem" ]; then scheme="https"; else scheme="http"; fi
  tok=$(python3 -c "import json;print(json.load(open('/etc/aethercore/state.json'))['sub']['token'])" 2>/dev/null || echo "")
  port=$(python3 -c "import json;print(json.load(open('/etc/aethercore/state.json'))['sub']['port'])" 2>/dev/null || echo "25500")
  if [ -z "$tok" ]; then echo "[ERR] 订阅 Token 缺失, 请执行 aether sub-reset 重新生成"; exit 1; fi
  echo "Base64 订阅 : ${scheme}://${host}:${port}/${tok}/base64"
  echo "Clash Meta  : ${scheme}://${host}:${port}/${tok}/clash.yaml"
  echo "Sing-box    : ${scheme}://${host}:${port}/${tok}/singbox.json"
  if [ "$scheme" = "http" ]; then
    echo "提示: 自签证书订阅走 HTTP，客户端可直接拉取，无需允许不安全证书"
  fi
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
    mkdir -p /tmp/ac-xr-test && unzip -qo /tmp/ac-xray.zip -d /tmp/ac-xr-test/ && chmod +x /tmp/ac-xr-test/xray
    if /tmp/ac-xr-test/xray run -test -c "${AC_DIR}/xray.json" >/dev/null 2>&1; then
      mv -f /tmp/ac-xr-test/* /usr/local/xray/
      echo "$ver" > "${AC_DIR}/xray_version"
      systemctl restart ac-xray
      echo "[OK] Xray 预检通过并无损升级至 ${ver}"
    else
      echo "[ERR] 新版 Xray ${ver} 与现有 xray.json 不兼容，已熔断保留旧内核！"
    fi
    rm -rf /tmp/ac-xray.zip /tmp/ac-xr-test
  fi
  if [[ "$target" == "all" || "$target" == "singbox" ]] && [ -x /usr/local/bin/sing-box ]; then
    local ver pkg
    ver=$(curl -fsSL "https://api.github.com/repos/SagerNet/sing-box/releases/latest" | python3 -c "import sys,json;print(json.load(sys.stdin)['tag_name'].lstrip('v'))")
    pkg="sing-box-${ver}-linux-${arch_sb}"
    curl -fsSL -o /tmp/ac-sb.tar.gz "https://github.com/SagerNet/sing-box/releases/download/v${ver}/${pkg}.tar.gz"
    tar -xzf /tmp/ac-sb.tar.gz -C /tmp/
    chmod +x "/tmp/${pkg}/sing-box"
    if "/tmp/${pkg}/sing-box" check -c "${AC_DIR}/sing-box.json" >/dev/null 2>&1; then
      install -m 755 "/tmp/${pkg}/sing-box" /usr/local/bin/sing-box
      echo "v${ver}" > "${AC_DIR}/singbox_version"
      systemctl restart ac-singbox
      echo "[OK] Sing-box 预检通过并无损升级至 v${ver}"
    else
      echo "[ERR] 新版 Sing-box v${ver} 存在破坏性变更，已熔断保留旧内核！"
    fi
    rm -rf /tmp/ac-sb.tar.gz "/tmp/${pkg}"
  fi
}

cmd="${1:-menu}"
case "$cmd" in
  status)  show_status ;;
  nodes)   cat "${AC_DIR}/nodes.txt" ;;
  sub)     show_sub ;;
  sub-reset)
    ntok=$(openssl rand -hex 16)
    python3 -c "import json,os;p='/etc/aethercore/state.json';d=json.load(open(p));d['sub']['token']='$ntok';t=p+'.tmp.'+str(os.getpid());json.dump(d,open(t,'w'),indent=2);os.replace(t,p)"
    systemctl restart ac-sub 2>/dev/null || true
    sleep 1
    systemctl is-active ac-sub >/dev/null 2>&1 || echo "[WARN] ac-sub 未运行, 订阅链接可能暂时失效, 请检查 systemctl status ac-sub"
    show_sub ;;
  argo)
    if [ "${2:-}" = "off" ]; then
      python3 "${AC_HOME}/server/apply_cfg.py" --toggle-argo off
    else
      cat "${AC_DIR}/argo_domain" 2>/dev/null || echo "未启用 Argo"
    fi ;;
  warp)
    mode="${2:-}"
    [ -n "$mode" ] || { echo "用法: aether warp <selective|ipv4_warp|ipv6_warp|all|off>"; exit 1; }
    python3 "${AC_HOME}/server/apply_cfg.py" --switch-warp "$mode" ;;
  upgrade) upgrade_cores "${2:-all}" ;;
  restart) systemctl restart ac-xray ac-singbox ac-argo ac-sub ac-warp-watchdog 2>/dev/null || true; echo "[OK] 服务已重启" ;;
  del|uninstall)
    for s in ac-xray ac-singbox ac-argo ac-sub ac-warp-watchdog; do
      systemctl disable --now "$s" 2>/dev/null || true
      rm -f "/etc/systemd/system/${s}.service"
    done
    systemctl daemon-reload
    old_hops=$(cat "${AC_DIR}/hop_ports.txt" 2>/dev/null || true)
    for ipt in iptables ip6tables; do
      command -v "$ipt" &>/dev/null || continue
      fail=0
      while true; do
        rn=$("$ipt" -t nat -nL PREROUTING --line-numbers 2>/dev/null | grep -E "aethercore-hop" | awk 'NR==1{print $1}' || true)
        [ -n "$rn" ] || break
        "$ipt" -t nat -D PREROUTING "$rn" 2>/dev/null || { fail=$((fail+1)); [ $fail -gt 10 ] && break; }
      done
      for op in $old_hops; do
        fail=0
        while true; do
          rn=$("$ipt" -t nat -nL PREROUTING --line-numbers 2>/dev/null | grep -E "to:.*:${op}\b" | awk 'NR==1{print $1}' || true)
          [ -n "$rn" ] || break
          "$ipt" -t nat -D PREROUTING "$rn" 2>/dev/null || { fail=$((fail+1)); [ $fail -gt 10 ] && break; }
        done
      done
    done
    command -v netfilter-persistent &>/dev/null && netfilter-persistent save >/dev/null 2>&1 || true
    if [ -f "${AC_DIR}/opened_ports.txt" ]; then
      while read -r op_spec; do
        [ -n "$op_spec" ] || continue
        ufw delete allow "$op_spec" >/dev/null 2>&1 || true
        firewall-cmd --permanent --remove-port="$op_spec" >/dev/null 2>&1 || true
      done < "${AC_DIR}/opened_ports.txt"
      ufw reload 2>/dev/null || firewall-cmd --reload 2>/dev/null || true
    fi
    rm -rf /etc/aethercore /opt/aethercore /usr/local/xray /usr/local/bin/sing-box /usr/local/bin/xray /usr/local/bin/aether /usr/local/bin/ac-warp-watchdog.sh /usr/local/bin/ac-argo-sync.sh /var/log/aethercore
    echo "[OK] AetherCore 已完整卸载（服务、DNAT 跳跃与放行端口均已清理）" ;;
  *)
    echo "======================================="
    echo "  AetherCore 命令行运维工具 (aether)"
    echo "======================================="
    echo "  aether status          查看状态、版本与 WARP 探针 IP"
    echo "  aether nodes           输出全部节点链接"
    echo "  aether sub             查看 HTTP/HTTPS 订阅链接"
    echo "  aether sub-reset       重置订阅 Token（防泄露）"
    echo "  aether warp <mode>     热切换原生 WARP 分流"
    echo "                         (selective|ipv4_warp|ipv6_warp|all|off)"
    echo "  aether argo [off]      查看 Argo 域名或关闭隧道（自动恢复 TLS）"
    echo "  aether upgrade [core]  预检兼容后无损升级 Xray / Sing-box"
    echo "  aether restart         重启全部服务"
    echo "  aether del             彻底卸载" ;;
esac
