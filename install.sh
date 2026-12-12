#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 VeloxSpace
# ==============================================================
# AetherCore — 一行命令入口与项目安装器
# 用法: AC_CFG='<base64url>' bash <(curl -Ls https://raw.githubusercontent.com/<owner>/<repo>/main/install.sh) [subcmd]
# ==============================================================
set -euo pipefail
umask 077

log_info()  { echo -e "\033[0;32m[OK]\033[0m $*"; }
log_error() { echo -e "\033[0;31m[ERR]\033[0m $*"; exit 1; }

AC_DIR="/etc/aethercore"
AC_HOME="/opt/aethercore"
REPO_SLUG="${AC_REPO:-VeloxSpace/AetherCore}"
[[ "$REPO_SLUG" =~ ^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$ ]] || { echo "[ERR] AC_REPO 格式无效" >&2; exit 1; }
AC_REF="${AC_REF:-main}"
[[ "$AC_REF" =~ ^[A-Za-z0-9._/-]{1,128}$ && "$AC_REF" != *..* ]] || log_error "AC_REF 格式无效"
RAW_BASE="https://raw.githubusercontent.com/${REPO_SLUG}/${AC_REF}"
SUBCMD="${1:-install}"

[[ $EUID -eq 0 ]] || log_error "请使用 root 权限运行 (sudo -i)"

if [ "$SUBCMD" != "install" ] && [ -x /usr/local/bin/aether ]; then
  exec /usr/local/bin/aether "$@"
fi

install -d -m 700 "$AC_DIR" "${AC_DIR}/sub" "${AC_DIR}/certs" "$AC_HOME/server" /var/log/aethercore
command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ] || log_error "当前系统未运行 systemd；AetherCore 当前版本不支持 OpenRC/Alpine，请使用 Debian/Ubuntu/RHEL 系 systemd 系统"

if command -v apt-get &>/dev/null; then
  apt-get update -qq >/dev/null 2>&1 || log_error "apt-get update 失败"
  apt-get install -y -qq curl wget unzip tar openssl python3 ca-certificates >/dev/null 2>&1 || log_error "基础依赖安装失败"
elif command -v dnf &>/dev/null; then
  dnf install -y -q curl wget unzip tar openssl python3 ca-certificates >/dev/null 2>&1 || log_error "基础依赖安装失败"
elif command -v yum &>/dev/null; then
  yum install -y -q curl wget unzip tar openssl python3 ca-certificates >/dev/null 2>&1 || log_error "基础依赖安装失败"
elif command -v apk &>/dev/null; then
  log_error "Alpine/OpenRC 当前不受支持，请使用 systemd 系统"
else
  log_error "未检测到受支持的包管理器"
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "${SCRIPT_DIR}/server/apply_cfg.py" ]; then
  cp -f "${SCRIPT_DIR}/server/apply_cfg.py" "${AC_HOME}/server/apply_cfg.py"
  cp -f "${SCRIPT_DIR}/server/aether-cli.sh" /usr/local/bin/aether
  if [ -d "${SCRIPT_DIR}/web/js" ]; then export AC_LOCAL_SOURCE="${SCRIPT_DIR}/web/js"; fi
elif [ "$(cat "${AC_DIR}/source_mode" 2>/dev/null)" = "local" ] && [ "${AC_FORCE_REMOTE:-}" != "1" ] && [ -f "${AC_HOME}/server/apply_cfg.py" ] && [ -f /usr/local/bin/aether ]; then
  log_info "Local install: keeping the server and CLI already on disk"
else
  curl -fsSL -o "${AC_HOME}/server/apply_cfg.py" "${RAW_BASE}/server/apply_cfg.py" || log_error "下载 apply_cfg.py 失败，请检查 AC_REPO=${REPO_SLUG}"
  curl -fsSL -o /usr/local/bin/aether "${RAW_BASE}/server/aether-cli.sh" || log_error "下载 aether CLI 失败"
fi
chmod +x /usr/local/bin/aether "${AC_HOME}/server/apply_cfg.py"

if [ -z "${AC_CFG:-}" ]; then
  log_info "已安装 AetherCore CLI 到 /usr/local/bin/aether"
  echo "请使用面板生成的 AC_CFG='...' 一行命令部署，或运行 aether"
  exit 0
fi

# 本次部署命令存一份: 几个月后想改配置, aether cmd 调出来粘贴回向导反向导入
repo_prefix=""
[ "$REPO_SLUG" != "VeloxSpace/AetherCore" ] && repo_prefix="AC_REPO='${REPO_SLUG}' "
printf '%s\n' "${repo_prefix}AC_CFG='${AC_CFG}' bash <(curl -Ls ${RAW_BASE}/install.sh)" > "${AC_DIR}/last_command.txt"
chmod 600 "${AC_DIR}/last_command.txt"

python3 "${AC_HOME}/server/apply_cfg.py" --cfg-env --out "${AC_DIR}/deploy.sh"
chmod 700 "${AC_DIR}/deploy.sh"
exec bash "${AC_DIR}/deploy.sh"
