// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
// Topic: subscriptions. Aggregate, Clash Meta / Mihomo and sing-box subscriptions, plus the subscription server.
// Split from the former monolithic tests/verify.mjs by topic; each
// block keeps its original § number and assertions verbatim, and the
// runner executes blocks in original § order. Run via tests/verify.mjs.
import { assert, fs, path, ROOT, JS_DIR, AC, shared } from './harness.mjs';

function s09n() {
  const { allSh } = shared;
  assert.ok(allSh.includes('fullchain.pem'), 'Subscription HTTPS server must prefer fullchain.pem');
  assert.ok(!allSh.includes('"VPS_IP": os.environ.get("CERT_DOM")'), 'sub-server must not overwrite VPS_IP with CERT_DOM');
  assert.ok(allSh.includes('-j RETURN'), 'Port-hop must exempt active UDP primary ports with RETURN');

}

function s10a() {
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
  shared.v2State = v2State;
  shared.v2Links = v2Links;
  shared.v2Sb = v2Sb;
}

function s10e() {
  const { v2Sh } = shared;
  // Subscription server returns generic errors and never logs token-bearing request paths.
  assert.ok(v2Sh.includes('import http.server, json, os, ssl, sys, threading, time, urllib.parse'), 'sub_server.py must import sys at the top, before the handler class');
  assert.ok(v2Sh.includes('def log_message(self, fmt, *a): pass'), 'sub server must suppress token-bearing request path logs');
  assert.ok(v2Sh.includes('subscription server error'), 'sub server must return a readable 500 on handler errors');
  assert.ok(v2Sh.includes('falling back to HTTP'), 'sub server must warn when a CA cert fails to load and it falls back to HTTP (self-signed serves HTTP by design)');
}

function s14() {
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
  assert.ok(v7Changelog.slice(v7Changelog.indexOf('## [Unreleased]'), v7Changelog.indexOf('## [1.4.4]')).includes('Self-signed subscriptions serve HTTP'), 'Unreleased section must record the v7 subscription fix');

  shared.v7State = v7State;
  shared.certSource = certSource;
}

function s17c() {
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
}

function s26() {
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
  assert.ok(v191Index.includes('js/protocols/xray/reality.js?v=1.5.46'), 'reality.js must be referenced with the bumped ?v=1.5.46 cache-buster');
  assert.ok(v191Index.includes('js/protocols/singbox/reality-tls.js?v=1.5.46'), 'reality-tls.js must be referenced with the bumped ?v=1.5.46 cache-buster');


}

function s28() {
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

}

function s31() {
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
  assert.ok(v203SubChangelog.slice(v203SubChangelog.indexOf('## [Unreleased]'), v203SubChangelog.indexOf('## [1.4.4]')).includes('Subscription self-check retries (v20.3)'), 'Unreleased section must record the v20.3 subscription self-check retry');

}

function s38b() {
  const { v203AetherCli } = shared;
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
  for (const item of ['Step 5 shortcut buttons (v20.3)', 'CDN preset renamed Argo preferred IP (v20.3)', 'summary rail IP-preference row and one-line tuning row (v20.3)', 'rail error title renamed and subscription rate limit 60/min per IP (v20.3)', 'Reality public-key derivation via `xray x25519 -i` only (v20.3)']) {
    assert.ok(v203Unreleased.includes(item), `Unreleased section must record the v20.3 tails item: ${item}`);
  }
  shared.v203Unreleased = v203Unreleased;
}

function s40() {
  const { v203Unreleased } = shared;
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
  assert.ok(v203Unreleased.includes('Sing-box subscription `default_domain_resolver` (v20.3)'), 'Unreleased section must record the v20.3 sing-box default_domain_resolver item');

}

function s42() {
  const { v203Unreleased } = shared;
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
  assert.ok(v203Unreleased.includes('Any-Reality excluded from Clash subscription (v20.3)'), 'Unreleased section must record the v20.3 Any-Reality removal item');

}

function s48e() {
  const v207XrReality = AC.getProto('xr-vless-reality');
  const v207MlkemState = AC.defaultState();
  v207MlkemState.serverIp = '203.0.113.10';
  v207MlkemState.mlkem768 = true;
  v207MlkemState.selectedProtocols = ['xr-vless-reality'];
  v207MlkemState.protoConfig = { 'xr-vless-reality': { port: 443, uuid: AC.uuid(), dest: 'www.apple.com:443', sni: 'www.apple.com', shortId: 'a1b2c3d4e5f6' } };
  assert.strictEqual(v207XrReality.buildSingboxClient(v207MlkemState.protoConfig['xr-vless-reality'], v207MlkemState), null, 'XR-Reality must not appear in the sing-box subscription while ML-KEM-768 is on (sing-box cannot do VLESS Encryption)');
  v207MlkemState.mlkem768 = false;
  assert.ok(v207XrReality.buildSingboxClient(v207MlkemState.protoConfig['xr-vless-reality'], v207MlkemState), 'XR-Reality must still appear in the sing-box subscription with ML-KEM-768 off');
}

function s56c() {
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
}

function s69() {
  // §69: WebRTC blocking (sing-box + Clash Meta / Mihomo) & Clash fake-ip DNS.
  const s69State = AC.defaultState();
  s69State.serverIp = '203.0.113.10';
  s69State.selectedProtocols = ['xr-vless-reality', 'sb-hysteria2'];

  const s69Sb = JSON.parse(AC.generators.singboxSub.generate(s69State));
  const sbRules = s69Sb.route.rules;
  assert.ok(sbRules.some((r) => r.protocol === 'stun' && r.action === 'reject'), 'sing-box subscription must reject STUN protocol');
  assert.ok(sbRules.some((r) => Array.isArray(r.domain_keyword) && r.domain_keyword.includes('stun') && !r.domain_keyword.includes('turn') && r.action === 'reject'),
    'sing-box subscription must reject stun domain keyword without blocking turn');
  assert.ok(sbRules.some((r) => r.network === 'udp' && Array.isArray(r.port) && r.port.includes(3478) && r.action === 'reject'),
    'sing-box subscription must reject UDP 3478 for WebRTC');

  const s69Clash = AC.generators.clash.generate(s69State);
  for (const snippet of [
    'dns:',
    'enhanced-mode: fake-ip',
    'default-nameserver:',
    'proxy-server-nameserver:',
    'https://dns.alidns.com/dns-query',
    'https://1.1.1.1/dns-query',
    '- DOMAIN-KEYWORD,stun,REJECT',
    '- AND,((DST-PORT,3478),(NETWORK,UDP)),REJECT',
  ]) {
    assert.ok(s69Clash.includes(snippet), `Clash YAML must include ${snippet}`);
  }
  assert.ok(!s69Clash.includes('DOMAIN-KEYWORD,turn'), 'Clash YAML must not block broad turn domains');
}

export const blocks = [[9, 14, s09n], [10, 1, s10a], [10, 5, s10e], [14, 1, s14], [17, 3, s17c], [26, 1, s26], [28, 1, s28], [31, 1, s31], [38, 2, s38b], [40, 1, s40], [42, 1, s42], [48, 5, s48e], [56, 3, s56c], [69, 1, s69]];
