// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
// Topic: deploy. Generated deploy script, service handling and install-time behaviour.
// Split from the former monolithic tests/verify.mjs by topic; each
// block keeps its original § number and assertions verbatim, and the
// runner executes blocks in original § order. Run via tests/verify.mjs.
import { assert, fs, path, ROOT, JS_DIR, AC, lintBashScript, shared } from './harness.mjs';

function s04() {
  // 4. All 17 combined + Native WARP 11 apps + ipv6_only resolve + ML-KEM-768 + sslip.io + DNAT port hop
  AC.state = AC.defaultState();
  AC.state.serverIp = '198.51.100.42';
  AC.state.domain = 'node.example.com';
  AC.state.mlkem768 = true;
  AC.state.selectedProtocols = AC.protocols.map((p) => p.id);
  AC.state.features.warp.enabled = true;
  AC.state.features.warp.mode = 'selective';
  AC.state.features.warp.apps = Object.keys(AC.features.warp.APP_RULES);
  AC.state.features.warp.googleV6Resolve = true;
  AC.state.features.warp.watchdog = true;
  AC.state.features.warp.customDomains = 'ipinfo.io,reddit.com';
  AC.state.features.portHop.enabled = true;
  AC.state.features.portHop.range = '20000-50000';
  AC.state.features.argo.enabled = true;
  AC.state.features.argo.port = 8880;
  AC.state.features.cert.type = 'sslip';

  assert.equal(AC.validate(AC.state).errors.length, 0);
  const xrSrv = AC.generators.bash.buildXrayServerConfig(AC.state);
  assert.equal(xrSrv.inbounds.length, 11); // 10 protocol inbounds + isolated Xray WARP probe
  assert.ok(xrSrv.inbounds.some((i) => i.tag === 'warp-probe-in' && i.port === 40001));
  assert.equal(xrSrv.inbounds.find((i) => i.tag === 'xr-vless-reality').settings.decryption, '__XR_VLESS_DEC__');
  assert.ok(xrSrv.outbounds.some((o) => o.tag === 'warp' && o.protocol === 'wireguard'));
  assert.ok(xrSrv.routing.rules.some((r) => r.outboundTag === 'warp' && r.domain && r.domain.includes('domain:openai.com')));

  const sbSrv = AC.generators.bash.buildSingboxServerConfig(AC.state);
  assert.equal(sbSrv.inbounds.length, 9); // 8 user inbounds + 127.0.0.1:40000 warp-probe-in
  assert.ok(sbSrv.inbounds.some((i) => i.tag === 'warp-probe-in' && i.listen_port === 40000));
  assert.equal(sbSrv.endpoints.length, 1);
  assert.equal(sbSrv.endpoints[0].type, 'wireguard');
  assert.ok(sbSrv.route.rules.some((r) => r.action === 'resolve' && r.strategy === 'prefer_ipv6'));
  assert.ok(!sbSrv.route.rules.some((r) => r.action === 'resolve' && r.domain_suffix && r.domain_suffix.includes('gstatic.com')), 'Must never hijack gstatic.com to ipv6_only');
  assert.ok(sbSrv.route.rules.some((r) => r.outbound === 'warp-out' && r.domain_suffix && r.domain_suffix.includes('netflix.com')));
  assert.equal(sbSrv.inbounds.find((i) => i.tag === 'sb-hysteria2').listen, '::');
  assert.equal(sbSrv.inbounds.find((i) => i.tag === 'sb-hysteria2').listen_port, 8443);

  const allSh = AC.generators.bash.generate(AC.state);
  lintBashScript(allSh, 'all-17');
  assert.ok(allSh.includes('api.cloudflareclient.com/v0a2158/reg'), 'Direct Cloudflare WARP API reg');
  assert.ok(allSh.includes('ac-warp-watchdog'), 'WARP watchdog service');
  assert.ok(allSh.includes('sslip.io'), 'sslip.io auto cert');
  assert.ok(allSh.includes('DNAT --to-destination'), 'DNAT UDP port hopping');
  assert.ok(allSh.includes('xray vlessenc'), 'ML-KEM-768 keygen');
  assert.ok(!allSh.includes('cat > /usr/local/bin/aether'), 'Must never overwrite canonical server/aether-cli.sh');
  assert.ok(!allSh.includes('tr -dc "a-f0-9" </dev/urandom | head'), 'Must avoid /dev/urandom SIGPIPE under pipefail');
  assert.ok(!allSh.includes('yes | wgcf'), 'Must avoid yes|wgcf SIGPIPE under pipefail');

  // Check Argo http2 & quic protocol switch
  AC.state.features.argo.protocol = 'quic';
  const quicSh = AC.generators.bash.generate(AC.state);
  assert.ok(quicSh.includes('--protocol quic'), 'Argo must emit --protocol quic when selected');

  // Check TUIC link uses primary port (not portHop range) and XHTTP Clash + Naive Sing-box
  const linksAll = AC.generators.nodeLinks.generate(AC.state);
  const tuicLink = linksAll.find((x) => x.id === 'sb-tuic').link;
  assert.ok(tuicLink.includes(':9443?'), 'TUIC link must output primary port 9443');
  const clashYamlAll = AC.generators.clash.generate(AC.state);
  assert.ok(clashYamlAll.includes('network: xhttp'), 'Clash must include XHTTP');
  assert.ok(clashYamlAll.includes('xhttp-opts:'), 'Clash must include xhttp-opts');
  const sbClientAll = JSON.parse(AC.generators.singboxSub.generate(AC.state));
  assert.ok(sbClientAll.outbounds.some((o) => o.type === 'naive'), 'Sing-box client must include naive outbound');

  shared.allSh = allSh;
  shared.xrSrv = xrSrv;
}

function s07() {
  // 7. Static script lint
  lintBashScript(fs.readFileSync(path.join(ROOT, 'install.sh'), 'utf8'), 'install.sh');
  lintBashScript(fs.readFileSync(path.join(ROOT, 'server', 'aether-cli.sh'), 'utf8'), 'aether-cli.sh');

}

function s09c() {
  const { vmState } = shared;
  const cleanupSh = AC.generators.bash.generate(vmState);
  lintBashScript(cleanupSh, 'cleanup-off');
  assert.ok(cleanupSh.includes('cleanup_port_hop'), 'Must always clean previous port-hop DNAT rules');
  assert.ok(cleanupSh.includes('systemctl disable --now ac-argo'), 'Must cleanly stop ac-argo when disabled');
  assert.ok(cleanupSh.includes('systemctl disable --now ac-warp-watchdog'), 'Must cleanly stop ac-warp-watchdog when disabled');
  assert.ok(cleanupSh.includes('opened_ports.txt'), 'Must track & clean previously opened firewall ports');

}

function s09l() {
  const applyPy = fs.readFileSync(path.join(ROOT, 'server', 'apply_cfg.py'), 'utf8');
  assert.ok(!applyPy.includes('exec bash'), 'apply_cfg.py must not write self-overwriting bash bootstrap');
  assert.ok(applyPy.includes('ensure_node_and_js'), 'apply_cfg.py must install node and js modules before writing deploy.sh');

}

function s13a() {
  const { allSh } = shared;
  // 13. v6: service starts must retry + wait for active instead of dying on
  // one transient systemctl failure (Argo aborted the whole deploy on 2026-12-10:
  // enable --now failed once while cloudflared was still coming up, set -e
  // killed the script, user had to re-run the one-line command).
  assert.ok(allSh.includes('start_service() {'), 'Deploy script must define the shared start_service helper');
  assert.ok(allSh.includes('systemctl is-active --quiet'), 'start_service must poll systemctl is-active instead of trusting the start job exit code');
  assert.ok(allSh.includes('systemctl restart "$svc"'), 'start_service must retry systemctl restart (v20.2: enable --now is a no-op on an already-running service, so a re-run deploy never applied the new config)');
  assert.ok(allSh.includes('systemctl enable "$svc"'), 'start_service must still enable the service for boot');
  assert.ok(!/systemctl daemon-reload && systemctl enable --now ac-(xray|singbox|argo|sub|warp-watchdog)/.test(allSh), 'No service may be started with a bare one-shot enable --now any more');
  for (const svc of ['ac-xray', 'ac-singbox', 'ac-argo', 'ac-sub', 'ac-warp-watchdog']) {
    assert.ok(allSh.includes(`start_service ${svc}`), `Deploy script must start ${svc} via start_service`);
  }
  assert.ok(allSh.includes('60 秒内未进入 active'), 'A service that never becomes active must fail with a clear message, not silently return to the shell');
  assert.ok(allSh.includes('while [ "$_ai" -lt 20 ]'), 'Temp Argo must wait for the tunnel domain file instead of reading it once immediately');
}

function s23() {
  // §23 (v16): UDP port-hop default range shrinks from 20000-50000
  // (30,001 ports — Pan: "一万个太大了") to 20000-21000 (1,001 ports).
  // Protocol listen ports stay 4-digit; only the hop range changes.
  const v16Fresh = AC.defaultState();
  assert.equal(v16Fresh.features.portHop.range, '20000-21000', 'Default port-hop range must be 20000-21000');
  assert.equal(AC.presets.stealth.portHop.range, '20000-21000', 'Stealth preset port-hop range must be 20000-21000');
  assert.equal(AC.presets.ai_warp.portHop.range, '20000-21000', 'AI/WARP preset port-hop range must be 20000-21000');
  for (const rel of ['web/js/state.js', 'web/js/features/port-hop.js', 'web/js/ui.js', 'web/js/validator.js', 'web/index.html']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!src.includes('20000-50000'), `${rel} must not still contain the old 20000-50000 default`);
  }
  assert.ok(fs.readFileSync(path.join(ROOT, 'web/js/app.js'), 'utf8').includes('start + 999'), 'Random hop-range button must generate a 1,000-port range (start + 999), not 10,000');
  assert.ok(!fs.readFileSync(path.join(ROOT, 'web/js/app.js'), 'utf8').includes('start + 9999'), 'Random hop-range button must not still generate start + 9999');
  assert.ok(fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8').includes('value="20000-21000"'), 'Step-3 hop-range input default must be 20000-21000');
  assert.ok(fs.readFileSync(path.join(ROOT, 'web/js/validator.js'), 'utf8').includes('20000-21000'), 'Validator example must show the new 20000-21000 range');
  // The 1,001 ports split across the three hop protocols and the DNAT
  // generator only ever opens sub-ranges inside 20000-21000.
  const v16Hop = AC.defaultState();
  v16Hop.features.portHop.enabled = true;
  v16Hop.selectedProtocols = ['sb-hysteria2', 'sb-tuic', 'xr-xhttp-udp'];
  const v16Allocs = AC.features.portHop.allocRanges(v16Hop);
  assert.equal(v16Allocs.length, 3, 'Three hop protocols must each get a sub-range');
  assert.ok(v16Allocs.every((a) => a.start >= 20000 && a.end <= 21000), 'Every hop sub-range must stay inside 20000-21000');
  assert.equal(v16Allocs[v16Allocs.length - 1].end - v16Allocs[0].start + 1, 1001, 'Hop sub-ranges must cover exactly 1,001 ports');
  const v16HopSh = AC.features.portHop.generate(v16Hop);
  assert.ok(!v16HopSh.includes('50000'), 'Generated DNAT script must not reference the old 50000 end');
  const v16Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
  assert.ok(!v16Index.includes('?v=1.5.10'), 'No asset may still reference the stale ?v=1.5.10 cache-buster');
  assert.ok(v16Index.includes('js/state.js?v=1.5.52'), 'state.js must be referenced with the bumped ?v=1.5.52 cache-buster');
  const v16Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(v16Changelog.slice(v16Changelog.indexOf('## [Unreleased]'), v16Changelog.indexOf('## [1.4.4]')).includes('Port-hop default range 20000-21000 (v16)'), 'Unreleased section must record the v16 port-hop range change');

}

function s25e() {
  // (c) Deploy script persists Reality keys, reuses them, and self-checks
  // the pair by re-deriving the public key from the private key.
  const v19Reality = AC.defaultState();
  v19Reality.serverIp = '203.0.113.10';
  v19Reality.selectedProtocols = ['xr-vless-reality', 'sb-vless-reality'];
  v19Reality.protoConfig = {
    'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'abcd1234' },
    'sb-vless-reality': { port: 1443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'abcd1234', flow: 'xtls-rprx-vision' }
  };
  const v19Sh = AC.generators.bash.generate(v19Reality);
  lintBashScript(v19Sh, 'v19-reality');
  assert.ok(v19Sh.includes('xr_reality.key'), 'Deploy script must persist the Xray Reality keypair');
  assert.ok(v19Sh.includes('sb_reality.key'), 'Deploy script must persist the Sing-box Reality keypair');
  assert.ok(v19Sh.includes('xray x25519 -i "$XR_REALITY_PRIV"'), 'Deploy script must re-derive the Xray public key from the private key');
  assert.ok(v19Sh.includes('[ "$XR_DERIVED_PUB" = "$XR_REALITY_PUB" ]'), 'Deploy script must fail the deploy on an Xray Reality keypair mismatch');
  assert.ok(v19Sh.includes('xray x25519 -i "$SB_REALITY_PRIV"'), 'Deploy script must re-derive the Sing-box public key from the private key (xray x25519 -i — the only documented derive path since v20.3, the sing-box --private-key flag does not exist)');
  assert.ok(v19Sh.includes('[ "$SB_DERIVED_PUB" = "$SB_REALITY_PUB" ]'), 'Deploy script must fail the deploy on a Sing-box Reality keypair mismatch');
  assert.ok(v19Sh.includes('复用已保存的 Xray Reality 密钥'), 'Deploy script must reuse a saved Xray Reality keypair on redeploy');
  assert.ok(v19Sh.includes('复用已保存的 Sing-box Reality 密钥'), 'Deploy script must reuse a saved Sing-box Reality keypair on redeploy');
  // (d) Cache-buster moves with the script change; changelog records it.
}

function s29() {
  // §29 (v20.2): a re-run deploy must restart services, not just ensure
  // they are enabled. 2026-12-11 real-machine retest (ML-KEM on): the
  // 18:21 redeploy rewrote xray.json (18:21:36) but ac-xray was still the
  // 18:11:56 process from the previous ML-KEM-off install, so the running
  // config had decryption "none" while the new links carried the ML-KEM
  // encryption key — the server rejected every handshake of the 4 VLESS
  // nodes with `invalid request version`. Root cause: start_service used
  // `systemctl enable --now`, which is a no-op on an already-active unit.
  // `systemctl restart` starts a stopped unit and restarts a running one,
  // so it covers both a fresh install and a re-run; `enable` (without
  // --now) keeps the boot persistence. All six start_service callers
  // (ac-xray, ac-singbox, ac-sub, ac-argo x2, ac-warp-watchdog) share the
  // one function, so the fix lands everywhere at once. Manual
  // `systemctl restart ac-xray` was verified live the same evening:
  // Throne 7 visible rows all passed, Clash 15/16 (only Any-Reality
  // Timeout, the known mihomo limitation).
  const v202State = AC.defaultState();
  v202State.serverIp = '203.0.113.10';
  v202State.features.cert.type = 'selfsign';
  v202State.selectedProtocols = ['xr-vless-reality', 'sb-vless-reality'];
  v202State.protoConfig = {
    'xr-vless-reality': { port: 443, sni: 'www.apple.com', shortId: '0123456789abcdef' },
    'sb-vless-reality': { port: 10443, sni: 'www.cloudflare.com', shortId: '0123456789abcdef' }
  };
  const v202Sh = AC.generators.bash.generate(v202State);
  assert.ok(v202Sh.includes('systemctl restart "$svc"'), 'start_service must restart the service so a re-run deploy applies the new config');
  assert.ok(!v202Sh.includes('enable --now'), 'start_service must not use enable --now, which is a no-op on an already-running service');
  const v202Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(v202Changelog.slice(v202Changelog.indexOf('## [Unreleased]'), v202Changelog.indexOf('## [1.4.4]')).includes('Redeploy restarts services (v20.2)'), 'Unreleased section must record the v20.2 redeploy-restart fix');

}

function s39() {
  // §39 (v20.3): sing-box Reality public keys must be derived with
  // `xray x25519 -i`, never with a sing-box --private-key flag that does
  // not exist. Checked 2026-12-12 against sing-box docs and third-party
  // guides: `generate reality-keypair` only generates a fresh pair; the
  // documented recompute path is `xray x25519 -i`. The old sing-box
  // attempt always failed silently and the xray fallback did the work.
  const v203BashSrc = fs.readFileSync(path.join(ROOT, 'web/js/generators/bash.js'), 'utf8');
  assert.ok(!v203BashSrc.includes('reality-keypair --private-key'), 'Deploy script must not try the nonexistent sing-box --private-key flag');
  assert.ok(v203BashSrc.includes('xray x25519 -i "$SB_REALITY_PRIV"'), 'Deploy script must derive the sing-box Reality public key with xray x25519 -i');
  const v203ApplyCfg = fs.readFileSync(path.join(ROOT, 'server/apply_cfg.py'), 'utf8');
  assert.ok(!v203ApplyCfg.includes('"--private-key", "-"'), 'apply_cfg.py must not invoke the nonexistent sing-box --private-key flag');
  assert.ok(v203ApplyCfg.includes('["x25519", "-i", priv]'), 'apply_cfg.py must derive Reality public keys with xray x25519 -i');
}

function s46a() {
  // §46 (v20.5): ChatGPT re-review of v20.4 — five fixes + friendlier 429.
  // (1) Port-hop cleanup must only delete rules carrying the aethercore-hop
  // mark: the by-port fallback (grep "to:.*:<port>") deleted any other
  // service's DNAT rule that forwarded to the same target port (e.g. Hy2
  // on 8443) on redeploy, hop-off, or aether del. (2) aether del used to
  // remove cloudflared / acme.sh only behind ownership markers — v20.14
  // removed the whole marker family, del now deletes everything
  // unconditionally (see §59). (3) A local-ZIP deploy must use the ZIP's own server/CLI
  // instead of pulling remote main. (4) Switching presets must reset
  // feature configs to defaults first. (5) install.sh must define
  // log_error before the AC_REF check calls it. (6) The 429 body must say
  // to retry shortly and carry retry_after_seconds. No token expiry, no IP
  // whitelist — the user rejected both on 2026-12-12 (carrier IPs rotate).
  const v205HopSrc = fs.readFileSync(path.join(JS_DIR, 'features/port-hop.js'), 'utf8');
  assert.ok(!v205HopSrc.includes('for op in $old_ports'), 'port-hop.js must not carry the by-port fallback loop');
  const v205HopState = AC.defaultState();
  v205HopState.serverIp = '203.0.113.10';
  v205HopState.selectedProtocols = ['sb-hysteria2'];
  v205HopState.protoConfig = { 'sb-hysteria2': { port: 8443 } };
  v205HopState.features.portHop.enabled = true;
  v205HopState.features.portHop.range = '20000-21000';
  const v205HopSh = AC.features.portHop.generate(v205HopState);
  assert.ok(v205HopSh.includes('aethercore-hop'), 'port-hop cleanup must still delete rules by the aethercore-hop mark');
  assert.ok(!v205HopSh.includes('to:.*:'), 'port-hop cleanup must not delete DNAT rules by target port (another service may share the port)');
  assert.ok(!v205HopSh.includes('old_ports'), 'port-hop cleanup must not read hop_ports.txt any more');
  assert.ok(!v205HopSh.includes('> "${AC_DIR}/hop_ports.txt"'), 'port-hop setup must not write hop_ports.txt any more');
  assert.ok(v205HopSh.includes('rm -f "${AC_DIR}/hop_ports.txt"'), 'port-hop cleanup must still clear a stale hop_ports.txt left by older deploys');
  shared.v205HopSrc = v205HopSrc;
  shared.v205HopState = v205HopState;
}

function s46c() {
  const v205SubSrvSrc = fs.readFileSync(path.join(JS_DIR, 'generators/sub-server.js'), 'utf8');
  assert.ok(v205SubSrvSrc.includes('AC_LOCAL_SOURCE'), 'deploy script must use the local ZIP server/CLI when AC_LOCAL_SOURCE points at it');
  assert.ok(v205SubSrvSrc.includes('source_mode'), 'deploy script must respect a local source_mode instead of pulling remote main');
  assert.ok(v205SubSrvSrc.includes('RAW_SRV='), 'deploy script must still pull server/CLI from the remote repo in remote mode');
  const v205SubState = AC.defaultState();
  v205SubState.serverIp = '203.0.113.10';
  v205SubState.selectedProtocols = ['xr-vless-reality'];
  v205SubState.protoConfig = { 'xr-vless-reality': { port: 443 } };
  v205SubState.features.sub.enabled = true;
  const v205SubSh = AC.generators.subServer.generate(v205SubState, ['vless://test'], 'clash: test', '{"outbounds":[]}');
  assert.ok(v205SubSh.includes('retry_after_seconds'), '429 body must carry retry_after_seconds');
  assert.ok(v205SubSh.includes('Please wait a moment and try again'), '429 hint must tell the client to retry shortly');
  assert.ok(v205SubSh.includes('AC_LOCAL_SOURCE'), 'generated deploy script must carry the local-source branch');
  assert.ok(v205SubSh.includes('if [ "$(cat /etc/aethercore/source_mode 2>/dev/null)" = "local" ]'), 'generated deploy script must keep a local box off remote main');
  const v205Install = fs.readFileSync(path.join(ROOT, 'install.sh'), 'utf8');
  assert.ok(v205Install.indexOf('log_error()') < v205Install.indexOf('|| log_error "AC_REF'), 'log_error must be defined before the AC_REF check calls it');
  assert.ok(v205Install.includes('source_mode') && v205Install.includes('AC_FORCE_REMOTE'), 'install.sh must keep a local box on its own server/CLI instead of overwriting from remote');
}

function s47() {
  const { v203Unreleased, v205HopSrc, v205HopState } = shared;
  // §47 (v20.6): ChatGPT's second review of v20.5 — two follow-ups.
  // (1) Port-hop creation must not fall back to unmarked rules: v20.5 fixed
  // the cleanup side (only marked rules are deleted), but setup still created
  // an unmarked DNAT rule when iptables lacked the comment module — a rule
  // cleanup can never remove ("creation allows unmarked, cleanup only
  // recognizes marked"). Creation now only inserts marked rules and warns
  // clearly when the marked insert fails. (2) apply_cfg.py must close its
  // JSON files: the four json.load(open(...)) sites are now with open(...).
  const v206HopSh = AC.features.portHop.generate(v205HopState);
  const v206DnatLines = v206HopSh.split('\n').filter(function(l) { return l.indexOf('-j DNAT') !== -1; });
  assert.ok(v206DnatLines.length > 0, 'port-hop setup must still emit DNAT rules');
  assert.ok(v206DnatLines.every(function(l) { return l.indexOf('-m comment --comment aethercore-hop') !== -1; }), 'every DNAT rule port-hop creates must carry the aethercore-hop mark (unmarked rules can never be cleaned)');
  assert.ok(!v206HopSh.includes('|| iptables -t nat -I PREROUTING'), 'port-hop setup must not fall back to an unmarked iptables insert');
  assert.ok(!v206HopSh.includes('|| ip6tables -t nat -I PREROUTING'), 'port-hop setup must not fall back to an unmarked ip6tables insert');
  assert.ok(v206HopSh.includes('log_warn "UDP DNAT'), 'a failed marked DNAT insert must warn clearly instead of silently leaving an unmarked rule');
  assert.ok(!v205HopSrc.includes('|| iptables -t nat -I PREROUTING -p udp'), 'port-hop.js must not carry the unmarked creation fallback');
  const v206CfgSrc = fs.readFileSync(path.join(ROOT, 'server/apply_cfg.py'), 'utf8');
  assert.ok(!v206CfgSrc.includes('json.load(open('), 'apply_cfg.py must not read JSON through an unclosed open() any more');
  assert.ok(v206CfgSrc.includes('with open(raw_path, encoding="utf-8") as f:'), 'raw_cfg.json must be read with a closing with block');
  assert.ok(v206CfgSrc.includes('with open(vars_path, encoding="utf-8") as f:'), 'sub vars.json must be read with a closing with block');
  assert.ok(v203Unreleased.includes('Port-hop rules always marked (v20.6)'), 'Unreleased section must record the v20.6 port-hop creation item');
  assert.ok(v203Unreleased.includes('`apply_cfg.py` file handling (v20.6)'), 'Unreleased section must record the v20.6 file-handle item');

}

function s48c() {
  const { v207CfgSrc } = shared;
  assert.ok(v207CfgSrc.includes('with open(raw_path, encoding="utf-8")'), 'raw_cfg.json must be read as utf-8');
  assert.ok(v207CfgSrc.includes('with open(vars_path, encoding="utf-8")'), 'sub vars.json must be read as utf-8');
  assert.ok(v207CfgSrc.includes('with open(src, encoding="utf-8")'), 'subscription template rendering must read as utf-8');
}

function s48f() {
  const v207VisionState = AC.defaultState();
  v207VisionState.serverIp = '203.0.113.10';
  v207VisionState.selectedProtocols = ['xr-xhttp-tls'];
  v207VisionState.protoConfig = { 'xr-xhttp-tls': { port: 8444, uuid: AC.uuid(), path: '/xhttp', mode: 'auto', security: 'tls', sni: '', vision: 'vision' } };
  v207VisionState.features.cert.type = 'selfsign';
  AC.state = v207VisionState;
  const v207VisionSh = AC.generators.bash.generate(AC.state);
  assert.ok(v207VisionSh.includes('Xray lacks ML-KEM-768 (vlessenc) but an XHTTP Vision node is selected'), 'deploy script must fail early and clearly when vlessenc fails with an XHTTP Vision node');
  const v207PlainState = AC.defaultState();
  v207PlainState.serverIp = '203.0.113.10';
  v207PlainState.selectedProtocols = ['xr-vless-reality'];
  v207PlainState.protoConfig = { 'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' } };
  v207PlainState.features.cert.type = 'selfsign';
  AC.state = v207PlainState;
  const v207PlainSh = AC.generators.bash.generate(AC.state);
  assert.ok(!v207PlainSh.includes('Xray lacks ML-KEM-768'), 'a deployment with no XHTTP Vision node must not carry the early vlessenc error');
  const v207KernelSrc = fs.readFileSync(path.join(JS_DIR, 'features/kernel.js'), 'utf8');
  assert.ok(!v207KernelSrc.includes('api.github.com'), 'kernel.js must not call the GitHub API for latest versions');
  assert.ok(v207KernelSrc.includes('releases/latest') && v207KernelSrc.includes('url_effective'), 'kernel.js must resolve latest versions through the GitHub web redirect');
  assert.ok(v207KernelSrc.includes('ver="v26.11.9"'), 'Xray fallback must be a version with vlessenc support');
  assert.ok(v207KernelSrc.includes('ver="1.14.9"'), 'sing-box fallback must be a version with AnyTLS support');
}

function s59a() {
  // §59 (v20.14): ownership-marker family removed entirely (owner
  // decision 2026-12-15). del is a thorough uninstall: kernels,
  // cloudflared, acme.sh + cron and the legacy marker dir all go
  // unconditionally; deploy/upgrade no longer refuse to overwrite
  // unmarked binaries. No marker is written or read anywhere.
  const v214KernelState = AC.defaultState();
  v214KernelState.serverIp = '203.0.113.10';
  v214KernelState.selectedProtocols = ['xr-vless-reality', 'sb-hysteria2'];
  const v214KernelSh = AC.features.kernel.generate(v214KernelState);
  assert.ok(v214KernelSh.includes('install_xray()') && v214KernelSh.includes('install_singbox()'), 'kernel fragment must install both cores');
  assert.ok(!v214KernelSh.includes('owns-'), 'kernel fragment must not write or check ownership markers');
  assert.ok(!v214KernelSh.includes('拒绝覆盖'), 'kernel install must not refuse to overwrite unmarked binaries');
  const v214ArgoState = AC.defaultState();
  v214ArgoState.serverIp = '203.0.113.10';
  v214ArgoState.features.argo.enabled = true;
  const v214ArgoSh = AC.features.argo.generate(v214ArgoState);
  assert.ok(v214ArgoSh.includes('setup_argo()') && v214ArgoSh.includes('cloudflared-linux-'), 'argo fragment must install cloudflared');
  assert.ok(!v214ArgoSh.includes('owns-'), 'argo fragment must not write ownership markers');
  for (const rel of ['features/kernel.js', 'features/argo.js', 'features/cert.js']) {
    assert.ok(!fs.readFileSync(path.join(JS_DIR, rel), 'utf8').includes('owns-'), `${rel} must not reference ownership markers`);
  }
  shared.v214KernelSh = v214KernelSh;
  shared.v214ArgoSh = v214ArgoSh;
}


function s75() {
  // §75: no-UFW/firewalld deploy prints one cloud-console hint line
  // after the per-port WARNs (GCP 2026-12-30); docs state single-core
  // install/update-skip behaviour.
  const bashSrc = fs.readFileSync(path.join(JS_DIR, 'generators/bash.js'), 'utf8');
  assert.ok(bashSrc.includes('云厂商机器请去控制台安全组/防火墙放行以上端口；已放行可忽略'), 'deploy must hint where to open ports');
  assert.ok(bashSrc.includes('AC_FW_HINTED'), 'hint must print only once');
  for (const rel of ['README.md', 'docs/GUIDE.md', 'docs/index.html']) {
    assert.ok(fs.readFileSync(path.join(ROOT, rel), 'utf8').includes('另一个内核不下载、不安装'), `${rel} must state single-core install`);
  }
}

export const blocks = [[4, 1, s04], [7, 1, s07], [9, 3, s09c], [9, 12, s09l], [13, 1, s13a], [23, 1, s23], [25, 5, s25e], [29, 1, s29], [39, 1, s39], [46, 1, s46a], [46, 3, s46c], [47, 1, s47], [48, 3, s48c], [48, 6, s48f], [59, 1, s59a], [75, 1, s75]];
