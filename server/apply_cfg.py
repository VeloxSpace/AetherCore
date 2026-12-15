#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 VeloxSpace
"""AetherCore — Server-side AC_CFG decoder, atomic config writer & WARP switcher."""
import argparse
import base64
import glob
import json
import os
import re
import ipaddress
import tempfile
import shutil
import subprocess
import sys
import time

APP_RULES = {
    "openai":  (["openai.com", "chatgpt.com", "oaistatic.com", "oaiusercontent.com", "ai.com", "auth0.com"], ["openai", "chatgpt"]),
    "gemini":  (["gemini.google.com", "gemini.google", "gemini.gstatic.com", "bard.google.com", "deepmind.com", "deepmind.google", "generativeai.google", "generativelanguage.googleapis.com", "aistudio.google.com", "alkalimakersuite-pa.clients6.google.com", "geller-pa.googleapis.com", "proactivebackend-pa.googleapis.com", "robinfrontend-pa.googleapis.com", "webchannel-robinfrontend-pa.googleapis.com", "alkalicore-pa.clients6.google.com", "firebaseinstallations.googleapis.com", "accounts.google.com", "oauth2.googleapis.com", "googleusercontent.com", "gstatic.com"], []),
    "claude":  (["anthropic.com", "claude.ai"], ["claude"]),
    "netflix": (["netflix.com", "netflix.net", "nflxvideo.net", "nflximg.net", "nflxext.com", "nflxso.net"], ["netflix"]),
    "disney":  (["disneyplus.com", "disney.com", "dssott.com", "bamgrid.com"], ["disneyplus"]),
    "tiktok":  (["tiktok.com", "tiktokv.com", "tiktokcdn.com", "byteoversea.com", "musical.ly"], ["tiktok"]),
    "youtube": (["youtube.com", "youtu.be", "googlevideo.com", "ytimg.com", "youtube-nocookie.com"], ["youtube", "googlevideo"]),
    "meta":    (["instagram.com", "cdninstagram.com", "facebook.com", "fb.com", "fb.me", "fbcdn.net", "threads.net", "meta.com", "meta.ai"], ["instagram", "facebook"]),
    "xreddit": (["twitter.com", "x.com", "twimg.com", "reddit.com", "redditmedia.com"], ["twitter", "reddit"]),
    "prime":   (["primevideo.com", "amazonvideo.com", "spotify.com", "scdn.co", "spotifycdn.com"], ["primevideo", "spotify"]),
    "google":  (["google.com", "googleapis.com", "gstatic.com", "googleusercontent.com", "android.com", "goog", "g.co", "goo.gl", "ggpht.com", "xn--ngstr-lra8j.com", "recaptcha.net", "ggpht.cn", "gvt0.com", "gvt1.com", "gvt2.com", "gvt3.com", "gvt4.com", "gvt5.com", "gvt6.com", "gvt7.com", "gvt8.com", "gvt9.com", "appspot.com", "firebaseio.com", "firebaseapp.com", "web.app", "app-measurement.com", "crashlytics.com", "widevine.com", "1e100.net"], ["google", "gmail", "gstatic", "googleapis", "gvt", "1e100"]),
}


def atomic_write_json(path: str, data: dict):
    tmp = f"{path}.tmp.{os.getpid()}"
    if os.path.exists(path):
        import time, shutil
        bak = f"{path}.bak.{int(time.time())}"
        shutil.copy2(path, bak)
        os.chmod(bak, 0o600)
        baks = sorted(glob.glob(f"{path}.bak.*"), reverse=True)
        for old in baks[10:]:
            try:
                os.remove(old)
            except OSError:
                pass
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def _clean_text(value, name, maximum=4096):
    if not isinstance(value, str) or len(value) > maximum:
        raise SystemExit(f"[ERR] 配置字段无效: {name}")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in value):
        raise SystemExit(f"[ERR] 配置字段包含控制字符: {name}")
    return value


def validate_compact_cfg(data: dict):
    """Validate untrusted AC_CFG before it reaches the JS generator or shell."""
    if not isinstance(data, dict):
        raise SystemExit("[ERR] AC_CFG 必须是 JSON 对象")
    allowed = {"ip", "dom", "cdn", "pfx", "xv", "sv", "im", "bbr", "fw", "sw", "pq", "ps", "pc", "f"}
    if set(data) - allowed:
        raise SystemExit("[ERR] AC_CFG 包含未知顶层字段")
    for key in ("ip", "dom", "cdn", "pfx", "xv", "sv", "im"):
        if key in data:
            _clean_text(data[key], key, 255)
    for key in ("dom",):
        value = data.get(key, "")
        if value and (not re.fullmatch(r"(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?))*", value)):
            raise SystemExit("[ERR] domain 格式无效")
    if data.get("im", "auto") not in {"auto", "v4", "v6"}:
        raise SystemExit("[ERR] IP 导出模式无效")
    for key in ("xv", "sv"):
        version = data.get(key, "latest")
        if not re.fullmatch(r"(?:latest|v?[0-9]+\.[0-9]+\.[0-9]+(?:[.-][A-Za-z0-9.-]+)?)", version):
            raise SystemExit(f"[ERR] {key} 版本格式无效")
    if data.get("ip"):
        try:
            ipaddress.ip_address(data["ip"])
        except ValueError as exc:
            raise SystemExit("[ERR] ip 必须是纯 IPv4/IPv6 地址") from exc
    if data.get("cdn"):
        try:
            ipaddress.ip_address(data["cdn"])
        except ValueError:
            if not re.fullmatch(r"(?=.{1,253}$)[A-Za-z0-9.-]+", data["cdn"]):
                raise SystemExit("[ERR] cdn 必须是合法 IP 或主机名")
    repo = os.environ.get("AC_REPO", "VeloxSpace/AetherCore")
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}", repo):
        raise SystemExit("[ERR] AC_REPO 格式无效")
    protocols = {
        "xr-xhttp-tls", "xr-xhttp-udp", "xr-vless-ws", "xr-vless-grpc", "xr-vmess-ws",
        "xr-vless-reality", "xr-xhttp-reality", "xr-trojan", "xr-socks5", "xr-ss2022",
        "sb-hysteria2", "sb-tuic", "sb-vless-reality", "sb-vmess-ws", "sb-anytls",
        "sb-any-reality", "sb-naive", "sb-ss2022"
    }
    selected = data.get("ps", [])
    if (not isinstance(selected, list) or not selected or len(selected) > 18
            or not all(isinstance(x, str) and x in protocols for x in selected)
            or len(set(selected)) != len(selected)):
        raise SystemExit("[ERR] 协议选择列表无效")
    pc = data.get("pc", {})
    if not isinstance(pc, dict) or set(pc) - protocols:
        raise SystemExit("[ERR] 协议配置无效")
    for pid, cfg in pc.items():
        if not isinstance(cfg, dict) or len(cfg) > 40:
            raise SystemExit(f"[ERR] 协议配置无效: {pid}")
        for field, value in cfg.items():
            _clean_text(value, f"{pid}.{field}", 4096) if isinstance(value, str) else None
            if isinstance(value, (dict, list)) or value is None or isinstance(value, bool):
                raise SystemExit(f"[ERR] 协议字段类型无效: {pid}.{field}")
        if "port" in cfg and (type(cfg["port"]) is not int or not 1 <= cfg["port"] <= 65535):
            raise SystemExit(f"[ERR] 协议端口无效: {pid}")
    features = data.get("f", {})
    if not isinstance(features, dict) or set(features) - {"warp", "argo", "portHop", "cert", "sub"}:
        raise SystemExit("[ERR] features 配置无效")
    for section, allowed_keys in {
        "warp": {"enabled", "mode", "apps", "googleV6Resolve", "watchdog", "customDomains", "endpoint"},
        "argo": {"enabled", "type", "protocol", "targetProto", "domain", "token", "port"},
        "portHop": {"enabled", "range"},
        "cert": {"type", "email", "provider", "cfToken", "aliKey", "aliSecret", "certPath", "keyPath"},
        "sub": {"enabled", "port", "token"},
    }.items():
        obj = features.get(section, {})
        if not isinstance(obj, dict) or set(obj) - allowed_keys:
            raise SystemExit(f"[ERR] {section} 配置无效")
        for k, v in obj.items():
            if isinstance(v, str):
                _clean_text(v, f"{section}.{k}", 8192)
            elif isinstance(v, list):
                if len(v) > 32 or any(not isinstance(x, str) or not re.fullmatch(r"[a-z0-9_-]{1,40}", x) for x in v):
                    raise SystemExit(f"[ERR] {section}.{k} 列表无效")
            elif isinstance(v, bool) or isinstance(v, (int, float)):
                pass
            else:
                raise SystemExit(f"[ERR] {section}.{k} 类型无效")
    for section, keys in {"warp": ("enabled", "googleV6Resolve", "watchdog"), "argo": ("enabled",), "portHop": ("enabled",), "sub": ("enabled",)}.items():
        for key in keys:
            if key in features.get(section, {}) and type(features[section][key]) is not bool:
                raise SystemExit(f"[ERR] {section}.{key} 必须是布尔值")
    warp = features.get("warp", {})
    if warp.get("mode", "selective") not in {"selective", "ipv4_warp", "ipv6_warp", "all", "custom"}:
        raise SystemExit("[ERR] WARP 模式无效")
    allowed_apps = {"openai", "gemini", "claude", "netflix", "disney", "tiktok", "youtube", "meta", "xreddit", "prime", "google"}
    apps = warp.get("apps", [])
    if not isinstance(apps, list) or any(app not in allowed_apps for app in apps):
        raise SystemExit("[ERR] WARP 应用规则无效")
    if warp.get("endpoint"):
        endpoint_match = re.fullmatch(r"(?:\[[0-9A-Fa-f:]+\]|[A-Za-z0-9.-]+):([0-9]{1,5})", warp["endpoint"])
        if not endpoint_match or not 1 <= int(endpoint_match.group(1)) <= 65535:
            raise SystemExit("[ERR] WARP Endpoint 格式无效")
    if warp.get("customDomains"):
        for domain in re.split(r"[\s,]+", warp["customDomains"].strip()):
            if domain and not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", domain.lstrip(".")):
                raise SystemExit("[ERR] WARP 自定义域名格式无效")
    argo = features.get("argo", {})
    if argo.get("type", "temp") not in {"temp", "fixed"} or argo.get("protocol", "http2") not in {"http2", "quic"}:
        raise SystemExit("[ERR] Argo 模式无效")
    if "port" in argo and (type(argo["port"]) is not int or not 1 <= argo["port"] <= 65535):
        raise SystemExit("[ERR] Argo 端口无效")
    if argo.get("domain") and not re.fullmatch(r"(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?))*", argo["domain"]):
        raise SystemExit("[ERR] Argo 域名格式无效")
    cert = features.get("cert", {})
    if cert.get("type", "selfsign") not in {"selfsign", "sslip", "acme", "manual"} or cert.get("provider", "http") not in {"http", "cf", "ali"}:
        raise SystemExit("[ERR] TLS 配置无效")
    if cert.get("type") == "acme" and not data.get("dom"):
        raise SystemExit("[ERR] ACME 证书需要填写域名")
    if cert.get("type") == "manual" and (not cert.get("certPath") or not cert.get("keyPath")):
        raise SystemExit("[ERR] 手动证书必须同时提供证书与私钥路径")
    if cert.get("type") == "sslip" and ":" in data.get("ip", ""):
        raise SystemExit("[ERR] sslip.io 证书仅支持 IPv4 VPS 地址")
    hop = features.get("portHop", {})
    if hop.get("enabled"):
        match = re.fullmatch(r"([0-9]{1,5})-([0-9]{1,5})", hop.get("range", ""))
        if not match or not 1 <= int(match.group(1)) < int(match.group(2)) <= 65535:
            raise SystemExit("[ERR] UDP 端口跳跃范围无效")
    sub = features.get("sub", {})
    if "port" in sub and (type(sub["port"]) is not int or not 1 <= sub["port"] <= 65535):
        raise SystemExit("[ERR] 订阅端口无效")
    if sub.get("token") and not re.fullmatch(r"[A-Za-z0-9._~-]{16,128}", sub["token"]):
        raise SystemExit("[ERR] 订阅 Token 格式无效")


def decode_cfg(b64url: str) -> dict:
    if not isinstance(b64url, str) or len(b64url) > 1_500_000 or not re.fullmatch(r"[A-Za-z0-9_-]+={0,2}", b64url):
        raise SystemExit("[ERR] AC_CFG 编码无效或过大")
    try:
        pad = "=" * ((4 - len(b64url) % 4) % 4)
        data = json.loads(base64.urlsafe_b64decode(b64url.rstrip("=") + pad).decode("utf-8"))
    except Exception as exc:
        raise SystemExit("[ERR] AC_CFG 无法解码") from exc
    validate_compact_cfg(data)
    return data


def collect_warp_rules(warp: dict):
    domains, kws = [], []
    if warp.get("mode", "selective") == "selective":
        for app in (warp.get("apps") or ["openai", "gemini", "claude", "netflix", "disney", "tiktok"]):
            if app in APP_RULES:
                domains.extend(APP_RULES[app][0])
                kws.extend(APP_RULES[app][1])
    for item in (warp.get("customDomains") or "").replace(",", " ").split():
        clean = item.strip().lstrip(".")
        if clean:
            domains.append(clean)
    return list(dict.fromkeys(domains)), list(dict.fromkeys(kws))


def _atomic_bytes(path: str, payload: bytes, mode: int = 0o600):
    directory = os.path.dirname(path)
    os.makedirs(directory, mode=0o700, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".aethercore-", dir=directory)
    try:
        os.fchmod(fd, mode)
        with os.fdopen(fd, "wb") as stream:
            stream.write(payload)
        os.replace(tmp, path)
    except Exception:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def _atomic_json_temp(path: str, data: dict) -> str:
    fd, tmp = tempfile.mkstemp(prefix=".warp-check-", suffix=".json", dir=os.path.dirname(path))
    os.fchmod(fd, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as stream:
        json.dump(data, stream, indent=2, ensure_ascii=False)
    return tmp


def _probe_warp_ready(port: int, timeout: int = 25) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            proc = subprocess.run(
                ["curl", "-4", "-s", "--max-time", "5", "-x", f"socks5h://127.0.0.1:{port}",
                 "https://www.cloudflare.com/cdn-cgi/trace"],
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=8, check=False)
            if b"warp=on" in proc.stdout:
                return True
        except Exception:
            pass
        time.sleep(3)
    return False


def _x25519(scalar: bytes, u_coord: bytes) -> bytes:
    """RFC 7748 X25519. Pure stdlib: python3 is a base dependency, so
    WARP key generation never needs the sing-box binary (an Xray-only
    deployment does not install one)."""
    p = 2 ** 255 - 19
    k = bytearray(scalar)
    k[0] &= 248
    k[31] &= 127
    k[31] |= 64
    n = int.from_bytes(k, "little")
    x1 = int.from_bytes(u_coord, "little") & ((1 << 255) - 1)
    x2, z2, x3, z3, swap = 1, 0, x1, 1, 0
    for t in range(254, -1, -1):
        bit = (n >> t) & 1
        swap ^= bit
        if swap:
            x2, x3 = x3, x2
            z2, z3 = z3, z2
        swap = bit
        a = (x2 + z2) % p
        aa = a * a % p
        b = (x2 - z2) % p
        bb = b * b % p
        e = (aa - bb) % p
        c = (x3 + z3) % p
        d = (x3 - z3) % p
        da = d * a % p
        cb = c * b % p
        x3 = (da + cb) ** 2 % p
        z3 = x1 * (da - cb) ** 2 % p
        x2 = aa * bb % p
        z2 = e * (aa + 121665 * e) % p
    if swap:
        x2, x3 = x3, x2
        z2, z3 = z3, z2
    return (x2 * pow(z2, p - 2, p) % p).to_bytes(32, "little")


def _wg_keypair_fallback() -> tuple[str, str]:
    """WireGuard keypair (base64 priv, pub) without any core binary.
    The stored private key is pre-clamped so the public key registered
    with Cloudflare matches what the core derives from it."""
    import secrets
    priv = bytearray(secrets.token_bytes(32))
    priv[0] &= 248
    priv[31] &= 127
    priv[31] |= 64
    pub = _x25519(bytes(priv), (9).to_bytes(32, "little"))
    return base64.b64encode(bytes(priv)).decode(), base64.b64encode(pub).decode()


def _refresh_core_warp_credential(cred_path: str) -> dict | None:
    """Register a fresh WireGuard WARP credential from the Cloudflare API as a self-heal fallback."""
    try:
        priv = pub = None
        if os.path.exists("/usr/local/bin/sing-box"):
            try:
                kp = subprocess.check_output(["/usr/local/bin/sing-box", "generate", "wg-keypair"], text=True, timeout=10)
                priv_m = re.search(r"(?:PrivateKey|private_key):\s*(\S+)", kp)
                pub_m = re.search(r"(?:PublicKey|public_key):\s*(\S+)", kp)
                if priv_m and pub_m:
                    priv, pub = priv_m.group(1), pub_m.group(1)
            except Exception:
                priv = pub = None
        if not (priv and pub):
            # Xray-only boxes have no sing-box binary; generate the
            # keypair with stdlib python3 instead of giving up.
            priv, pub = _wg_keypair_fallback()
        import secrets
        from datetime import datetime, timezone
        tos = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        payload = json.dumps({
            "key": pub, "install_id": "", "fcm_token": "", "tos": tos,
            "model": "PC", "serial_number": secrets.token_hex(8), "locale": "en_US"
        })
        proc = subprocess.run(
            ["curl", "-fsS", "--max-time", "15", "-X", "POST", "https://api.cloudflareclient.com/v0a2158/reg",
             "-H", "Content-Type: application/json", "-H", "User-Agent: okhttp/3.12.1",
             "-H", "CF-Client-Version: a-6.11-2223", "--data", payload],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=20, check=False)
        if proc.returncode != 0 or not proc.stdout:
            return None
        cfg = json.loads(proc.stdout.decode("utf-8"))["config"]
        cred = {
            "priv": priv,
            "addr4": cfg["interface"]["addresses"]["v4"].split("/")[0],
            "addr6": (cfg["interface"]["addresses"].get("v6") or "2606:4700:110::2").split("/")[0],
            "reserved": list(base64.b64decode(cfg["client_id"]))[:3],
        }
        _atomic_bytes(cred_path, json.dumps(cred, indent=2).encode("utf-8"), 0o600)
        return cred
    except Exception:
        return None


def _inject_warp_cred(cfg: dict, is_xray: bool, cred: dict):
    if is_xray:
        for ob in cfg.get("outbounds", []):
            if ob.get("tag") == "warp":
                ob["settings"]["secretKey"] = cred["priv"]
                ob["settings"]["address"] = [cred["addr4"] + "/32", cred["addr6"] + "/128"]
                ob["settings"]["reserved"] = cred["reserved"]
    else:
        for ep in cfg.get("endpoints", []):
            if ep.get("tag") == "warp-out":
                ep["private_key"] = cred["priv"]
                ep["address"] = [cred["addr4"] + "/32", cred["addr6"] + "/128"]
                ep["peers"][0]["reserved"] = cred["reserved"]
        for ob in cfg.get("outbounds", []):
            if ob.get("tag") == "warp-out" and ob.get("type") == "wireguard":
                ob["private_key"] = cred["priv"]
                ob["local_address"] = [cred["addr4"] + "/32", cred["addr6"] + "/128"]
                ob["reserved"] = cred["reserved"]


def switch_warp_mode(mode: str):
    allowed_modes = {"selective", "ipv4_warp", "ipv6_warp", "all", "custom", "off"}
    if mode not in allowed_modes:
        raise SystemExit("[ERR] 无效 WARP 模式；允许 selective|ipv4_warp|ipv6_warp|all|custom|off")

    base = "/etc/aethercore"
    state_path = os.path.join(base, "state.json")
    if not os.path.isfile(state_path):
        raise SystemExit("未找到 /etc/aethercore/state.json，请先部署 AetherCore")
    with open(state_path, encoding="utf-8") as stream:
        state = json.load(stream)
    warp = state.setdefault("warp", {})
    has_any_warp = any(os.path.isfile(os.path.join(base, fn)) for fn in ("warp.json", "warp_sb.json", "warp_xr.json"))
    if mode != "off" and not has_any_warp:
        raise SystemExit("未检测到 /etc/aethercore/warp*.json，请先在安装时启用原生 WARP")

    next_state = json.loads(json.dumps(state))
    next_warp = next_state.setdefault("warp", {})
    next_warp["enabled"] = mode != "off"
    if mode != "off":
        next_warp["mode"] = mode
    domains, keywords = collect_warp_rules(next_warp)

    candidates = {}
    active_services = []
    xr_path = os.path.join(base, "xray.json")
    if os.path.isfile(xr_path):
        with open(xr_path, encoding="utf-8") as stream:
            cfg = json.load(stream)
        routing = cfg.setdefault("routing", {})
        rules = [r for r in routing.get("rules", [])
                 if r.get("outboundTag") != "warp"
                 and "warp-probe-in" not in (r.get("inboundTag") or [])]
        if not any(r.get("outboundTag") == "block" and "geoip:private" in r.get("ip", []) for r in rules):
            rules.insert(0, {"type": "field", "ip": ["geoip:private"], "outboundTag": "block"})
        if mode != "off":
            rules.append({"type": "field", "inboundTag": ["warp-probe-in"], "outboundTag": "warp"})
            if mode == "ipv4_warp":
                rules.append({"type": "field", "ip": ["0.0.0.0/0"], "outboundTag": "warp"})
            elif mode == "ipv6_warp":
                rules.append({"type": "field", "ip": ["::/0"], "outboundTag": "warp"})
            elif mode == "all":
                rules.append({"type": "field", "network": "tcp,udp", "outboundTag": "warp"})
            elif domains or keywords:
                rules.append({"type": "field", "domain": [f"domain:{d}" for d in domains] + keywords, "outboundTag": "warp"})
        routing["domainStrategy"] = "IPIfNonMatch" if mode != "off" else "AsIs"
        routing["rules"] = rules
        candidates[xr_path] = cfg
        if os.path.exists("/usr/local/bin/xray"):
            active_services.append(("ac-xray", ["/usr/local/bin/xray", "run", "-test"]))

    sb_path = os.path.join(base, "sing-box.json")
    if os.path.isfile(sb_path):
        with open(sb_path, encoding="utf-8") as stream:
            cfg = json.load(stream)
        route = cfg.setdefault("route", {})
        rules = [r for r in route.get("rules", [])
                 if r.get("outbound") != "warp-out"
                 and "warp-probe-in" not in (r.get("inbound") or [])]
        if mode != "off":
            rules.append({"inbound": ["warp-probe-in"], "outbound": "warp-out"})
            if mode == "all":
                route["final"] = "warp-out"
            else:
                route["final"] = "direct"
            if mode == "ipv4_warp":
                rules.append({"ip_cidr": ["0.0.0.0/0"], "outbound": "warp-out"})
            elif mode == "ipv6_warp":
                rules.append({"ip_cidr": ["::/0"], "outbound": "warp-out"})
            elif mode not in {"all", "off"} and (domains or keywords):
                rule = {"outbound": "warp-out"}
                if domains:
                    rule["domain_suffix"] = domains
                if keywords:
                    rule["domain_keyword"] = keywords
                rules.append(rule)
        else:
            route["final"] = "direct"
        route["rules"] = rules
        candidates[sb_path] = cfg
        if os.path.exists("/usr/local/bin/sing-box"):
            active_services.append(("ac-singbox", ["/usr/local/bin/sing-box", "check"]))

    # Hot-switch a split-credential deployment: inject each core's own
    # credential into its candidate config so the split takes effect
    # immediately (not only on the next deploy). A missing or unreadable
    # split file leaves the config's existing credential alone.
    if mode != "off":
        for cfg_path, is_xray, cred_file in (
            (xr_path, True, os.path.join(base, "warp_xr.json")),
            (sb_path, False, os.path.join(base, "warp_sb.json")),
        ):
            if cfg_path not in candidates or not os.path.isfile(cred_file):
                continue
            try:
                with open(cred_file, encoding="utf-8") as stream:
                    _inject_warp_cred(candidates[cfg_path], is_xray, json.load(stream))
            except Exception:
                print(f"[WARN] {cred_file} 读取失败，沿用配置中已有 WARP 凭据", file=sys.stderr)

    # Validate every candidate before touching live configuration.
    temp_paths = {}
    try:
        for path, cfg in candidates.items():
            temp = _atomic_json_temp(path, cfg)
            temp_paths[path] = temp
            binary = "/usr/local/bin/xray" if path == xr_path else "/usr/local/bin/sing-box"
            args = [binary, "run", "-test", "-c", temp] if path == xr_path else [binary, "check", "-c", temp]
            if os.path.exists(binary):
                subprocess.run(args, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=30)
    except Exception as exc:
        raise SystemExit(f"[ERR] WARP 候选配置校验失败，未修改现有配置: {exc}")
    finally:
        for temp in temp_paths.values():
            try:
                os.remove(temp)
            except OSError:
                pass

    def _read_bytes(p: str) -> bytes:
        with open(p, "rb") as f:
            return f.read()
    backups = {path: _read_bytes(path) for path in candidates}
    backups[state_path] = _read_bytes(state_path)
    try:
        for path, cfg in candidates.items():
            _atomic_bytes(path, json.dumps(cfg, indent=2, ensure_ascii=False).encode("utf-8"))
        _atomic_bytes(state_path, json.dumps(next_state, indent=2, ensure_ascii=False).encode("utf-8"))
        for idx, (service, _) in enumerate(active_services):
            active = subprocess.run(["systemctl", "is-active", "--quiet", service], check=False).returncode == 0
            if active:
                if idx > 0:
                    time.sleep(2)  # stagger restarts so both cores never handshake the same second
                subprocess.run(["systemctl", "restart", service], check=True, timeout=45)
                subprocess.run(["systemctl", "is-active", "--quiet", service], check=True, timeout=10)
        if mode == "off":
            # disable --now: a reboot must not revive the watchdog to
            # restart cores whose WARP was deliberately switched off.
            subprocess.run(["systemctl", "disable", "--now", "ac-warp-watchdog"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        else:
            unit_check = subprocess.run(["systemctl", "list-unit-files", "ac-warp-watchdog.service"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, check=False)
            if "ac-warp-watchdog.service" in (unit_check.stdout or ""):
                subprocess.run(["systemctl", "enable", "--now", "ac-warp-watchdog"], check=True, timeout=20)
                subprocess.run(["systemctl", "is-active", "--quiet", "ac-warp-watchdog"], check=True, timeout=10)
    except Exception as exc:
        for path, payload in backups.items():
            try:
                _atomic_bytes(path, payload)
            except Exception:
                pass
        for service, _ in active_services:
            subprocess.run(["systemctl", "restart", service], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        raise SystemExit(f"[ERR] WARP 热切换失败，已尝试回滚原配置: {exc}")

    if mode != "off":
        targets = (
            (40000, "ac-singbox", sb_path, False, os.path.join(base, "warp_sb.json")),
            (40001, "ac-xray", xr_path, True, os.path.join(base, "warp_xr.json")),
        )
        for port, service, cfg_path, is_xray, cred_path in targets:
            active = subprocess.run(["systemctl", "is-active", "--quiet", service], check=False).returncode == 0
            if not active:
                continue
            if _probe_warp_ready(port, timeout=25):
                continue
            print(f"[WARN] WARP 探针 {port} 首轮未通，正在重启 {service} 重试...", file=sys.stderr)
            subprocess.run(["systemctl", "restart", service], check=False, timeout=45)
            time.sleep(3)
            if _probe_warp_ready(port, timeout=25):
                continue
            print(f"[WARN] WARP 探针 {port} 仍未就绪，尝试为 {service} 申请独立新凭据兜底...", file=sys.stderr)
            new_cred = _refresh_core_warp_credential(cred_path)
            if new_cred and cfg_path in candidates:
                _inject_warp_cred(candidates[cfg_path], is_xray, new_cred)
                _atomic_bytes(cfg_path, json.dumps(candidates[cfg_path], indent=2, ensure_ascii=False).encode("utf-8"))
                subprocess.run(["systemctl", "restart", service], check=False, timeout=45)
                time.sleep(3)
                if _probe_warp_ready(port, timeout=25):
                    print(f"[OK] {service} 独立新凭据切换并探测恢复成功", file=sys.stderr)
                    continue
            print(f"[WARN] WARP 探针 {port} 暂未就绪，Watchdog 将继续后台守护恢复", file=sys.stderr)

    print(f"[OK] 原生 WARP 分流已热切换为: {mode}")


def toggle_argo(action: str):
    if action != "off":
        raise SystemExit("用法: apply_cfg.py --toggle-argo off")
    subprocess.run(["systemctl", "disable", "--now", "ac-argo"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
    for fpath in [
        "/etc/systemd/system/ac-argo.service",
        "/etc/aethercore/argo_domain",
        "/etc/aethercore/argo.token",
        "/var/log/aethercore/argo.log",
    ]:
        try:
            os.remove(fpath)
        except OSError:
            pass
    subprocess.run(["systemctl", "daemon-reload"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)

    raw_path = "/etc/aethercore/raw_cfg.json"
    if os.path.exists(raw_path):
        with open(raw_path, encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data.get("argo"), dict):
            data["argo"]["enabled"] = False
        if isinstance(data.get("features"), dict) and isinstance(data["features"].get("argo"), dict):
            data["features"]["argo"]["enabled"] = False
            data["features"]["argo"]["token"] = ""
        if isinstance(data.get("f"), dict) and isinstance(data["f"].get("argo"), dict):
            data["f"]["argo"]["enabled"] = False
            data["f"]["argo"]["token"] = ""
        atomic_write_json(raw_path, data)
        encoded = base64.urlsafe_b64encode(json.dumps(data, separators=(",", ":")).encode("utf-8")).decode("ascii").rstrip("=")
        render_from_cfg(encoded, "/etc/aethercore/deploy.sh")
        subprocess.run(["chmod", "+x", "/etc/aethercore/deploy.sh"], check=False)
        subprocess.run(["bash", "/etc/aethercore/deploy.sh"], check=True)
        print("[OK] 已彻底关闭 Argo 隧道，原 Argo 端口协议已自动恢复 TLS 并更新订阅")
    else:
        print("[OK] 已停止并清理 ac-argo 服务")


def _x25519_pubkey(priv: str, binary: str, args: list, use_stdin: bool = False) -> str:
    try:
        proc = subprocess.run([binary] + args, input=priv if use_stdin else None,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                              text=True, timeout=15)
    except (OSError, subprocess.SubprocessError):
        return ""
    if proc.returncode != 0:
        return ""
    for line in proc.stdout.splitlines():
        m = re.search(r"(?:Password \(PublicKey\)|PublicKey|Public key):\s*([A-Za-z0-9_-]{43})", line)
        if m:
            return m.group(1)
    return ""


def _derive_reality_pub(priv: str, core: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", priv or ""):
        return ""
    # sing-box documents no --private-key flag on `generate
    # reality-keypair` (checked Dec 2026 against sing-box docs and
    # third-party guides): the only documented way to recompute a public
    # key from a kept private key is `xray x25519 -i`. Same X25519 math
    # either way, so both cores derive through xray; when xray is absent
    # the caller keeps the stale value and warns, as before.
    if shutil.which("xray"):
        return _x25519_pubkey(priv, "xray", ["x25519", "-i", priv])
    return ""


def _live_reality_privs(base: str = "/etc/aethercore") -> dict:
    privs = {}
    xr_path = os.path.join(base, "xray.json")
    if os.path.isfile(xr_path):
        try:
            with open(xr_path, encoding="utf-8") as f:
                cfg = json.load(f)
            for ib in cfg.get("inbounds", []):
                priv = (ib.get("streamSettings", {}).get("realitySettings", {}) or {}).get("privateKey", "")
                if priv:
                    privs["xray"] = priv
                    break
        except Exception:
            pass
    sb_path = os.path.join(base, "sing-box.json")
    if os.path.isfile(sb_path):
        try:
            with open(sb_path, encoding="utf-8") as f:
                cfg = json.load(f)
            for ib in cfg.get("inbounds", []):
                priv = ((ib.get("tls", {}) or {}).get("reality", {}) or {}).get("private_key", "")
                if priv:
                    privs["singbox"] = priv
                    break
        except Exception:
            pass
    return privs


def refresh_argo_sub(new_domain: str, base: str = "/etc/aethercore"):
    if not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", new_domain) or ".." in new_domain:
        raise SystemExit("[ERR] Argo 域名格式无效")
    vars_path = os.path.join(base, "sub", "vars.json")
    nodes_tpl = os.path.join(base, "sub", "nodes.tpl")
    if not os.path.exists(vars_path) or not os.path.exists(nodes_tpl):
        return
    with open(vars_path, encoding="utf-8") as f:
        repl = json.load(f)
    repl["__ARGO_DOMAIN__"] = new_domain
    for core, key in (("xray", "__XR_REALITY_PUB__"), ("singbox", "__SB_REALITY_PUB__")):
        priv = _live_reality_privs(base).get(core, "")
        if not priv:
            continue
        pub = _derive_reality_pub(priv, core)
        if pub:
            if repl.get(key) != pub:
                repl[key] = pub
                print(f"[WARN] 订阅 Reality 公钥与服务端私钥不一致，已按服务端私钥重新派生 ({core})")
            key_file = os.path.join(base, "xr_reality.key" if core == "xray" else "sb_reality.key")
            if not os.path.isfile(key_file):
                try:
                    _atomic_bytes(key_file, f"{priv}\n{pub}\n".encode("utf-8"), 0o600)
                except OSError:
                    pass
        else:
            print(f"[WARN] 无法从服务端私钥派生 Reality 公钥 ({core})，订阅沿用 vars.json 旧值")
    atomic_write_json(vars_path, repl)

    def sub_text(s: str) -> str:
        for k, v in repl.items():
            s = s.replace(k, v)
        return s

    def render(src: str, dst: str, is_nodes: bool = False) -> str:
        with open(src, encoding="utf-8") as f:
            txt = f.read()
        if is_nodes:
            out_lines = []
            for line in txt.splitlines():
                if line.startswith("vmess://"):
                    try:
                        raw = line[8:].strip()
                        obj = json.loads(base64.b64decode(raw + "=" * ((4 - len(raw) % 4) % 4)).decode())
                        # Substitute placeholders in every string field
                        # (path, alpn, etc. can carry them too, not only
                        # add/host/sni/ps), so a refreshed Argo domain or
                        # cert domain never leaves a literal placeholder.
                        for fld in list(obj.keys()):
                            if isinstance(obj.get(fld), str):
                                obj[fld] = sub_text(obj[fld])
                        out_lines.append("vmess://" + base64.b64encode(json.dumps(obj, separators=(",", ":")).encode()).decode())
                        continue
                    except Exception:
                        pass
                out_lines.append(sub_text(line))
            txt = "\n".join(out_lines) + ("\n" if txt.endswith("\n") else "")
        else:
            txt = sub_text(txt)
        _atomic_bytes(dst, txt.encode("utf-8"), 0o600)
        return txt

    nodes_txt = render(os.path.join(base, "sub", "nodes.tpl"), os.path.join(base, "nodes.txt"), is_nodes=True)
    render(os.path.join(base, "sub", "clash.tpl"), os.path.join(base, "sub", "clash.yaml"))
    render(os.path.join(base, "sub", "singbox.tpl"), os.path.join(base, "sub", "singbox.json"))
    _atomic_bytes(os.path.join(base, "sub", "base64.txt"), base64.b64encode(nodes_txt.encode()), 0o600)
    print(f"[OK] Argo 临时域名已自动刷新为 {new_domain} 并同步更新全部订阅")


def ensure_node_and_js():
    # Always refresh remote modules when running in remote mode. A local ZIP
    # install instead copies the exact bundled modules and records that mode
    # so later CLI operations do not silently replace them with stale main.
    has_node = subprocess.run(["which", "node"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
    print("[*] Preparing Node.js runtime and AetherCore generator modules...", flush=True)
    if not has_node:
        for mgr, cmd in [
            ("apt-get", ["apt-get", "install", "-y", "-qq", "nodejs"]),
            ("dnf", ["dnf", "install", "-y", "-q", "nodejs"]),
            ("yum", ["yum", "install", "-y", "-q", "nodejs"]),
        ]:
            if subprocess.run(["which", mgr], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
                subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
                break
    if subprocess.run(["which", "node"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode != 0:
        raise SystemExit("[ERR] 无法自动安装 nodejs，请使用完整部署脚本或手动安装 Node.js。")

    js_files = [
        "state.js", "utils.js", "validator.js", "protocols/registry.js",
        "protocols/xray/reality.js", "protocols/xray/cdn.js", "protocols/xray/classic.js",
        "protocols/singbox/quic.js", "protocols/singbox/reality-tls.js", "protocols/singbox/edge.js",
        "features/kernel.js", "features/cert.js", "features/warp.js", "features/argo.js", "features/port-hop.js",
        "generators/cmdline.js", "generators/node-links.js", "generators/clash.js",
        "generators/singbox-sub.js", "generators/aggregate.js", "generators/sub-server.js", "generators/bash.js",
    ]
    install_root = "/opt/aethercore/web/js"
    os.makedirs(install_root, mode=0o700, exist_ok=True)
    mode_path = "/etc/aethercore/source_mode"
    repo_path = "/etc/aethercore/source_repo"
    ref_path = "/etc/aethercore/source_ref"
    source_mode = ""
    if os.path.isfile(mode_path):
        with open(mode_path, encoding="utf-8") as stream:
            source_mode = stream.read().strip()
    stored_repo = open(repo_path, encoding="utf-8").read().strip() if os.path.isfile(repo_path) else ""
    stored_ref = open(ref_path, encoding="utf-8").read().strip() if os.path.isfile(ref_path) else ""
    if source_mode.startswith("remote:") and not stored_ref:
        stored_ref = source_mode.split(":", 1)[1]
    local_source = os.environ.get("AC_LOCAL_SOURCE")
    if local_source:
        if not os.path.isdir(local_source):
            raise SystemExit("[ERR] AC_LOCAL_SOURCE 目录不存在")
        for rel in js_files:
            src = os.path.join(local_source, rel)
            if not os.path.isfile(src):
                raise SystemExit(f"[ERR] 本地源码缺少生成器模块: {rel}")
            dst = os.path.join(install_root, rel)
            os.makedirs(os.path.dirname(dst), mode=0o700, exist_ok=True)
            shutil.copy2(src, dst)
        with open(mode_path, "w", encoding="utf-8") as stream:
            stream.write("local\n")
        os.chmod(mode_path, 0o600)
        return

    if source_mode == "local" and os.environ.get("AC_FORCE_REMOTE") != "1":
        missing = [rel for rel in js_files if not os.path.isfile(os.path.join(install_root, rel))]
        if missing:
            raise SystemExit("[ERR] 本地安装的生成器文件不完整，请重新运行 ZIP 包中的 install.sh。")
        return

    repo = os.environ.get("AC_REPO") or stored_repo or "VeloxSpace/AetherCore"
    ref = os.environ.get("AC_REF") or stored_ref or "main"
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}", repo):
        raise SystemExit("[ERR] AC_REPO 格式无效")
    if not re.fullmatch(r"[A-Za-z0-9._/-]{1,128}", ref) or ".." in ref:
        raise SystemExit("[ERR] AC_REF 格式无效")
    raw_base = f"https://raw.githubusercontent.com/{repo}/{ref}/web/js"
    for rel in js_files:
        dst = os.path.join(install_root, rel)
        os.makedirs(os.path.dirname(dst), mode=0o700, exist_ok=True)
        subprocess.run(["curl", "-fsSL", "-o", dst, f"{raw_base}/{rel}"], check=True)
    for path, value in ((mode_path, "remote"), (repo_path, repo), (ref_path, ref)):
        with open(path, "w", encoding="utf-8") as stream:
            stream.write(value + "\n")
        os.chmod(path, 0o600)


def _keep_live_sub_token(data: dict, b64url: str, state_path: str = "/etc/aethercore/state.json") -> str:
    # Redeploy keeps the live subscription token: a pasted command may
    # carry a stale or empty token. Fresh installs use the command token.
    try:
        with open(state_path, encoding="utf-8") as stream:
            kept = json.load(stream).get("sub", {}).get("token", "")
    except Exception:
        kept = ""
    if kept and re.fullmatch(r"[A-Za-z0-9._~-]{16,128}", kept):
        feat = data.get("f")
        if isinstance(feat, dict) and isinstance(feat.get("sub"), dict):
            feat["sub"]["token"] = kept
            return base64.urlsafe_b64encode(json.dumps(data, separators=(",", ":")).encode("utf-8")).decode("ascii").rstrip("=")
    return b64url


def render_from_cfg(b64url: str, out_path: str):
    if not shutil.which("systemctl") or not os.path.isdir("/run/systemd/system"):
        raise SystemExit("[ERR] 当前系统未运行 systemd；AetherCore 当前版本不支持 OpenRC/Alpine")
    data = decode_cfg(b64url)
    b64url = _keep_live_sub_token(data, b64url)
    os.makedirs("/etc/aethercore", mode=0o700, exist_ok=True)
    os.chmod("/etc/aethercore", 0o700)
    atomic_write_json("/etc/aethercore/raw_cfg.json", data)
    ensure_node_and_js()
    tmp_out = f"{out_path}.tmp.{os.getpid()}"
    js = f"""
    const fs = require('fs');
    for (const f of [
      'state.js','utils.js','validator.js',
      'protocols/registry.js',
      'protocols/xray/reality.js','protocols/xray/cdn.js','protocols/xray/classic.js',
      'protocols/singbox/quic.js','protocols/singbox/reality-tls.js','protocols/singbox/edge.js',
      'features/kernel.js','features/cert.js','features/warp.js','features/argo.js','features/port-hop.js',
      'generators/cmdline.js','generators/node-links.js','generators/clash.js','generators/singbox-sub.js','generators/aggregate.js','generators/sub-server.js','generators/bash.js'
    ]) require('/opt/aethercore/web/js/' + f);
    const imported = AetherCore.generators.cmdline.importCommand("AC_CFG='{b64url}'");
    if (!imported.ok) throw new Error(imported.error || "AC_CFG import failed");
    const diagnostics = AetherCore.validate(AetherCore.state);
    if (diagnostics.errors.length) throw new Error(diagnostics.errors.join("; "));
    fs.writeFileSync({json.dumps(tmp_out)}, AetherCore.generators.bash.generate(AetherCore.state), {{mode: 0o700}});
    """
    try:
        subprocess.run(["node", "-e", js], check=True)
    except Exception:
        try: os.remove(tmp_out)
        except OSError: pass
        raise
    os.chmod(tmp_out, 0o700)
    os.replace(tmp_out, out_path)
    os.chmod(out_path, 0o700)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--cfg")
    p.add_argument("--cfg-env", action="store_true", help="Read AC_CFG from environment to keep secrets out of argv")
    p.add_argument("--out", default="/etc/aethercore/deploy.sh")
    p.add_argument("--switch-warp")
    p.add_argument("--toggle-argo")
    p.add_argument("--refresh-argo-sub")
    args = p.parse_args()
    if args.switch_warp:
        switch_warp_mode(args.switch_warp)
    elif args.toggle_argo:
        toggle_argo(args.toggle_argo)
    elif args.refresh_argo_sub:
        refresh_argo_sub(args.refresh_argo_sub)
    elif args.cfg_env:
        render_from_cfg(os.environ.get("AC_CFG", ""), args.out)
    elif args.cfg:
        render_from_cfg(args.cfg, args.out)
    else:
        p.print_help()


if __name__ == "__main__":
    main()
