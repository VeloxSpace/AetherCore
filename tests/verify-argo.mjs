// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
// Topic: argo. Argo tunnel carriers, addressing, SNI and fixed/temp switching.
// Split from the former monolithic tests/verify.mjs by topic; each
// block keeps its original § number and assertions verbatim, and the
// runner executes blocks in original § order. Run via tests/verify.mjs.
import { assert, fs, path, vm, ROOT, JS_DIR, AC, shared } from './harness.mjs';

function s09b() {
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

  shared.vmState = vmState;
}

function s09e() {
  const { allSh } = shared;
  assert.ok(allSh.includes('ac-argo-sync.sh'), 'Temp Argo must install boot domain sync hook');
  assert.ok(allSh.includes('vars.json'), 'Sub server must save vars.json for Argo refresh');

}

function s09h() {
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

}

function s17d() {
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
}

function s22() {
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
  assert.ok(v15Index.includes('js/protocols/registry.js?v=1.5.43'), 'registry.js must be referenced with the bumped ?v=1.5.43 cache-buster');
  const v15Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(v15Changelog.slice(v15Changelog.indexOf('## [Unreleased]'), v15Changelog.indexOf('## [1.4.4]')).includes('Preferred IP lands on Argo only (v15)'), 'Unreleased section must record the v15 CDN/Argo fix');

}

function s30() {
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
  assert.ok(v203Html.includes('?v=1.5.43'), 'cache stamp must be 1.5.43 after the v20.23 rebase');
  const v203Ui = fs.readFileSync(path.join(ROOT, 'web/js/ui.js'), 'utf8');
  assert.ok(v203Ui.includes("setVal('f-argo-service-url', 'http://127.0.0.1:'"), 'form fill must sync the Service URL with the Argo port');
  assert.ok(v203Ui.includes("urlInp.value = 'http://127.0.0.1:' + syncedPort"), 'carrier switch must sync the Service URL with the new port');
  const v203App = fs.readFileSync(path.join(ROOT, 'web/js/app.js'), 'utf8');
  assert.ok(v203App.includes('btn-copy-argo-url'), 'copy button must be wired to copyText');
  const v203Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(v203Changelog.slice(v203Changelog.indexOf('## [Unreleased]'), v203Changelog.indexOf('## [1.4.4]')).includes('Fixed-tunnel Service URL shown with copy button (v20.3)'), 'Unreleased section must record the v20.3 Service URL fix');

  shared.v203Ui = v203Ui;
}

function s41() {
  const { v203Ui, v203Unreleased } = shared;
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
  assert.ok(v203Unreleased.includes('gRPC is not an Argo carrier (v20.3)'), 'Unreleased section must record the v20.3 gRPC removal item');

}

function s43() {
  const { v203Unreleased } = shared;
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
  assert.ok(v203Unreleased.includes('Argo validation wording drops gRPC (v20.4)'), 'Unreleased section must record the v20.4 validator wording item');

}

function s49b() {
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
}

function s49d() {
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
}

export const blocks = [[9, 2, s09b], [9, 5, s09e], [9, 8, s09h], [17, 4, s17d], [22, 1, s22], [30, 1, s30], [41, 1, s41], [43, 1, s43], [49, 2, s49b], [49, 4, s49d]];
