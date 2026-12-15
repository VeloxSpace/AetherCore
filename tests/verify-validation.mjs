// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
// Topic: validation. Configuration validation and step-gate error handling.
// Split from the former monolithic tests/verify.mjs by topic; each
// block keeps its original § number and assertions verbatim, and the
// runner executes blocks in original § order. Run via tests/verify.mjs.
import { assert, fs, path, ROOT, JS_DIR, AC, shared } from './harness.mjs';

function s09a() {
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

}

function s09i() {
  // Muse checks: invalid UUID must be rejected; AC_PROTOS with AC_ARGO must restore targetProto & argo.port
  const badUuidState = AC.defaultState();
  badUuidState.selectedProtocols = ['xr-vless-reality'];
  badUuidState.protoConfig['xr-vless-reality'] = { port: 443, uuid: 'not-a-valid-uuid' };
  assert.ok(AC.validate(badUuidState).errors.some((e) => e.includes('UUID 格式无效')), 'Invalid UUID must trigger validation error');

}

function s18a() {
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
  shared.v12WizardSrc = v12WizardSrc;
}

function s19b() {
  const { v12WizardSrc } = shared;
  const v13AcmeState = AC.defaultState();
  v13AcmeState.serverIp = '203.0.113.10';
  v13AcmeState.selectedProtocols = ['xr-vless-reality'];
  v13AcmeState.features.cert.type = 'acme';
  v13AcmeState.features.cert.provider = 'http';
  v13AcmeState.domain = '';
  const v13AcmeDiag = AC.validate(v13AcmeState);
  assert.ok(v13AcmeDiag.errors.some((e) => e.includes('Let\'s Encrypt')), 'ACME with no domain must still be a hard error (at Step 5)');
  assert.ok(!/step === 4 && fromStep/.test(v12WizardSrc), 'Wizard.go must not gate Step 4 entry on validation at all any more');
}

function s21a() {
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
  shared.v14Index = v14Index;
}

function s48j() {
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
}

function s52c() {
  const { v2011AppSrc, v2011Css } = shared;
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

}

function s66c() {
  // §66 (v20.22): Argo carrier XHTTP with TLS mode none — none strips
  // origin TLS only (Argo already does), the client still speaks TLS
  // to the Cloudflare edge and the link keeps security=tls, identical
  // to auto under Argo. Validator must warn so none is not mistaken
  // for plaintext; auto/tls must not warn.
  const v222State = AC.defaultState();
  v222State.selectedProtocols = ['xr-xhttp-tls'];
  v222State.protoConfig['xr-xhttp-tls'] = Object.assign({}, v222State.protoConfig['xr-xhttp-tls'], { security: 'none' });
  v222State.features.argo = { enabled: true, type: 'fixed', protocol: 'http2', targetProto: 'xr-xhttp-tls', port: 8444, domain: 'argo.example.com', token: 'x'.repeat(40) };
  const v222Diag = AC.validate(v222State);
  assert.ok(v222Diag.warnings.some((w) => w.includes('TLS 模式为 none') && w.includes('security=tls')),
    'Argo XHTTP carrier with security=none must warn that edge TLS stays');
  v222State.protoConfig['xr-xhttp-tls'].security = 'auto';
  assert.ok(!AC.validate(v222State).warnings.some((w) => w.includes('TLS 模式为 none')),
    'Argo XHTTP carrier with security=auto must not warn');
}

export const blocks = [[9, 1, s09a], [9, 9, s09i], [18, 1, s18a], [19, 2, s19b], [21, 1, s21a], [48, 10, s48j], [52, 3, s52c], [66, 3, s66c]];
