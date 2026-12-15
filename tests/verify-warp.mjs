// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
// Topic: warp. WARP routing, credentials, readiness probes and watchdog behaviour.
// Split from the former monolithic tests/verify.mjs by topic; each
// block keeps its original § number and assertions verbatim, and the
// runner executes blocks in original § order. Run via tests/verify.mjs.
import { assert, fs, path, spawnSync, ROOT, JS_DIR, AC, BASH, lintBashScript, shared } from './harness.mjs';

function s05() {
  // 5. All WARP modes
  for (const mode of ['selective', 'ipv4_warp', 'ipv6_warp', 'all', 'custom']) {
    AC.state.features.warp.mode = mode;
    AC.state.features.warp.customDomains = 'example.org';
    const sb = AC.generators.bash.buildSingboxServerConfig(AC.state);
    const xr = AC.generators.bash.buildXrayServerConfig(AC.state);
    if (mode === 'all') {
      assert.equal(sb.route.final, 'warp-out');
      assert.ok(xr.routing.rules.some((r) => r.outboundTag === 'warp' && r.network === 'tcp,udp'));
    } else if (mode === 'ipv4_warp') {
      assert.ok(sb.route.rules.some((r) => r.ip_cidr && r.ip_cidr.includes('0.0.0.0/0')));
    } else if (mode === 'ipv6_warp') {
      assert.ok(sb.route.rules.some((r) => r.ip_cidr && r.ip_cidr.includes('::/0')));
    } else {
      assert.ok(sb.route.rules.some((r) => r.outbound === 'warp-out' && r.domain_suffix && r.domain_suffix.length > 0));
    }
  }

}

function s34() {
  // §34 (v20.3): Gemini + Google/Play WARP domain lists must be filled from vx.
  // 2026-12-11: Pan's vx lists for these two groups were built up by long
  // testing — Gemini 19 domains, Google/Play 26 suffixes + keywords. AetherCore
  // had only 10 Gemini and 11 Google domains, so Play Store downloads could
  // stall halfway (missing gvt*/ggpht/firebase endpoints). The lists are now
  // merged: Gemini 20 (vx 19 + aistudio.google.com, which only AetherCore had),
  // Google/Play 30 suffixes + keywords gvt, 1e100. vx's Google IP CIDR ranges
  // are not carried over: AetherCore WARP rules are domain-based.
  const v203WarpRules = AC.features.warp.collectRules({ mode: 'selective', apps: ['gemini', 'google'], customDomains: '' });
  for (const d of ['geller-pa.googleapis.com', 'proactivebackend-pa.googleapis.com', 'robinfrontend-pa.googleapis.com', 'webchannel-robinfrontend-pa.googleapis.com', 'alkalicore-pa.clients6.google.com', 'firebaseinstallations.googleapis.com', 'accounts.google.com', 'oauth2.googleapis.com', 'googleusercontent.com', 'gstatic.com']) {
    assert.ok(v203WarpRules.domains.includes(d), `Gemini WARP list must include ${d} (from vx)`);
  }
  assert.ok(v203WarpRules.domains.includes('aistudio.google.com'), 'Gemini WARP list must keep aistudio.google.com (AetherCore-only)');
  for (const d of ['ggpht.cn', 'gvt0.com', 'gvt1.com', 'gvt9.com', 'appspot.com', 'firebaseio.com', 'firebaseapp.com', 'web.app', 'app-measurement.com', 'crashlytics.com', 'widevine.com', '1e100.net']) {
    assert.ok(v203WarpRules.domains.includes(d), `Google/Play WARP list must include ${d} (from vx)`);
  }
  assert.ok(v203WarpRules.keywords.includes('gvt'), 'Google/Play WARP keywords must include gvt (from vx)');
  assert.ok(v203WarpRules.keywords.includes('1e100'), 'Google/Play WARP keywords must include 1e100 (from vx)');
  assert.equal(AC.features.warp.APP_RULES.gemini.domains.length, 20, 'Gemini WARP list must be 20 domains after the vx merge');
  assert.equal(AC.features.warp.APP_RULES.google.domains.length, 30, 'Google/Play WARP list must be 30 domains after the vx merge');
  // The merged lists must reach the generated server configs, not just collectRules.
  const v203WarpState = AC.defaultState();
  v203WarpState.serverIp = '192.3.247.22';
  v203WarpState.selectedProtocols = ['xr-vless-reality', 'sb-hysteria2'];
  v203WarpState.features.warp.enabled = true;
  v203WarpState.features.warp.mode = 'selective';
  v203WarpState.features.warp.apps = ['gemini', 'google'];
  const v203WarpXr = AC.generators.bash.buildXrayServerConfig(v203WarpState);
  assert.ok(v203WarpXr.routing.rules.some((r) => r.outboundTag === 'warp' && r.domain && r.domain.includes('domain:gvt1.com')), 'Xray WARP rule must include the vx Google/Play domains');
  const v203WarpSb = AC.generators.bash.buildSingboxServerConfig(v203WarpState);
  assert.ok(v203WarpSb.route.rules.some((r) => r.outbound === 'warp-out' && r.domain_suffix && r.domain_suffix.includes('geller-pa.googleapis.com')), 'sing-box WARP rule must include the vx Gemini domains');
  const v203WarpChangelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(v203WarpChangelog.slice(v203WarpChangelog.indexOf('## [Unreleased]'), v203WarpChangelog.indexOf('## [1.4.4]')).includes('Gemini and Google/Play WARP domain lists completed (v20.3)'), 'Unreleased section must record the v20.3 WARP domain merge');

}

function s48b() {
  const v207CfgSrc = fs.readFileSync(path.join(ROOT, 'server/apply_cfg.py'), 'utf8');
  assert.ok(v207CfgSrc.includes('"alkalimakersuite-pa.clients6.google.com"'), 'server APP_RULES gemini must carry the v20.3 additions');
  assert.ok(v207CfgSrc.includes('"gvt0.com"'), 'server APP_RULES google must carry the Play download endpoints');
  assert.ok(v207CfgSrc.includes('"gvt", "1e100"'), 'server APP_RULES google keywords must include gvt and 1e100');
  shared.v207CfgSrc = v207CfgSrc;
}

function s48g() {
  const v207WarpSrc = fs.readFileSync(path.join(JS_DIR, 'features/warp.js'), 'utf8');
  assert.ok(!v207WarpSrc.includes('api.github.com'), 'warp.js must not call the GitHub API for the wgcf version');
  if (BASH) {
    const v207Sed = spawnSync(BASH.cmd, [...BASH.args.slice(0, -1), '-c', 'printf %s "https://github.com/XTLS/Xray-core/releases/tag/v26.11.9" | sed -n \'s#.*/tag/\\(v[0-9][^/]*\\)$#\\1#p\''], { encoding: 'utf8' });
    assert.strictEqual((v207Sed.stdout || '').trim(), 'v26.11.9', 'the redirect tag extraction must pull v26.11.9 from a tag URL');
    const v207SedSb = spawnSync(BASH.cmd, [...BASH.args.slice(0, -1), '-c', 'printf %s "https://github.com/SagerNet/sing-box/releases/tag/v1.14.9" | sed -n \'s#.*/tag/v\\([0-9][^/]*\\)$#\\1#p\''], { encoding: 'utf8' });
    assert.strictEqual((v207SedSb.stdout || '').trim(), '1.14.9', 'the redirect tag extraction must pull 1.14.9 from a sing-box tag URL');
  }
  const v207WarpState = AC.defaultState();
  v207WarpState.serverIp = '203.0.113.10';
  v207WarpState.selectedProtocols = ['xr-vless-reality', 'sb-vless-reality'];
  v207WarpState.protoConfig = {
    'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' },
    'sb-vless-reality': { port: 1443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' }
  };
  v207WarpState.features.warp.enabled = true;
  v207WarpState.features.warp.mode = 'selective';
  v207WarpState.features.warp.apps = ['openai'];
  v207WarpState.features.cert.type = 'selfsign';
  AC.state = v207WarpState;
  const v207WarpSh = AC.generators.bash.generate(AC.state);
  const v207ProbeDrop = 'cfg["inbounds"] = [ib for ib in cfg.get("inbounds", []) if ib.get("tag") != "warp-probe-in"]';
  assert.strictEqual(v207WarpSh.split(v207ProbeDrop).length - 1, 2, 'both the Xray and the sing-box WARP fallback must drop warp-probe-in when warp.json is missing');
  // Double-paste: a second full AC_CFG import (another server) must win.
}

function s50a() {
  // §50 (v20.9): comprehensive VPS test of v20.7 — two findings.
  // (1) `aether warp` hot-switch always failed: _atomic_json_temp made
  // a validation temp file with no .json extension and xray run -test
  // determines the config format from the extension (exit 23). The temp
  // file must end in .json. (2) The WARP WireGuard endpoint sometimes
  // did not come up after a deploy: start_service only waits for
  // systemctl is-active (process running), never for the first
  // WireGuard handshake to complete, and the deploy script never
  // verified the WARP exit. The deploy must now probe each WARP SOCKS
  // endpoint after the cores start, retry, restart the core once on a
  // persistent failure, and only warn (never fail the deploy).
  const v209CfgSrc = fs.readFileSync(path.join(ROOT, 'server/apply_cfg.py'), 'utf8');
  assert.ok(v209CfgSrc.includes('tempfile.mkstemp(prefix=".warp-check-", suffix=".json"'), 'the WARP validation temp file must carry a .json suffix so xray run -test can determine its format');
  const v209WarpState = AC.defaultState();
  v209WarpState.serverIp = '203.0.113.10';
  v209WarpState.selectedProtocols = ['xr-vless-reality', 'sb-vless-reality'];
  v209WarpState.protoConfig = {
    'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' },
    'sb-vless-reality': { port: 1443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' }
  };
  v209WarpState.features.warp.enabled = true;
  v209WarpState.features.warp.mode = 'selective';
  v209WarpState.features.warp.apps = ['openai'];
  v209WarpState.features.cert.type = 'selfsign';
  AC.state = v209WarpState;
  const v209WarpSh = AC.generators.bash.generate(AC.state);
  assert.ok(v209WarpSh.includes('wait_warp_ready() {'), 'the deploy script must define the WARP readiness helper');
  assert.ok(v209WarpSh.includes('wait_warp_ready 40001 ac-xray'), 'the deploy script must probe the Xray WARP endpoint (40001) after starting the cores');
  assert.ok(v209WarpSh.includes('wait_warp_ready 40000 ac-singbox'), 'the deploy script must probe the sing-box WARP endpoint (40000) after starting the cores');
  assert.ok(v209WarpSh.indexOf('wait_warp_ready 40001 ac-xray') > v209WarpSh.indexOf('start_service ac-xray'), 'the Xray WARP probe must run after the Xray service starts');
  assert.ok(v209WarpSh.indexOf('wait_warp_ready 40000 ac-singbox') > v209WarpSh.indexOf('start_service ac-singbox'), 'the sing-box WARP probe must run after the sing-box service starts');
  assert.ok(v209WarpSh.indexOf('wait_warp_ready 40001 ac-xray') < v209WarpSh.indexOf('log_step "AetherCore 部署完成"'), 'the WARP probes must run before the deploy reports completion');
  assert.ok(v209WarpSh.includes('*warp=on*'), 'the readiness probe must judge the WARP exit by warp=on in the trace output');
  assert.ok(v209WarpSh.includes('log_warn "WARP 探针 ${port} 第 ${attempt} 轮 60 秒未通，重启 ${svc} 后重试（共 3 轮）"'), 'a persistently failing WARP probe must restart the core and retry');
  assert.ok(v209WarpSh.includes('Watchdog 将继续尝试恢复"\n  return 0'), 'the WARP readiness helper must return 0 even when the probe never succeeds (never fail the deploy)');
  lintBashScript(v209WarpSh, 'v209-warp-ready');
  const v209NoWarpState = AC.defaultState();
  v209NoWarpState.serverIp = '203.0.113.10';
  v209NoWarpState.selectedProtocols = ['xr-vless-reality'];
  v209NoWarpState.protoConfig = { 'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' } };
  v209NoWarpState.features.warp.enabled = false;
  v209NoWarpState.features.cert.type = 'selfsign';
  AC.state = v209NoWarpState;
  const v209NoWarpSh = AC.generators.bash.generate(AC.state);
  assert.ok(!v209NoWarpSh.includes('wait_warp_ready 40001'), 'a deployment with WARP off must not probe the Xray WARP endpoint');
  assert.ok(!v209NoWarpSh.includes('wait_warp_ready 40000'), 'a deployment with WARP off must not probe the sing-box WARP endpoint');
  shared.v209CfgSrc = v209CfgSrc;
  shared.v209WarpSh = v209WarpSh;
}

function s51a() {
  const { v203Unreleased, v209CfgSrc, v209WarpSh } = shared;
  // §51 (v20.10): F1 follow-up after the v20.8/v20.9 VPS test — T7 #1 showed
  // wait_warp_ready restarting after 30s can interrupt a WireGuard handshake
  // that would have completed on its own retry (backoff up to ~2 min; the
  // journal showed repeated `context canceled`). Probe a full 60s per round
  // and restart at most twice. The watchdog used to probe one port and
  // restart both cores; it now probes both ports and restarts only the
  // failing core. `aether warp` hot-switch now also verifies the exit.
  const v210WarpFn = v209WarpSh.slice(v209WarpSh.indexOf('wait_warp_ready() {'), v209WarpSh.indexOf('log_warn "WARP 探针 ${port} 仍未通'));
  assert.ok(v210WarpFn.includes('for attempt in 1 2 3'), 'the readiness helper must run three probe rounds');
  assert.ok(v210WarpFn.includes('for _ in 1 2 3 4 5 6 7 8 9 10 11 12'), 'each readiness round must probe 12 times (60 seconds) before restarting the core');
  assert.strictEqual((v210WarpFn.match(/systemctl restart "\$svc"/g) || []).length, 1, 'the readiness helper must hold a single restart statement, executed at most twice (rounds 1 and 2)');
  assert.ok(v209WarpSh.includes('FAIL_SB=0; FAIL_XR=0; LAST_SB=0; LAST_XR=0'), 'the watchdog must track failures per WARP port');
  assert.ok(v209WarpSh.includes('x "socks5h://127.0.0.1:40000"'), 'the watchdog must probe the sing-box WARP port (40000)');
  assert.ok(v209WarpSh.includes('x "socks5h://127.0.0.1:40001"'), 'the watchdog must probe the Xray WARP port (40001)');
  assert.ok(v209WarpSh.includes('systemctl restart ac-singbox 2>/dev/null || true; FAIL_SB=0'), 'the watchdog must restart only the sing-box core when its port fails');
  assert.ok(v209WarpSh.includes('systemctl restart ac-xray 2>/dev/null || true; FAIL_XR=0'), 'the watchdog must restart only the Xray core when its port fails');
  assert.ok(!v209WarpSh.includes('systemctl restart ac-singbox ac-xray'), 'the watchdog must never restart both cores together');
  lintBashScript(v209WarpSh, 'v210-watchdog');
  assert.ok(v209CfgSrc.includes('def _probe_warp_ready(port: int, timeout: int = 25) -> bool:'), 'v20.12: the hot-switch probe now runs 25-second rounds (was 60)');
  // v20.12: the hot switch no longer only warns after one 60s probe — it
  // restarts the core, retries 25s, then re-registers an independent
  // credential for that core before warning (see §55).
  assert.ok(v209CfgSrc.includes('if _probe_warp_ready(port, timeout=25):'), 'v20.12: the hot switch must probe each WARP port in 25-second rounds');
  assert.ok(v203Unreleased.includes('WARP readiness waits 60s per round (v20.10)'), 'Unreleased section must record the v20.10 readiness item');
  assert.ok(v203Unreleased.includes('Watchdog per-core probes (v20.10)'), 'Unreleased section must record the v20.10 watchdog item');
}

function s55a() {
  const { v209CfgSrc } = shared;
  // §55 (v20.12): Gemini WARP fix plan — three stacked defects from the
  // 2026-12-12 VPS test. (A) `aether warp off` only stopped the watchdog,
  // so a reboot revived it to restart cores whose WARP was off, and
  // `aether status` only read warp.json / probed one port. (B) Hot-switch
  // left sing-box 40000 dead ~18 min: both cores shared one WireGuard
  // private key (same public key handshaking the same PoP in the same
  // second), and the readiness check only warned instead of healing.
  // (C) Self-signed deploys deleted fullchain.pem, so switching back to a
  // domain forced a fresh Let's Encrypt issuance into the 5/168h limit.
  // The plan's watchdog cooldown stays 600s (v20.10) — the plan's 300s
  // was not adopted.
  const v212WarpState = AC.defaultState();
  v212WarpState.serverIp = '203.0.113.10';
  v212WarpState.selectedProtocols = ['xr-vless-reality', 'sb-vless-reality'];
  v212WarpState.protoConfig = {
    'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' },
    'sb-vless-reality': { port: 1443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' }
  };
  v212WarpState.features.warp.enabled = true;
  v212WarpState.features.warp.mode = 'selective';
  v212WarpState.features.warp.apps = ['openai'];
  v212WarpState.features.warp.watchdog = true;
  v212WarpState.features.cert.type = 'selfsign';
  AC.state = v212WarpState;
  const v212WarpSh = AC.generators.bash.generate(AC.state);
  // (B) split credentials: one independent registration per core.
  assert.ok(v212WarpSh.includes('register_one_warp() {'), 'the deploy script must define the per-core WARP registrar');
  assert.ok(v212WarpSh.includes('register_one_warp "${AC_DIR}/warp_sb.json" "Sing-box"'), 'the deploy script must register a sing-box-only WARP credential');
  assert.ok(v212WarpSh.includes('register_one_warp "${AC_DIR}/warp_xr.json" "Xray"'), 'the deploy script must register an Xray-only WARP credential');
  assert.ok(v212WarpSh.includes('cp -f "${AC_DIR}/warp_sb.json" "${AC_DIR}/warp.json"'), 'a warp.json compat copy must be kept from the sing-box credential');
  assert.ok(v212WarpSh.includes('chmod 600 "${AC_DIR}/warp"*.json'), 'all WARP credential files must be chmod 600');
  assert.ok(v212WarpSh.includes('WARP_OUT="$out_file"'), 'each registration must write to its own credential file');
  assert.ok(v212WarpSh.includes('warp_file = "/etc/aethercore/warp_xr.json"'), 'xray.json generation must prefer warp_xr.json');
  assert.ok(v212WarpSh.includes('warp_file = "/etc/aethercore/warp_sb.json"'), 'sing-box.json generation must prefer warp_sb.json');
  assert.ok(v212WarpSh.includes('if os.path.exists(warp_file):'), 'each core must fall back to warp.json when its split file is missing');
  assert.ok(v212WarpSh.includes('chmod 600 "${AC_DIR}/state.json" "${AC_DIR}/raw_cfg.json" "${AC_DIR}/warp.json" "${AC_DIR}/warp_sb.json" "${AC_DIR}/warp_xr.json"'), 'the deploy tail must chmod the split credential files');
  // Single-core deploys must not register the absent core's credential.
  const v212SbOnly = AC.defaultState();
  v212SbOnly.serverIp = '203.0.113.10';
  v212SbOnly.selectedProtocols = ['sb-vless-reality'];
  v212SbOnly.protoConfig = { 'sb-vless-reality': { port: 1443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' } };
  v212SbOnly.features.warp.enabled = true;
  v212SbOnly.features.warp.mode = 'selective';
  v212SbOnly.features.warp.apps = ['openai'];
  v212SbOnly.features.cert.type = 'selfsign';
  AC.state = v212SbOnly;
  const v212SbOnlySh = AC.generators.bash.generate(AC.state);
  assert.ok(v212SbOnlySh.includes('register_one_warp "${AC_DIR}/warp_sb.json" "Sing-box"'), 'a sing-box-only deploy must still register its own credential');
  assert.ok(v212SbOnlySh.includes('rm -f "${AC_DIR}/warp_xr.json"'), 'a sing-box-only deploy must remove any stale Xray credential');
  // (A) watchdog reads state.json and skips probing while WARP is off.
  assert.ok(v212WarpSh.includes('is_warp_enabled() {'), 'the watchdog must define the state.json enabled check');
  assert.ok(v212WarpSh.includes("get('warp',{}).get('enabled', False)"), 'the watchdog must read warp.enabled from state.json');
  assert.ok(v212WarpSh.includes('if [ "$(is_warp_enabled)" != "1" ]; then FAIL_SB=0; FAIL_XR=0; continue; fi'), 'the watchdog must sleep without probing while WARP is off');
  assert.ok(v212WarpSh.includes('[ -f /etc/aethercore/warp_sb.json ] || [ -f /etc/aethercore/warp.json ]'), 'the watchdog must probe sing-box only when its own credential file exists');
  assert.ok(v212WarpSh.includes('[ -f /etc/aethercore/warp_xr.json ] || [ -f /etc/aethercore/warp.json ]'), 'the watchdog must probe Xray only when its own credential file exists');
  assert.ok(v212WarpSh.includes('$((NOW - LAST_SB)) -ge 600'), 'the watchdog cooldown stays 10 minutes (the plan proposed 300s; not adopted)');
  assert.ok(!v212WarpSh.includes('-ge 300'), 'no 300-second watchdog cooldown may appear');
  // WARP-off deploys must clean all three credential files.
  const v212NoWarp = AC.defaultState();
  v212NoWarp.serverIp = '203.0.113.10';
  v212NoWarp.selectedProtocols = ['xr-vless-reality'];
  v212NoWarp.protoConfig = { 'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' } };
  v212NoWarp.features.warp.enabled = false;
  v212NoWarp.features.cert.type = 'selfsign';
  AC.state = v212NoWarp;
  const v212NoWarpSh = AC.generators.bash.generate(AC.state);
  assert.ok(v212NoWarpSh.includes('"${AC_DIR}/warp_sb.json" "${AC_DIR}/warp_xr.json"'), 'a WARP-off deploy must remove the split credential files too');
  lintBashScript(v212WarpSh, 'v212-warp-split');
  lintBashScript(v212SbOnlySh, 'v212-warp-sb-only');
  // (A/B) server side: off disables, on re-enables, restarts stagger,
  // readiness heals (restart -> re-register -> warn, never fail).
  assert.ok(v209CfgSrc.includes('def _refresh_core_warp_credential(cred_path: str)'), 'the server must define the per-core credential re-registration fallback');
  assert.ok(v209CfgSrc.includes('def _inject_warp_cred(cfg: dict, is_xray: bool, cred: dict):'), 'the server must define the per-core credential injector');
  assert.ok(v209CfgSrc.includes('has_any_warp = any('), 'the hot switch must accept any of warp.json / warp_sb.json / warp_xr.json');
  assert.ok(v209CfgSrc.includes('systemctl", "disable", "--now", "ac-warp-watchdog'), 'warp off must disable (not just stop) the watchdog');
  assert.ok(v209CfgSrc.includes('systemctl", "enable", "--now", "ac-warp-watchdog'), 'switching WARP back on must re-enable the watchdog');
  assert.ok(v209CfgSrc.includes('time.sleep(2)  # stagger restarts'), 'core restarts in a hot switch must be staggered by 2 seconds');
  assert.ok(v209CfgSrc.includes('首轮未通，正在重启'), 'a failed first probe round must restart the core and retry');
  assert.ok(v209CfgSrc.includes('申请独立新凭据兜底'), 'a still-failing core must get a freshly registered independent credential');
  assert.ok(v209CfgSrc.includes('独立新凭据切换并探测恢复成功'), 'a successful credential fallback must be reported');
  assert.ok(v209CfgSrc.includes('[WARN] WARP 探针 {port} 暂未就绪，Watchdog 将继续后台守护恢复'), 'the hot switch must only warn (never fail) when all self-heal rounds fail');
  assert.ok(!v209CfgSrc.includes('"stop", "ac-warp-watchdog"'), 'no bare stop of the watchdog may remain in the hot-switch path');
  // (A) CLI status reads state.json and probes both ports.
  const v212CliSrc = fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8');
  assert.ok(v212CliSrc.includes("get('warp',{})"), 'aether status must read the WARP switch from state.json');
  assert.ok(v212CliSrc.includes('已关闭 (off)'), 'aether status must say the WARP exit is off when warp is disabled');
  assert.ok(v212CliSrc.includes('WARP (Sing-box)'), 'aether status must show the sing-box WARP probe separately');
  assert.ok(v212CliSrc.includes('WARP (Xray)'), 'aether status must show the Xray WARP probe separately');
  assert.ok(!v212CliSrc.includes('已配置 (127.0.0.1:${probe_port} 探针待检)'), 'the old single-port "configured, probe pending" misreport must be gone');
}

function s65() {
  // §65 (v20.21): Xray-only WARP corner. A fresh Xray-only deploy
  // installs no sing-box binary, but direct Cloudflare API registration
  // generated the WireGuard keypair via sing-box — first registration
  // silently degraded to the wgcf download path and the apply_cfg.py
  // re-register self-heal returned None. Key generation now falls back
  // to stdlib python3 X25519 in both places; status probes only cores
  // that hold their own credential. Generation assertions only — this
  // is not real-machine proof.
  const mkState = (protos, cfgs) => {
    const st = AC.defaultState();
    st.serverIp = '203.0.113.10';
    st.selectedProtocols = protos;
    st.protoConfig = cfgs;
    st.features.warp.enabled = true;
    st.features.warp.mode = 'selective';
    st.features.warp.apps = ['openai'];
    st.features.warp.watchdog = true;
    st.features.cert.type = 'selfsign';
    AC.state = st;
    return AC.generators.bash.generate(st);
  };
  const xrCfg = { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' };
  const sbCfg = { port: 1443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' };
  const xrOnlySh = mkState(['xr-vless-reality'], { 'xr-vless-reality': xrCfg });
  assert.ok(xrOnlySh.includes("kp=$(python3 - << 'PYKP'"), 'deploy script must carry the python3 keypair fallback');
  assert.ok(xrOnlySh.includes('121665'), 'fallback must implement RFC 7748 X25519 (a24=121665)');
  assert.ok(xrOnlySh.includes('register_one_warp "${AC_DIR}/warp_xr.json" "Xray"'), 'Xray-only deploy must register the Xray credential');
  assert.ok(xrOnlySh.includes('rm -f "${AC_DIR}/warp_sb.json"'), 'Xray-only deploy must remove any stale sing-box credential');
  assert.ok(!xrOnlySh.includes('register_one_warp "${AC_DIR}/warp_sb.json"'), 'Xray-only deploy must not register a sing-box credential');
  assert.ok(xrOnlySh.includes('wait_warp_ready 40001 ac-xray'), 'Xray-only deploy must wait on the Xray probe port');
  assert.ok(!xrOnlySh.includes('wait_warp_ready 40000'), 'Xray-only deploy must not wait on the sing-box probe port');
  lintBashScript(xrOnlySh, 'v2121-warp-xr-only');
  const sbOnlySh = mkState(['sb-vless-reality'], { 'sb-vless-reality': sbCfg });
  assert.ok(sbOnlySh.includes('register_one_warp "${AC_DIR}/warp_sb.json" "Sing-box"'), 'sing-box-only deploy still registers its own credential');
  assert.ok(sbOnlySh.includes('wait_warp_ready 40000 ac-singbox'), 'sing-box-only deploy waits on the sing-box probe port');
  assert.ok(!sbOnlySh.includes('wait_warp_ready 40001'), 'sing-box-only deploy must not wait on the Xray probe port');
  lintBashScript(sbOnlySh, 'v2121-warp-sb-only');
  const dualSh = mkState(['xr-vless-reality', 'sb-vless-reality'],
    { 'xr-vless-reality': xrCfg, 'sb-vless-reality': sbCfg });
  assert.ok(dualSh.includes('wait_warp_ready 40001 ac-xray') && dualSh.includes('wait_warp_ready 40000 ac-singbox'),
    'dual-core deploy waits on both probe ports');
  // Server side: re-register self-heal no longer requires sing-box.
  const cfgSrc = fs.readFileSync(path.join(ROOT, 'server/apply_cfg.py'), 'utf8');
  assert.ok(cfgSrc.includes('def _wg_keypair_fallback()'), 'apply_cfg.py must define the stdlib keypair fallback');
  assert.ok(cfgSrc.includes('def _x25519('), 'apply_cfg.py must implement RFC 7748 X25519');
  assert.ok(!cfgSrc.includes('if not os.path.exists("/usr/local/bin/sing-box"):\n        return None'),
    're-register must not give up when the sing-box binary is absent');
  // CLI status: probe only cores holding their own credential.
  const cliSrc = fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8');
  assert.ok(cliSrc.includes('[ -f "${AC_DIR}/warp_sb.json" ] || { [ -f "${AC_DIR}/warp.json" ] && [ ! -f "${AC_DIR}/warp_xr.json" ]; }'),
    'status must gate the sing-box probe on its own credential');
  assert.ok(cliSrc.includes('[ -f "${AC_DIR}/warp_xr.json" ] || { [ -f "${AC_DIR}/warp.json" ] && [ ! -f "${AC_DIR}/warp_sb.json" ]; }'),
    'status must gate the Xray probe on its own credential');
}

export const blocks = [[5, 1, s05], [34, 1, s34], [48, 2, s48b], [48, 7, s48g], [50, 1, s50a], [51, 1, s51a], [55, 1, s55a], [65, 1, s65]];
