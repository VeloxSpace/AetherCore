#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2026 VeloxSpace
"""AetherCore — Server-side AC_CFG decoder, atomic config writer & WARP switcher."""
import argparse
import base64
import glob
import json
import os
import subprocess

APP_RULES = {
    "openai":  (["openai.com", "chatgpt.com", "oaistatic.com", "oaiusercontent.com", "ai.com", "auth0.com"], ["openai", "chatgpt"]),
    "gemini":  (["gemini.google.com", "gemini.google", "gemini.gstatic.com", "bard.google.com", "deepmind.com", "deepmind.google", "generativeai.google", "generativelanguage.googleapis.com", "aistudio.google.com"], []),
    "claude":  (["anthropic.com", "claude.ai"], ["claude"]),
    "netflix": (["netflix.com", "netflix.net", "nflxvideo.net", "nflximg.net", "nflxext.com", "nflxso.net"], ["netflix"]),
    "disney":  (["disneyplus.com", "disney.com", "dssott.com", "bamgrid.com"], ["disneyplus"]),
    "tiktok":  (["tiktok.com", "tiktokv.com", "tiktokcdn.com", "byteoversea.com", "musical.ly"], ["tiktok"]),
    "youtube": (["youtube.com", "youtu.be", "googlevideo.com", "ytimg.com", "youtube-nocookie.com"], ["youtube", "googlevideo"]),
    "meta":    (["instagram.com", "cdninstagram.com", "facebook.com", "fb.com", "fb.me", "fbcdn.net", "threads.net", "meta.com", "meta.ai"], ["instagram", "facebook"]),
    "xreddit": (["twitter.com", "x.com", "twimg.com", "reddit.com", "redditmedia.com"], ["twitter", "reddit"]),
    "prime":   (["primevideo.com", "amazonvideo.com", "spotify.com", "scdn.co", "spotifycdn.com"], ["primevideo", "spotify"]),
    "google":  (["google.com", "googleapis.com", "gstatic.com", "googleusercontent.com", "android.com", "goog", "g.co", "goo.gl", "ggpht.com", "xn--ngstr-lra8j.com", "recaptcha.net"], ["google", "gmail", "gstatic", "googleapis"]),
}


def atomic_write_json(path: str, data: dict):
    tmp = f"{path}.tmp.{os.getpid()}"
    if os.path.exists(path):
        import time, shutil
        bak = f"{path}.bak.{int(time.time())}"
        shutil.copy2(path, bak)
        baks = sorted(glob.glob(f"{path}.bak.*"), reverse=True)
        for old in baks[10:]:
            try:
                os.remove(old)
            except OSError:
                pass
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def decode_cfg(b64url: str) -> dict:
    pad = "=" * ((4 - len(b64url) % 4) % 4)
    return json.loads(base64.urlsafe_b64decode(b64url + pad).decode("utf-8"))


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


def switch_warp_mode(mode: str):
    state_path = "/etc/aethercore/state.json"
    if not os.path.exists(state_path):
        raise SystemExit("未找到 /etc/aethercore/state.json，请先部署 AetherCore")
    state = json.load(open(state_path))
    warp = state.setdefault("warp", {})
    if mode == "off":
        warp["enabled"] = False
    else:
        if not os.path.exists("/etc/aethercore/warp.json"):
            raise SystemExit("未检测到 /etc/aethercore/warp.json，请先在安装时启用原生 WARP")
        warp["enabled"] = True
        warp["mode"] = mode
    atomic_write_json(state_path, state)

    domains, kws = collect_warp_rules(warp)
    xr_path = "/etc/aethercore/xray.json"
    if os.path.exists(xr_path):
        xcfg = json.load(open(xr_path))
        rules = [{"type": "field", "ip": ["geoip:private"], "outboundTag": "block"}]
        if warp["enabled"]:
            if mode == "ipv4_warp":
                rules.append({"type": "field", "ip": ["0.0.0.0/0"], "outboundTag": "warp"})
            elif mode == "ipv6_warp":
                rules.append({"type": "field", "ip": ["::/0"], "outboundTag": "warp"})
            elif mode == "all":
                rules.append({"type": "field", "network": "tcp,udp", "outboundTag": "warp"})
            elif domains or kws:
                rules.append({"type": "field", "domain": [f"domain:{d}" for d in domains] + kws, "outboundTag": "warp"})
        xcfg["routing"] = {"domainStrategy": "IPIfNonMatch" if warp["enabled"] else "AsIs", "rules": rules}
        atomic_write_json(xr_path, xcfg)
        subprocess.run(["systemctl", "restart", "ac-xray"], check=False)

    sb_path = "/etc/aethercore/sing-box.json"
    if os.path.exists(sb_path):
        scfg = json.load(open(sb_path))
        has_ep = bool(scfg.get("endpoints"))
        rules = [{"action": "sniff"}] if has_ep else []
        if has_ep and warp.get("googleV6Resolve", True):
            rules.append({"domain_suffix": ["gemini.google.com", "gemini.google", "aistudio.google.com", "generativelanguage.googleapis.com"], "action": "resolve", "strategy": "prefer_ipv6"})
        rules.append({"inbound": ["warp-probe-in"], "outbound": "warp-out"})
        rules.append({"ip_is_private": True, "action": "reject"} if has_ep else {"ip_is_private": True, "outbound": "block"})
        final = "direct"
        if warp["enabled"]:
            if mode == "ipv4_warp":
                rules.append({"ip_cidr": ["0.0.0.0/0"], "outbound": "warp-out"})
            elif mode == "ipv6_warp":
                rules.append({"ip_cidr": ["::/0"], "outbound": "warp-out"})
            elif mode == "all":
                final = "warp-out"
            elif domains or kws:
                r = {"outbound": "warp-out"}
                if domains:
                    r["domain_suffix"] = domains
                if kws:
                    r["domain_keyword"] = kws
                rules.append(r)
        scfg["route"] = {"rules": rules, "final": final}
        atomic_write_json(sb_path, scfg)
        subprocess.run(["systemctl", "restart", "ac-singbox"], check=False)

    if mode == "off":
        subprocess.run(["systemctl", "stop", "ac-warp-watchdog"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
    else:
        subprocess.run(["systemctl", "restart", "ac-warp-watchdog"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)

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
        data = json.load(open(raw_path))
        if isinstance(data.get("argo"), dict):
            data["argo"]["enabled"] = False
        if isinstance(data.get("features"), dict) and isinstance(data["features"].get("argo"), dict):
            data["features"]["argo"]["enabled"] = False
        atomic_write_json(raw_path, data)
        encoded = base64.urlsafe_b64encode(json.dumps(data, separators=(",", ":")).encode("utf-8")).decode("ascii").rstrip("=")
        render_from_cfg(encoded, "/etc/aethercore/deploy.sh")
        subprocess.run(["chmod", "+x", "/etc/aethercore/deploy.sh"], check=False)
        subprocess.run(["bash", "/etc/aethercore/deploy.sh"], check=True)
        print("[OK] 已彻底关闭 Argo 隧道，原 Argo 端口协议已自动恢复 TLS 并更新订阅")
    else:
        print("[OK] 已停止并清理 ac-argo 服务")


def refresh_argo_sub(new_domain: str):
    vars_path = "/etc/aethercore/sub/vars.json"
    if not os.path.exists(vars_path) or not os.path.exists("/etc/aethercore/sub/nodes.tpl"):
        return
    repl = json.load(open(vars_path))
    repl["__ARGO_DOMAIN__"] = new_domain
    atomic_write_json(vars_path, repl)

    def sub_text(s: str) -> str:
        for k, v in repl.items():
            s = s.replace(k, v)
        return s

    def render(src: str, dst: str, is_nodes: bool = False) -> str:
        txt = open(src).read()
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
        open(dst, "w").write(txt)
        return txt

    nodes_txt = render("/etc/aethercore/sub/nodes.tpl", "/etc/aethercore/nodes.txt", is_nodes=True)
    render("/etc/aethercore/sub/clash.tpl", "/etc/aethercore/sub/clash.yaml")
    render("/etc/aethercore/sub/singbox.tpl", "/etc/aethercore/sub/singbox.json")
    open("/etc/aethercore/sub/base64.txt", "w").write(base64.b64encode(nodes_txt.encode()).decode())
    print(f"[OK] Argo 临时域名已自动刷新为 {new_domain} 并同步更新全部订阅")


def ensure_node_and_js():
    # Always re-download the generator modules: a stale copy under
    # /opt/aethercore/web/js must never shadow a fixed upstream generator.
    # (An earlier existence check skipped the download whenever bash.js was
    # already present, so fixed generators never took effect on re-run.)
    has_node = subprocess.run(["which", "node"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
    print("[*] Preparing Node.js runtime and AetherCore generator modules...", flush=True)
    if not has_node:
        for mgr, cmd in [
            ("apt-get", ["apt-get", "install", "-y", "-qq", "nodejs"]),
            ("dnf", ["dnf", "install", "-y", "-q", "nodejs"]),
            ("yum", ["yum", "install", "-y", "-q", "nodejs"]),
            ("apk", ["apk", "add", "--no-cache", "nodejs"]),
        ]:
            if subprocess.run(["which", mgr], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
                subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
                break
    if subprocess.run(["which", "node"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode != 0:
        raise SystemExit("[ERR] 无法自动安装 nodejs，请使用面板「完整离线脚本」模式部署。")

    repo = os.environ.get("AC_REPO") or "VeloxSpace/AetherCore"
    raw_base = f"https://raw.githubusercontent.com/{repo}/main/web/js"
    js_files = [
        "state.js", "utils.js", "validator.js", "protocols/registry.js",
        "protocols/xray/reality.js", "protocols/xray/cdn.js", "protocols/xray/classic.js",
        "protocols/singbox/quic.js", "protocols/singbox/reality-tls.js", "protocols/singbox/edge.js",
        "features/kernel.js", "features/cert.js", "features/warp.js", "features/argo.js", "features/port-hop.js",
        "generators/cmdline.js", "generators/node-links.js", "generators/clash.js",
        "generators/singbox-sub.js", "generators/aggregate.js", "generators/sub-server.js", "generators/bash.js",
    ]
    for rel in js_files:
        dst = f"/opt/aethercore/web/js/{rel}"
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        subprocess.run(["curl", "-fsSL", "-o", dst, f"{raw_base}/{rel}"], check=True)


def render_from_cfg(b64url: str, out_path: str):
    data = decode_cfg(b64url)
    os.makedirs("/etc/aethercore", exist_ok=True)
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
    AetherCore.generators.cmdline.importCommand("AC_CFG='{b64url}'");
    fs.writeFileSync({json.dumps(tmp_out)}, AetherCore.generators.bash.generate(AetherCore.state));
    """
    subprocess.run(["node", "-e", js], check=True)
    os.replace(tmp_out, out_path)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--cfg")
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
    elif args.cfg:
        render_from_cfg(args.cfg, args.out)
    else:
        p.print_help()


if __name__ == "__main__":
    main()
