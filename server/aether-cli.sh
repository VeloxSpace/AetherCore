#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 VeloxSpace
# ==============================================================
# AetherCore — 统一运维 CLI (/usr/local/bin/aether)
# ==============================================================
set -euo pipefail
umask 077

AC_DIR="/etc/aethercore"
AC_HOME="/opt/aethercore"

# Unit existence without a pipe. `list-unit-files | grep -q` under
# pipefail randomly reports failure: grep exits on first match,
# systemctl takes SIGPIPE, and the pipeline status flips — services
# were silently skipped in status/restart (VPS-proven 2026-12-15).
unit_exists() {
  local load_state
  load_state=$(systemctl show -p LoadState --value "$1" 2>/dev/null) || return 1
  [ -n "$load_state" ] && [ "$load_state" != "not-found" ]
}

show_status() {
  echo "=== AetherCore 服务状态 ==="
  for svc in ac-xray ac-singbox ac-argo ac-sub ac-warp-watchdog; do
    if unit_exists "$svc"; then
      printf "  %-17s : %s\n" "$svc" "$(systemctl is-active "$svc" 2>/dev/null || echo inactive)"
    fi
  done
  [ -f "${AC_DIR}/xray_version" ] && echo "  Xray 版本         : $(cat "${AC_DIR}/xray_version")"
  [ -f "${AC_DIR}/singbox_version" ] && echo "  Sing-box 版本     : $(cat "${AC_DIR}/singbox_version")"
  local warp_state="none"
  if [ -f "${AC_DIR}/state.json" ]; then
    warp_state=$(python3 -c "import json; w=json.load(open('/etc/aethercore/state.json')).get('warp',{}); print(w.get('mode','selective') if w.get('enabled') else 'off')" 2>/dev/null || echo "none")
  fi
  if [ "$warp_state" = "off" ]; then
    echo "  原生 WARP 出口    : 已关闭 (off)"
  elif [ "$warp_state" != "none" ] && { [ -f "${AC_DIR}/warp.json" ] || [ -f "${AC_DIR}/warp_sb.json" ] || [ -f "${AC_DIR}/warp_xr.json" ]; }; then
    echo "  原生 WARP 模式    : ${warp_state}"
    # Probe only cores that actually have their own credential (legacy
    # single warp.json counts for either core). An absent core must not
    # show a misleading 待检 line (Xray-only / sing-box-only deploys).
    if systemctl is-active --quiet ac-singbox 2>/dev/null && { [ -f "${AC_DIR}/warp_sb.json" ] || { [ -f "${AC_DIR}/warp.json" ] && [ ! -f "${AC_DIR}/warp_xr.json" ]; }; }; then
      local wip_sb; wip_sb=$(timeout 4 curl -4 -s --max-time 3 -x "socks5h://127.0.0.1:40000" https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null | awk -F= '/^ip=/{print $2}' || true)
      echo "  WARP (Sing-box)   : ${wip_sb:-待检 (127.0.0.1:40000)}"
    fi
    if systemctl is-active --quiet ac-xray 2>/dev/null && { [ -f "${AC_DIR}/warp_xr.json" ] || { [ -f "${AC_DIR}/warp.json" ] && [ ! -f "${AC_DIR}/warp_sb.json" ]; }; }; then
      local wip_xr; wip_xr=$(timeout 4 curl -4 -s --max-time 3 -x "socks5h://127.0.0.1:40001" https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null | awk -F= '/^ip=/{print $2}' || true)
      echo "  WARP (Xray)       : ${wip_xr:-待检 (127.0.0.1:40001)}"
    fi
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
  host=$(cat "${AC_DIR}/cert_domain" 2>/dev/null || cat "${AC_DIR}/vps_ip" 2>/dev/null || curl -s4 --max-time 4 https://api4.ipify.org 2>/dev/null || curl -s6 --max-time 4 https://api6.ipify.org 2>/dev/null || echo "YOUR_VPS_IP")
  if [[ "$host" == *:* && "$host" != \[*\] ]]; then host="[$host]"; fi
  if [ -f "${AC_DIR}/cert_domain" ] && [ -f "${AC_DIR}/certs/cert.pem" ] && [ -f "${AC_DIR}/certs/key.pem" ]; then scheme="https"; else scheme="http"; fi
  tok=$(python3 -c "import json;print(json.load(open('/etc/aethercore/state.json'))['sub']['token'])" 2>/dev/null || echo "")
  port=$(python3 -c "import json;print(json.load(open('/etc/aethercore/state.json'))['sub']['port'])" 2>/dev/null || echo "25500")
  if [ -z "$tok" ]; then echo "[ERR] 订阅 Token 缺失, 请执行 aether sub-reset 重新生成"; exit 1; fi
  echo "Base64 订阅 : ${scheme}://${host}:${port}/${tok}/base64"
  echo "Clash Meta / Mihomo : ${scheme}://${host}:${port}/${tok}/clash.yaml"
  echo "Sing-box    : ${scheme}://${host}:${port}/${tok}/singbox.json"
  if [ "$scheme" = "http" ]; then
    echo "提示: 自签证书订阅走 HTTP，客户端可直接拉取，无需允许不安全证书"
  fi
}

show_cmd() {
  if [ -f "${AC_DIR}/last_command.txt" ]; then
    cat "${AC_DIR}/last_command.txt"
  else
    echo "未找到上次部署命令: 本次部署前的版本不会保存, 请在跑部署的那个终端里翻找"
    echo "  history | grep AC_CFG | grep -v grep | tail -1"
    exit 1
  fi
}


# aether update: ONE command, program + cores (the vx one-click update
# model). First upgrades the PROGRAM (CLI + server + JS generators)
# from the pinned repo ref, then reuses the existing kernel upgrade
# (`upgrade_cores all`) to bring Xray / sing-box to latest — no second
# upgrade routine, no later rework to merge the two. Keeps everything
# that makes this node *this* node: certificates, node configs,
# subscription token, Argo tunnel, WARP state. Never re-issues
# certificates, never resets the token, never re-runs the deploy
# script. Contrast with `aether upgrade`, which only swaps the
# Xray / sing-box binaries. Local-ZIP installs have no remote to pull
# from: re-run the ZIP install.sh, or set AC_FORCE_REMOTE=1 AC_REF=<ref>.
update_program() {
  [ -f "${AC_DIR}/state.json" ] || { echo "[ERR] 未找到 state.json，请先部署一次再更新程序"; return 1; }
  local repo ref mode stored_repo stored_ref
  mode=$(cat "${AC_DIR}/source_mode" 2>/dev/null || echo "")
  stored_repo=$(cat "${AC_DIR}/source_repo" 2>/dev/null || echo "")
  stored_ref=$(cat "${AC_DIR}/source_ref" 2>/dev/null || echo "")
  if [ "$mode" = "local" ] && [ "${AC_FORCE_REMOTE:-}" != "1" ]; then
    echo "[ERR] 当前是本地 ZIP 安装，没有可拉取的远程程序源；请重新运行 ZIP 包里的 install.sh，或用 AC_FORCE_REMOTE=1 AC_REF=<ref> aether update 切换到远程源"
    return 1
  fi
  repo="${AC_REPO:-${stored_repo:-VeloxSpace/AetherCore}}"
  ref="${AC_REF:-${stored_ref:-main}}"
  [[ "$repo" =~ ^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$ ]] || { echo "[ERR] AC_REPO 格式无效"; return 1; }
  [[ "$ref" =~ ^[A-Za-z0-9._/-]{1,128}$ && "$ref" != *..* ]] || { echo "[ERR] AC_REF 格式无效"; return 1; }
  local work backup ts
  ts=$(date +%Y%m%d-%H%M%S)
  work=$(mktemp -d /tmp/ac-update.XXXXXX)
  backup="${AC_DIR}/backups/update-${ts}"
  install -d -m 700 "${AC_DIR}/backups" "$backup"
  # Backup first: program files to be replaced + the state they must never
  # touch (certs, token, configs) so a failed update can be rolled back.
  cp -a /usr/local/bin/aether "$backup/aether-cli.sh" 2>/dev/null || true
  cp -a "${AC_HOME}/server/apply_cfg.py" "$backup/apply_cfg.py" 2>/dev/null || true
  cp -a "${AC_HOME}/web/js" "$backup/web-js" 2>/dev/null || true
  cp -a "${AC_DIR}/state.json" "${AC_DIR}/raw_cfg.json" "$backup/" 2>/dev/null || true
  [ -d "${AC_DIR}/certs" ] && cp -a "${AC_DIR}/certs" "$backup/certs" 2>/dev/null || true
  local js_files="state.js utils.js validator.js protocols/registry.js protocols/xray/reality.js protocols/xray/cdn.js protocols/xray/classic.js protocols/singbox/quic.js protocols/singbox/reality-tls.js protocols/singbox/edge.js features/kernel.js features/cert.js features/warp.js features/argo.js features/port-hop.js generators/cmdline.js generators/node-links.js generators/clash.js generators/singbox-sub.js generators/aggregate.js generators/sub-server.js generators/bash.js"
  local raw="https://raw.githubusercontent.com/${repo}/${ref}"
  local f ok=1
  if ! curl -fsSL -o "$work/aether-cli.sh" "${raw}/server/aether-cli.sh" || ! curl -fsSL -o "$work/apply_cfg.py" "${raw}/server/apply_cfg.py"; then
    echo "[ERR] 下载程序失败（${repo}@${ref}），已保留旧程序"; rm -rf "$work"; return 1
  fi
  for f in $js_files; do
    mkdir -p "$work/js/$(dirname "$f")"
    curl -fsSL -o "$work/js/$f" "${raw}/web/js/$f" || ok=0
  done
  if [ "$ok" -ne 1 ]; then echo "[ERR] 下载生成器失败，已保留旧程序"; rm -rf "$work"; return 1; fi
  # Validate the staged program before anything on disk is touched.
  if ! bash -n "$work/aether-cli.sh" || ! python3 -m py_compile "$work/apply_cfg.py"; then
    echo "[ERR] 新程序语法校验失败，已保留旧程序"; rm -rf "$work"; return 1
  fi
  if command -v node >/dev/null 2>&1; then
    for f in $js_files; do node --check "$work/js/$f" >/dev/null 2>&1 || { echo "[ERR] 生成器 $f 语法校验失败，已保留旧程序"; rm -rf "$work"; return 1; }; done
  fi
  # Install, then health-check; any failure rolls back to the backup.
  if ! install -m 755 "$work/aether-cli.sh" /usr/local/bin/aether || ! install -m 755 "$work/apply_cfg.py" "${AC_HOME}/server/apply_cfg.py"; then
    echo "[ERR] 安装新程序失败，正在回滚"; cp -a "$backup/aether-cli.sh" /usr/local/bin/aether 2>/dev/null || true; cp -a "$backup/apply_cfg.py" "${AC_HOME}/server/apply_cfg.py" 2>/dev/null || true; rm -rf "$work"; return 1
  fi
  for f in $js_files; do
    mkdir -p "${AC_HOME}/web/js/$(dirname "$f")"
    cp -a "$work/js/$f" "${AC_HOME}/web/js/$f" || { echo "[ERR] 安装生成器失败，正在回滚"; cp -a "$backup/aether-cli.sh" /usr/local/bin/aether 2>/dev/null || true; cp -a "$backup/apply_cfg.py" "${AC_HOME}/server/apply_cfg.py" 2>/dev/null || true; rm -rf "${AC_HOME}/web/js"; cp -a "$backup/web-js" "${AC_HOME}/web/js" 2>/dev/null || true; rm -rf "$work"; return 1; }
  done
  printf '%s\n' "remote" > "${AC_DIR}/source_mode"; printf '%s\n' "$repo" > "${AC_DIR}/source_repo"; printf '%s\n' "$ref" > "${AC_DIR}/source_ref"
  chmod 600 "${AC_DIR}/source_mode" "${AC_DIR}/source_repo" "${AC_DIR}/source_ref" 2>/dev/null || true
  rm -rf "$work"
  # Health check: the new CLI must run, and every service that was up must
  # still be up. Configs, certs, token, Argo and WARP were never touched,
  # so no service restart is needed for the update itself.
  if ! bash /usr/local/bin/aether status >/dev/null 2>&1; then
    echo "[ERR] 新程序自检失败，正在回滚"; cp -a "$backup/aether-cli.sh" /usr/local/bin/aether 2>/dev/null || true; cp -a "$backup/apply_cfg.py" "${AC_HOME}/server/apply_cfg.py" 2>/dev/null || true; rm -rf "${AC_HOME}/web/js"; cp -a "$backup/web-js" "${AC_HOME}/web/js" 2>/dev/null || true; return 1
  fi
  local failed=0 s
  for s in ac-xray ac-singbox ac-argo ac-sub ac-warp-watchdog; do
    unit_exists "$s" || continue
    systemctl is-active --quiet "$s" || { echo "[WARN] $s 更新后未运行，请检查 systemctl status $s"; failed=1; }
  done
  if [ "$failed" -ne 0 ]; then
    echo "[ERR] 程序更新后服务自检未通过，不继续升级内核"; return 1
  fi
  # Step 2 — cores, in the same command. Reuse upgrade_cores(): it
  # downloads to a temp dir, pre-checks the new binary against the
  # current config, backs up the old binary, swaps, restarts and
  # health-checks, and rolls back the kernels itself on failure.
  # Program stays updated even if the kernel step fails (the program
  # is a valid new version); the old kernels are already restored by
  # upgrade_cores, so just report and exit non-zero.
  if ! upgrade_cores all; then
    echo "[WARN] 程序已更新至 ${repo}@${ref}，但内核升级失败，旧内核已回滚；可稍后单独跑 aether upgrade 重试"
    return 1
  fi
  echo "[OK] 程序与内核已更新至 ${repo}@${ref}（备份：${backup}）"
  echo "证书、节点配置、订阅 Token、Argo、WARP 均未动；下次部署即用新版生成器"
}

upgrade_cores() {
  local target="${1:-all}" arch_xr="64" arch_sb="amd64" work backup
  [[ "$target" == all || "$target" == xray || "$target" == singbox ]] || { echo "[ERR] 用法: aether upgrade [all|xray|singbox]"; return 2; }
  case "$(uname -m)" in
    aarch64|arm64) arch_xr="arm64-v8a"; arch_sb="arm64" ;;
    armv7l|armhf)  arch_xr="arm32-v7a"; arch_sb="armv7" ;;
  esac

  if [[ "$target" == all || "$target" == xray ]]; then
    if [ -x /usr/local/bin/xray ]; then
      work=$(mktemp -d /tmp/ac-xray-upgrade.XXXXXX)
      backup="/usr/local/xray.ac-backup.$$"
      if ! ver=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/XTLS/Xray-core/releases/latest" 2>/dev/null | sed -n 's#.*/tag/\(v[0-9][^/]*\)$#\1#p') || [ -z "$ver" ]; then rm -rf "$work"; echo "[ERR] 获取 Xray 版本失败"; return 1; fi
      if ! curl -fsSL -o "$work/xray.zip" "https://github.com/XTLS/Xray-core/releases/download/${ver}/Xray-linux-${arch_xr}.zip" || ! unzip -qo "$work/xray.zip" -d "$work/stage"; then rm -rf "$work"; echo "[ERR] Xray 下载或解压失败"; return 1; fi
      chmod +x "$work/stage/xray"
      if ! "$work/stage/xray" run -test -c "${AC_DIR}/xray.json" >/dev/null 2>&1; then rm -rf "$work"; echo "[ERR] 新版 Xray 配置预检失败，保留旧版本"; return 1; fi
      rm -rf "$backup"
      mv /usr/local/xray "$backup"
      if ! mv "$work/stage" /usr/local/xray || ! systemctl restart ac-xray || ! systemctl is-active --quiet ac-xray; then
        rm -rf /usr/local/xray
        mv "$backup" /usr/local/xray
        systemctl restart ac-xray >/dev/null 2>&1 || true
        rm -rf "$work"
        echo "[ERR] Xray 升级后健康检查失败，已回滚旧内核"
        return 1
      fi
      printf '%s\n' "$ver" > "${AC_DIR}/xray_version"
      rm -rf "$backup" "$work"
      echo "[OK] Xray 已升级至 ${ver}，服务健康检查通过"
    elif [[ "$target" == xray ]]; then
      echo "[ERR] Xray 未安装，无法升级"; return 1
    fi
  fi

  if [[ "$target" == all || "$target" == singbox ]]; then
    if [ -x /usr/local/bin/sing-box ]; then
      work=$(mktemp -d /tmp/ac-singbox-upgrade.XXXXXX)
      backup="${work}/sing-box.old"
      if ! ver=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/SagerNet/sing-box/releases/latest" 2>/dev/null | sed -n 's#.*/tag/v\([0-9][^/]*\)$#\1#p') || [ -z "$ver" ]; then rm -rf "$work"; echo "[ERR] 获取 Sing-box 版本失败"; return 1; fi
      local pkg="sing-box-${ver}-linux-${arch_sb}"
      if ! curl -fsSL -o "$work/sing-box.tar.gz" "https://github.com/SagerNet/sing-box/releases/download/v${ver}/${pkg}.tar.gz" || ! tar -xzf "$work/sing-box.tar.gz" -C "$work"; then rm -rf "$work"; echo "[ERR] Sing-box 下载或解压失败"; return 1; fi
      chmod +x "$work/${pkg}/sing-box"
      if ! "$work/${pkg}/sing-box" check -c "${AC_DIR}/sing-box.json" >/dev/null 2>&1; then rm -rf "$work"; echo "[ERR] 新版 Sing-box 配置预检失败，保留旧版本"; return 1; fi
      cp -p /usr/local/bin/sing-box "$backup"
      install -m 755 "$work/${pkg}/sing-box" /usr/local/bin/sing-box.new
      mv -f /usr/local/bin/sing-box.new /usr/local/bin/sing-box
      if ! systemctl restart ac-singbox || ! systemctl is-active --quiet ac-singbox; then
        install -m 755 "$backup" /usr/local/bin/sing-box
        systemctl restart ac-singbox >/dev/null 2>&1 || true
        rm -rf "$work"
        echo "[ERR] Sing-box 升级后健康检查失败，已回滚旧内核"
        return 1
      fi
      printf 'v%s\n' "$ver" > "${AC_DIR}/singbox_version"
      rm -rf "$work"
      echo "[OK] Sing-box 已升级至 v${ver}，服务健康检查通过"
    elif [[ "$target" == singbox ]]; then
      echo "[ERR] Sing-box 未安装，无法升级"; return 1
    fi
  fi
}

cmd="${1:-menu}"
case "$cmd" in
  status)  show_status ;;
  nodes)   cat "${AC_DIR}/nodes.txt" ;;
  sub)     show_sub ;;
  cmd)     show_cmd ;;
  sub-reset)
    ntok=$(openssl rand -hex 24)
    NTOK="$ntok" python3 - <<'PYRESET'
import json, os, tempfile
p='/etc/aethercore/state.json'
with open(p) as f: d=json.load(f)
d['sub']['token']=os.environ['NTOK']
def write_private(path, obj):
    fd,t=tempfile.mkstemp(dir=os.path.dirname(path),prefix='.state-')
    os.fchmod(fd,0o600)
    with os.fdopen(fd,'w') as f: json.dump(obj,f,indent=2)
    os.replace(t,path)
write_private(p,d)
r='/etc/aethercore/raw_cfg.json'
if os.path.isfile(r):
    with open(r) as f: raw=json.load(f)
    if isinstance(raw.get('f'),dict) and isinstance(raw['f'].get('sub'),dict):
        raw['f']['sub']['token']=os.environ['NTOK']
        write_private(r,raw)
PYRESET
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
    [ -n "$mode" ] || { echo "用法: aether warp <selective|ipv4_warp|ipv6_warp|all|custom|off>"; exit 1; }
    python3 "${AC_HOME}/server/apply_cfg.py" --switch-warp "$mode" ;;
  update)  update_program ;;
  upgrade) upgrade_cores "${2:-all}" ;;
  restart)
    failed=0
    for s in ac-xray ac-singbox ac-argo ac-sub ac-warp-watchdog; do
      unit_exists "$s" || continue
      if systemctl restart "$s" && systemctl is-active --quiet "$s"; then echo "[OK] $s"; else echo "[ERR] $s 重启失败"; failed=1; fi
    done
    [ "$failed" -eq 0 ] || exit 1 ;;
  del|uninstall)
    for s in ac-xray ac-singbox ac-argo ac-sub ac-warp-watchdog ac-porthop; do
      systemctl disable --now "$s" 2>/dev/null || true
      rm -f "/etc/systemd/system/${s}.service"
    done
    systemctl daemon-reload
    for ipt in iptables ip6tables; do
      command -v "$ipt" &>/dev/null || continue
      fail=0
      while true; do
        rn=$("$ipt" -t nat -nL PREROUTING --line-numbers 2>/dev/null | grep -E "aethercore-hop" | awk 'NR==1{print $1}' || true)
        [ -n "$rn" ] || break
        "$ipt" -t nat -D PREROUTING "$rn" 2>/dev/null || { fail=$((fail+1)); [ $fail -gt 10 ] && break; }
      done
    done
    command -v netfilter-persistent &>/dev/null && netfilter-persistent save >/dev/null 2>&1 || true
    if [ -f "${AC_DIR}/opened_ports.txt" ]; then
      while read -r op_spec; do
        [ -n "$op_spec" ] || continue
        case "$op_spec" in
          ufw\|*) ufw delete allow "${op_spec#ufw|}" >/dev/null 2>&1 || true ;;
          firewalld\|*) firewall-cmd --permanent --remove-port="${op_spec#firewalld|}" >/dev/null 2>&1 || true ;;
          *) ufw delete allow "$op_spec" >/dev/null 2>&1 || true; firewall-cmd --permanent --remove-port="$op_spec" >/dev/null 2>&1 || true ;;
        esac
      done < "${AC_DIR}/opened_ports.txt"
      ufw reload 2>/dev/null || firewall-cmd --reload 2>/dev/null || true
    fi
    rm -rf /etc/aethercore /opt/aethercore /usr/local/bin/aether /usr/local/bin/ac-warp-watchdog.sh /usr/local/bin/ac-argo-sync.sh /usr/local/bin/ac-porthop.sh /var/log/aethercore
    rm -rf /usr/local/xray /usr/local/bin/xray
    rm -f /usr/local/bin/sing-box
    # del is a thorough uninstall (owner decision 2026-12-15): every
    # component AetherCore may have installed goes unconditionally —
    # kernels, the cloudflared binary, the acme.sh install (it holds
    # the DNS API token and its renewal cron; the cron lines go too,
    # otherwise cron keeps calling a deleted script), and the legacy
    # marker dir from older installs. No ownership-marker protection
    # for hypothetical shared installs; switching deployment method
    # or script means the cert and cores go with del, not stay behind.
    rm -f /usr/local/bin/cloudflared
    # Capture first, match on the variable: `crontab -l | grep -q`
    # has the same SIGPIPE-under-pipefail hazard as unit_exists above.
    if command -v crontab &>/dev/null; then
      cron_lines=$(crontab -l 2>/dev/null || true)
      case "$cron_lines" in
        *acme.sh*)
          printf '%s\n' "$cron_lines" | grep -v 'acme.sh' | crontab - 2>/dev/null || true
          ;;
      esac
    fi
    rm -rf "$HOME/.acme.sh" /usr/local/share/aethercore
    # Deploy may also have created /swapfile (with an /etc/fstab entry
    # and vm.swappiness=10) and appended five BBR/TFO keys to
    # /etc/sysctl.conf. Remove those too — including any
    # vm.swappiness line in sysctl.conf, otherwise the sysctl -p
    # below reapplies 10 over the runtime 60 (VPS-proven 2026-12-16).
    # Every step is best-effort so
    # uninstall never aborts midway. Pre-AetherCore sysctl values were
    # overwritten at deploy time and are not restored; only
    # AetherCore's lines are removed. Runtime congestion-control and
    # qdisc values are not forced here and revert on reboot.
    swapoff /swapfile 2>/dev/null || true
    rm -f /swapfile 2>/dev/null || true
    sed -i '\#^/swapfile[[:space:]]#d' /etc/fstab 2>/dev/null || true
    sysctl -w vm.swappiness=60 >/dev/null 2>&1 || true
    sed -i '/net.core.default_qdisc/d; /net.ipv4.tcp_congestion_control/d; /net.ipv4.tcp_fastopen/d; /net.core.rmem_max/d; /net.core.wmem_max/d; /vm.swappiness/d' /etc/sysctl.conf 2>/dev/null || true
    sysctl -p >/dev/null 2>&1 || true
    echo "[OK] AetherCore 已完整卸载（服务、DNAT 跳跃与放行端口均已清理）" ;;
  *)
    echo "======================================="
    echo "  AetherCore 命令行运维工具 (aether)"
    echo "======================================="
    echo "  aether status          查看状态、版本与 WARP 探针 IP"
    echo "  aether nodes           输出全部节点链接"
    echo "  aether sub             查看订阅链接（CA 证书 HTTPS，自签 HTTP）"
    echo "  aether sub-reset       重置订阅 Token（防泄露）"
    echo "  aether warp <mode>     热切换原生 WARP 分流"
    echo "                         (selective|ipv4_warp|ipv6_warp|all|custom|off)"
    echo "  aether argo [off]      查看 Argo 域名或关闭隧道（自动恢复 TLS）"
    echo "  aether update          一键更新：程序（生成器+服务端+CLI）+ 内核，保留证书/节点/Token/Argo/WARP"
    echo "  aether upgrade [core]  只升级内核 Xray / Sing-box 二进制（不碰程序与配置）"
    echo "  aether restart         重启全部服务"
    echo "  aether cmd             查看上次部署命令（粘贴回向导反向导入）"
    echo "  aether del             彻底卸载" ;;
esac
