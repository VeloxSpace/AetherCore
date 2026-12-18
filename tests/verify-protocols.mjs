// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
// Topic: protocols. Protocol definitions, links, inbounds and per-protocol behaviour.
// Split from the former monolithic tests/verify.mjs by topic; each
// block keeps its original § number and assertions verbatim, and the
// runner executes blocks in original § order. Run via tests/verify.mjs.
import { assert, fs, path, vm, ROOT, JS_DIR, AC, lintBashScript, shared } from './harness.mjs';

function s02() {
  // 2. Protocol count
  assert.equal(AC.protocols.length, 18, 'Expected 18 total protocols');
  assert.equal(AC.getProtosByCore('xray').length, 10, 'Expected 10 Xray protocols');
  assert.equal(AC.getProtosByCore('singbox').length, 8, 'Expected 8 Sing-box protocols');

}

function s09f() {
  const { xrSrv } = shared;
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

}

function s10d() {
  const { v2State, v2Links, v2Sb } = shared;
  // naive outbound and rejects the config, and ?insecure=1 is not a
  // standard naive+https parameter. Under self-signed Naive is not
  // generated at all (no link, no sing-box outbound, no server inbound).
  assert.ok(!v2Links.some((x) => x.id === 'sb-naive'), 'No Naive link may be generated under self-signed');
  assert.ok(!v2Sb.outbounds.some((o) => o.type === 'naive'), 'No Naive sing-box outbound may be generated under self-signed');
  assert.ok(AC.validate(v2State).errors.some((e) => e.includes('NaiveProxy')), 'Validator must reject Naive under self-signed');
}

function s17b() {
  const { v8Links } = shared;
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
}

function s17e() {
  const { v7State } = shared;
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
}

function s24() {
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
  assert.ok(v17Changelog.slice(v17Changelog.indexOf('## [Unreleased]'), v17Changelog.indexOf('## [1.4.4]')).includes('XHTTP Vision + ML-KEM tier (v17)'), 'Unreleased section must record the v17 XHTTP Vision档');
  const v17Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
  assert.ok(!v17Index.includes('?v=1.5.10'), 'No asset may still reference the stale ?v=1.5.10 cache-buster');
  assert.ok(v17Index.includes('js/protocols/xray/cdn.js?v=1.5.47'), 'cdn.js must be referenced with the bumped ?v=1.5.47 cache-buster');

}

function s25d() {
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
    assert.ok(link.includes('&vcn=203-0-113-10.sslip.io'), `${id} link must carry vcn=<sslip cert domain> under sslip even when a domain is set (cert is issued for the sslip hostname)`);
    assert.ok(!link.includes('vcn=www.cloudflare.com'), `${id} link must not hardcode vcn=www.cloudflare.com when a domain is set`);
  }
}

function s27() {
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

}

function s45() {
  const { certSource, v203Unreleased } = shared;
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
  assert.ok(v203Unreleased.includes('VMess cipher back to auto (v20.5)'), 'Unreleased section must record the v20.5 VMess cipher item');
  assert.ok(v203Unreleased.includes('SB-VMess-WS SNI alignment (v20.5)'), 'Unreleased section must record the v20.5 SB-VMess-WS self-signed item');

}

function s49a() {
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
}

function s56b() {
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
  shared.v213UiSrc = v213UiSrc;
}

function s61a() {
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
}

export const blocks = [[2, 1, s02], [9, 6, s09f], [10, 4, s10d], [17, 2, s17b], [17, 5, s17e], [24, 1, s24], [25, 4, s25d], [27, 1, s27], [45, 1, s45], [49, 1, s49a], [56, 2, s56b], [61, 1, s61a]];
