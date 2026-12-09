#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 VeloxSpace
# ==============================================================
# AetherCore — 一行命令入口与项目安装器
# 用法: AC_CFG='<base64url>' bash <(curl -Ls https://raw.githubusercontent.com/<owner>/<repo>/main/install.sh) [subcmd]
# ==============================================================
set -euo pipefail

AC_DIR="/etc/aethercore"
AC_HOME="/opt/aethercore"
REPO_SLUG="${AC_REPO:-VeloxSpace/AetherCore}"
RAW_BASE="https://raw.githubusercontent.com/${REPO_SLUG}/main"
SUBCMD="${1:-install}"

log_info()  { echo -e "\033[0;32m[OK]\033[0m $*"; }
log_error() { echo -e "\033[0;31m[ERR]\033[0m $*"; exit 1; }

[[ $EUID -eq 0 ]] || log_error "请使用 root 权限运行 (sudo -i)"

if [ "$SUBCMD" != "install" ] && [ -x /usr/local/bin/aether ]; then
  exec /usr/local/bin/aether "$@"
fi

mkdir -p "$AC_DIR" "${AC_DIR}/sub" "${AC_DIR}/certs" "$AC_HOME/server" /var/log/aethercore

if command -v apt-get &>/dev/null; then
  apt-get update -qq >/dev/null 2>&1 || true
  apt-get install -y -qq curl wget unzip tar openssl python3 ca-certificates >/dev/null 2>&1 || true
elif command -v dnf &>/dev/null; then
  dnf install -y -q curl wget unzip tar openssl python3 ca-certificates >/dev/null 2>&1 || true
elif command -v yum &>/dev/null; then
  yum install -y -q curl wget unzip tar openssl python3 ca-certificates >/dev/null 2>&1 || true
elif command -v apk &>/dev/null; then
  apk add --no-cache bash curl wget unzip tar openssl python3 ca-certificates >/dev/null 2>&1 || true
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "${SCRIPT_DIR}/server/apply_cfg.py" ]; then
  cp -f "${SCRIPT_DIR}/server/apply_cfg.py" "${AC_HOME}/server/apply_cfg.py"
  cp -f "${SCRIPT_DIR}/server/aether-cli.sh" /usr/local/bin/aether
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

python3 "${AC_HOME}/server/apply_cfg.py" --cfg "$AC_CFG" --out "${AC_DIR}/deploy.sh"
chmod +x "${AC_DIR}/deploy.sh"
exec bash "${AC_DIR}/deploy.sh"
