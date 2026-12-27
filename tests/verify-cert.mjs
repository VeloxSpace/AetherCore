// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
// Topic: cert. TLS certificate modes, reuse, ACME archive and renewal handling.
// Split from the former monolithic tests/verify.mjs by topic; each
// block keeps its original § number and assertions verbatim, and the
// runner executes blocks in original § order. Run via tests/verify.mjs.
import { assert, fs, path, spawnSync, ROOT, AC, BASH, lintBashScript, shared } from './harness.mjs';

function s09g() {
  const sslipState = AC.defaultState();
  sslipState.serverIp = '198.51.100.42';
  sslipState.domain = '';
  sslipState.features.cert.type = 'sslip';
  assert.ok(AC.getProto('sb-hysteria2').buildLink({ port: 8443, password: 'pw' }, sslipState).includes('sni=198-51-100-42.sslip.io'), 'sslip.io without custom domain must use dashed sslip.io SNI');
  assert.ok(AC.getProto('xr-trojan').buildLink({ port: 2096, password: 'pw' }, sslipState).includes('sni=198-51-100-42.sslip.io'), 'Trojan must align sslip.io SNI');
  assert.ok(AC.getProto('sb-anytls').buildLink({ port: 10443, password: 'pw' }, sslipState).includes('sni=198-51-100-42.sslip.io'), 'AnyTLS must align sslip.io SNI');
  assert.ok(AC.getProto('sb-naive').buildLink({ port: 12443, username: 'u', password: 'pw' }, sslipState).includes('@198-51-100-42.sslip.io:12443'), 'Naive must use sslip.io hostname');

  shared.sslipState = sslipState;
}

function s09m() {
  const { sslipState } = shared;
  // Pure VPS IP addressing + sslip SNI separation + Argo Temp/Fixed naming + selfsign/fullchain hardening
  assert.ok(AC.getProto('xr-vless-reality').buildLink({ port: 443, uuid: AC.uuid(), sni: 'www.apple.com', shortId: 'abcd1234', flow: 'xtls-rprx-vision' }, sslipState).includes('@198.51.100.42:443?'), 'Direct Reality address must remain VPS IP under sslip.io');
  const hy2Sslip = AC.getProto('sb-hysteria2').buildLink({ port: 8443, password: 'pw' }, sslipState);
  assert.ok(hy2Sslip.includes('@198.51.100.42:8443?') && hy2Sslip.includes('sni=198-51-100-42.sslip.io'), 'Hysteria2 address must stay VPS IP while SNI uses sslip.io');
}

function s09o() {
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


}

function s10b() {
  const { v2State } = shared;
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
  shared.v2Sh = v2Sh;
}

function s10f() {
  const { v2Sh } = shared;
  // Grok merge: ACME reuse must also require fullchain.pem and a matching cert_domain file.
  assert.ok(v2Sh.includes('certs/fullchain.pem') && v2Sh.includes('cat "${AC_DIR}/cert_domain"'), 'ACME cert reuse must require fullchain.pem and a matching cert_domain');

}

function s15() {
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
  // DNAT is runtime state lost on reboot: deploy must install a boot
  // restore unit, and disabling port-hop must remove it again.
  assert.ok(v8Hop.includes('/usr/local/bin/ac-porthop.sh') && v8Hop.includes('ac-porthop.service') && v8Hop.includes('systemctl enable ac-porthop'), 'Port-hop deploy must install the ac-porthop boot-restore unit');
  const v8HopOff = AC.features.portHop.generate(Object.assign({}, v8State, { features: Object.assign({}, v8State.features, { portHop: { enabled: false, range: '20000-30000' } }) }));
  assert.ok(v8HopOff.includes('systemctl disable --now ac-porthop') && v8HopOff.includes('rm -f /etc/systemd/system/ac-porthop.service /usr/local/bin/ac-porthop.sh'), 'Disabling port-hop must remove the boot-restore unit');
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
  assert.ok(v8Changelog.slice(v8Changelog.indexOf('## [Unreleased]'), v8Changelog.indexOf('## [1.4.4]')).includes('pcs='), 'Unreleased section must record the v8 pcs / ALPN / Naive fix');

  shared.v8Links = v8Links;
}

function s32() {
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
  assert.ok(v203CertChangelog.slice(v203CertChangelog.indexOf('## [Unreleased]'), v203CertChangelog.indexOf('## [1.4.4]')).includes('cert reuse reads the old domain first (v20.3)'), 'Unreleased section must record the v20.3 cert reuse fix');

  shared.v203CertSh = v203CertSh;
}

function s33() {
  const { v203CertSh } = shared;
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
  assert.ok(v203CheckhostChangelog.slice(v203CheckhostChangelog.indexOf('## [Unreleased]'), v203CheckhostChangelog.indexOf('## [1.4.4]')).includes('cert reuse `-checkhost` grep guard (v20.3)'), 'Unreleased section must record the v20.3 -checkhost fix');

}

function s48d() {
  const { certSource } = shared;
  assert.ok(certSource.includes('-checkip "$VPS_IP" 2>/dev/null | grep -q "does match certificate"'), 'self-signed reuse check must judge -checkip by its output, not its exit code');
}

function s55b() {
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
}

function s56d() {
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
  shared.v213ManualState = v213ManualState;
  shared.v213SkipSh = v213SkipSh;
  shared.v213AcmeState = v213AcmeState;
}

function s58() {
  const { v213ManualState, v213SkipSh, v213AcmeState } = shared;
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
  assert.ok(v214AcmeSh.includes('if [ ! -f "${AC_DIR}/certs/fullchain.pem" ] || [ "$stored_domain" != "$acme_domain" ]; then _ac_restore=1; fi'),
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
}

function s60() {
  const { v213AcmeState } = shared;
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
}

function s66b() {
  const { v213AcmeState } = shared;
  // §66 (v20.22): manual cert same-domain switch back to ACME.
  // Manual deploy ran --remove (conf -> .conf.removed) and installed
  // the manual cert as fullchain.pem with cert_domain still equal to
  // the target, so neither old restore trigger fired and the reuse
  // check kept the manual cert live with renewal never re-registered.
  // Archive restore must also trigger when renewal is deregistered
  // (.conf.removed present, current conf missing/minimal).
  const v222AcmeSh = AC.features.cert.generate(v213AcmeState);
  assert.ok(v222AcmeSh.includes('local _ac_restore=0 _ac_sfx _ac_conf'), 'restore decision must be computed before the archive block');
  assert.ok(v222AcmeSh.includes('if [ "$_ac_restore" -eq 0 ] && [ -f "$HOME/.acme.sh/acme.sh" ]; then'),
    'deregistered-renewal check must run when the classic triggers did not fire');
  assert.ok(v222AcmeSh.includes('if [ -f "${_ac_conf}.removed" ] && { [ ! -f "$_ac_conf" ] || ! grep -q "^Le_Domain=" "$_ac_conf" 2>/dev/null; }; then _ac_restore=1; fi'),
    'deregistered renewal (.conf.removed + missing/minimal conf) must trigger archive restore');
  assert.ok(v222AcmeSh.includes('if [ "$_ac_restore" -eq 1 ] && [ -f "${AC_DIR}/certs/acme/${acme_domain}/cert.pem" ]'),
    'archive block must gate on the computed restore decision');
  assert.ok(v222AcmeSh.indexOf('_ac_restore=1; fi') < v222AcmeSh.indexOf('Reusing existing valid certificate'),
    'restore decision must precede the reuse return');
  if (BASH) {
    const chk = spawnSync(BASH.cmd, BASH.args, { input: v222AcmeSh, encoding: 'utf8' });
    assert.equal(chk.status, 0, `v222-acme: bash -n failed: ${chk.stderr}`);
  }
}


function s71() {
  // §71: clearing the bound domain after a reverse import must not
  // strand an ACME/manual cert and Naive in red errors, and nothing
  // is auto-selected: a persistent notice offers the two fallbacks.
  const mk = (cert, ip, protos) => { const s = AC.defaultState(); s.domain=''; s.serverIp=ip; s.features.cert.type=cert; s.selectedProtocols=protos; return s; };
  let s = mk('acme','198.51.100.7',['sb-naive','sb-hysteria2']);
  assert.equal(AC.domainCertIssue(s),true,'acme without domain is an issue to surface');
  assert.equal(s.features.cert.type,'acme','nothing is auto-selected on domain clear');
  let r = AC.applyDomainCertChoice(s,'sslip');
  assert.equal(r.switched,'sslip','user can pick sslip fallback');
  assert.ok(s.selectedProtocols.includes('sb-naive'),'Naive must be kept under sslip');
  assert.equal(AC.hasRealCert(s),true,'sslip fallback must count as a real cert');
  assert.ok(!AC.validate(s).errors.some(e=>e.includes('Naive')||e.includes('acme.sh')),'no cert/Naive red error after sslip choice');
  s = mk('manual','2001:db8::7',['sb-naive','sb-hysteria2']);
  assert.equal(AC.domainCertIssue(s),true,'manual without domain is an issue to surface');
  r = AC.applyDomainCertChoice(s,'selfsign');
  assert.equal(r.naiveRemoved,true,'Naive removal must be reported on selfsign choice');
  assert.ok(!s.selectedProtocols.includes('sb-naive'),'Naive must be dropped under selfsign');
  assert.equal(AC.domainCertIssue(mk('sslip','198.51.100.7',['sb-naive'])),false,'sslip needs no fallback');
  assert.equal(AC.domainCertIssue(mk('selfsign','198.51.100.7',['sb-hysteria2'])),false,'selfsign needs no fallback');
  s = mk('acme','198.51.100.7',['sb-naive']); s.domain='node.example.com';
  assert.equal(AC.domainCertIssue(s),false,'domain present must not trigger the notice');
  s = mk('sslip','198.51.100.7',['sb-naive']); s.domain='node.example.com';
  assert.equal(AC.certDomain(s),'198-51-100-7.sslip.io','sslip cert domain must win over a bound domain (cert is issued for the sslip hostname)');
  const appSrc = fs.readFileSync(path.join(ROOT,'web/js/app.js'),'utf8');
  assert.ok(appSrc.includes('refreshDomainCertNotice'),'domain clear must refresh the persistent notice');
  assert.ok(appSrc.includes('btn-domain-cert-sslip'),'notice must offer the sslip choice as a button');
}

function s73() {
  const src = fs.readFileSync(path.join(ROOT,'web/js/features/cert.js'),'utf8');
  assert.ok(src.includes('iptables -I INPUT -p tcp --dport 80 -j ACCEPT'),'HTTP-01 must open 80 via iptables before issue');
  assert.ok(src.includes('ip6tables -I INPUT -p tcp --dport 80 -j ACCEPT'),'HTTP-01 must open 80 via ip6tables before issue');
  assert.ok(src.includes('iptables -D INPUT -p tcp --dport 80 -j ACCEPT'),'HTTP-01 must close 80 via iptables after issue');
  assert.ok(src.includes('ip6tables -D INPUT -p tcp --dport 80 -j ACCEPT'),'HTTP-01 must close 80 via ip6tables after issue');
}

function s74() {
  const html = fs.readFileSync(path.join(ROOT,'web/index.html'),'utf8');
  assert.ok(html.includes('CF 源站证书不行'),'manual cert hint must warn CF origin certs do not work');
  const guide = fs.readFileSync(path.join(ROOT,'docs/GUIDE.md'),'utf8');
  assert.ok(guide.includes('Clash、sing-box 订阅和 Naive 用不了这种证书'),'guide must state CF origin cert limits');
}

export const blocks = [[9, 7, s09g], [9, 13, s09m], [9, 15, s09o], [10, 2, s10b], [10, 6, s10f], [15, 1, s15], [32, 1, s32], [33, 1, s33], [48, 4, s48d], [55, 2, s55b], [56, 4, s56d], [58, 1, s58], [60, 1, s60], [66, 2, s66b], [71, 1, s71], [73, 1, s73], [74, 1, s74]];
