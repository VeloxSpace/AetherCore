#!/usr/bin/env python3
"""AetherCore — Server-side AC_CFG decoder & live WARP routing switcher."""
import argparse
import base64
import json
import os
import subprocess

AI_DOMAINS = [
    "openai.com", "chatgpt.com", "oaistatic.com", "oaiusercontent.com", "auth0.com",
    "anthropic.com", "claude.ai", "gemini.google.com", "generativelanguage.googleapis.com",
    "aistudio.google.com", "bard.google.com", "perplexity.ai", "copilot.microsoft.com",
    "x.ai", "grok.com", "cursor.com", "cursor.sh", "groq.com", "meta.ai",
]
STREAM_DOMAINS = [
    "netflix.com", "netflix.net", "nflxvideo.net", "nflximg.net", "nflxext.com", "nflxso.net",
    "disneyplus.com", "dssott.com", "bamgrid.com", "youtube.com", "googlevideo.com",
    "ytimg.com", "youtu.be", "hulu.com", "max.com", "hbomax.com", "primevideo.com",
    "twitch.tv", "bahamut.com.tw", "gamer.com.tw", "dmm.co.jp", "abema.tv",
]


def decode_cfg(b64url: str) -> dict:
    pad = "=" * ((4 - len(b64url) % 4) % 4)
    return json.loads(base64.urlsafe_b64decode(b64url + pad).decode("utf-8"))


def collect_warp_domains(warp: dict) -> list:
    mode = warp.get("mode", "ai_stream")
    domains = []
    if mode == "ai_stream":
        domains.extend(AI_DOMAINS + STREAM_DOMAINS)
    elif mode == "ai_only":
        domains.extend(AI_DOMAINS)
    if warp.get("extraGoogle"):
        domains.extend(["google.com", "googleapis.com", "gstatic.com"])
    if warp.get("extraTiktok"):
        domains.extend(["tiktok.com", "tiktokv.com", "tiktokcdn.com", "musical.ly"])
    if warp.get("extraSpotify"):
        domains.extend(["spotify.com", "scdn.co", "spotifycdn.com"])
    for item in (warp.get("customDomains") or "").replace(",", " ").split():
        clean = item.strip().lstrip(".")
        if clean:
            domains.append(clean)
    return list(dict.fromkeys(domains))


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
    json.dump(state, open(state_path, "w"), indent=2)

    domains = collect_warp_domains(warp)
    xr_path = "/etc/aethercore/xray.json"
    if os.path.exists(xr_path):
        xcfg = json.load(open(xr_path))
        rules = [{"type": "field", "ip": ["geoip:private"], "outboundTag": "block"}]
        if warp["enabled"]:
            if domains and mode not in ("all", "ipv4_warp", "ipv6_warp"):
                rules.append({"type": "field", "domain": [f"domain:{d}" for d in domains], "outboundTag": "warp"})
            elif mode == "ipv4_warp":
                rules.append({"type": "field", "ip": ["0.0.0.0/0"], "outboundTag": "warp"})
            elif mode == "ipv6_warp":
                rules.append({"type": "field", "ip": ["::/0"], "outboundTag": "warp"})
            elif mode == "all":
                rules.append({"type": "field", "network": "tcp,udp", "outboundTag": "warp"})
        xcfg["routing"] = {"domainStrategy": "IPIfNonMatch" if warp["enabled"] else "AsIs", "rules": rules}
        json.dump(xcfg, open(xr_path, "w"), indent=2)
        subprocess.run(["systemctl", "restart", "ac-xray"], check=False)

    sb_path = "/etc/aethercore/sing-box.json"
    if os.path.exists(sb_path):
        scfg = json.load(open(sb_path))
        has_ep = bool(scfg.get("endpoints"))
        rules = [{"ip_is_private": True, "action": "reject"} if has_ep else {"ip_is_private": True, "outbound": "block"}]
        final = "direct"
        if warp["enabled"]:
            if domains and mode not in ("all", "ipv4_warp", "ipv6_warp"):
                rules.append({"domain_suffix": domains, "outbound": "warp-out"})
            elif mode == "ipv4_warp":
                rules.append({"ip_cidr": ["0.0.0.0/0"], "outbound": "warp-out"})
            elif mode == "ipv6_warp":
                rules.append({"ip_cidr": ["::/0"], "outbound": "warp-out"})
            elif mode == "all":
                final = "warp-out"
        scfg["route"] = {"rules": rules, "final": final}
        json.dump(scfg, open(sb_path, "w"), indent=2)
        subprocess.run(["systemctl", "restart", "ac-singbox"], check=False)

    print(f"[OK] 原生 WARP 分流已热切换为: {mode}")


def render_from_cfg(b64url: str, out_path: str):
    data = decode_cfg(b64url)
    os.makedirs("/etc/aethercore", exist_ok=True)
    json.dump(data, open("/etc/aethercore/raw_cfg.json", "w"), indent=2)
    if subprocess.run(["which", "node"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0 and os.path.exists("/opt/aethercore/web/js/generators/bash.js"):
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
        fs.writeFileSync({json.dumps(out_path)}, AetherCore.generators.bash.generate(AetherCore.state));
        """
        subprocess.run(["node", "-e", js], check=True)
    else:
        script = f"""#!/usr/bin/env bash
set -euo pipefail
echo "[*] 正在准备 Node.js 运行时与 AetherCore 生成模块..."
if command -v apt-get &>/dev/null; then apt-get install -y -qq nodejs >/dev/null 2>&1 || true
elif command -v dnf &>/dev/null; then dnf install -y -q nodejs >/dev/null 2>&1 || true
elif command -v apk &>/dev/null; then apk add --no-cache nodejs >/dev/null 2>&1 || true
fi
command -v node &>/dev/null || {{ echo "[ERR] 无法安装 nodejs，请使用面板完整离线脚本模式。"; exit 1; }}
REPO_RAW="https://raw.githubusercontent.com/${{AC_REPO:-VeloxSpace/AetherCore}}/main/web/js"
mkdir -p /opt/aethercore/web/js/{{protocols/xray,protocols/singbox,features,generators}}
for f in state.js utils.js validator.js protocols/registry.js protocols/xray/reality.js protocols/xray/cdn.js protocols/xray/classic.js protocols/singbox/quic.js protocols/singbox/reality-tls.js protocols/singbox/edge.js features/kernel.js features/cert.js features/warp.js features/argo.js features/port-hop.js generators/cmdline.js generators/node-links.js generators/clash.js generators/singbox-sub.js generators/aggregate.js generators/sub-server.js generators/bash.js; do
  curl -fsSL -o "/opt/aethercore/web/js/$f" "${{REPO_RAW}}/$f"
done
python3 /opt/aethercore/server/apply_cfg.py --cfg {json.dumps(b64url)} --out {json.dumps(out_path)}
exec bash {json.dumps(out_path)}
"""
        open(out_path, "w").write(script)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--cfg")
    p.add_argument("--out", default="/etc/aethercore/deploy.sh")
    p.add_argument("--switch-warp")
    args = p.parse_args()
    if args.switch_warp:
        switch_warp_mode(args.switch_warp)
    elif args.cfg:
        render_from_cfg(args.cfg, args.out)
    else:
        p.print_help()


if __name__ == "__main__":
    main()
