// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
// Topic: ui. Wizard UI source-level behaviour: cards, presets, rail and step flow.
// Split from the former monolithic tests/verify.mjs by topic; each
// block keeps its original § number and assertions verbatim, and the
// runner executes blocks in original § order. Run via tests/verify.mjs.
import { assert, fs, path, vm, ROOT, JS_DIR, AC, lintBashScript, shared } from './harness.mjs';

function s03() {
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

}

function s09d() {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('width="17" height="15"'), 'Footer logo PNG must declare explicit HTML size');
  assert.ok(indexHtml.includes('width="14" height="14"'), 'Footer social SVGs must declare explicit HTML size');

}

function s11() {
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

}

function s16() {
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

  shared.uiSrc = uiSrc;
}

function s17a() {
  const { uiSrc } = shared;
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
}

function s21b() {
  const { v14Index } = shared;
  // (3) Theme: label names the CURRENT theme; init normalizes the
  // stored value; a head script applies the saved theme before paint.
  const v14ThemeSrc = fs.readFileSync(path.join(ROOT, 'web/js/theme.js'), 'utf8');
  assert.ok(v14ThemeSrc.includes("lbl.textContent = theme === 'dark' ? '曜石黑' : '极简白'"), 'Theme label must name the current theme (dark -> 曜石黑, light -> 极简白)');
  assert.ok(v14ThemeSrc.includes("if (saved !== 'dark') saved = 'light';"), 'Theme.init must normalize any stored value to dark/light');
  assert.ok(v14ThemeSrc.includes("AetherCore.icon(theme === 'dark' ? 'sun' : 'moon')"), 'Theme icon must still show the switch target');
  assert.ok(v14Index.includes('<span id="theme-label">极简白</span>'), 'Initial button label must match the initial light theme');
  assert.ok(v14Index.includes("localStorage.getItem('ac-theme')==='dark'?'dark':'light'"), 'A head script must apply the saved theme before first paint');
}

function s21d() {
  const { v14Index } = shared;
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
  shared.v14RailSrc = v14RailSrc;
}

function s25b() {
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
  shared.renderStep4 = renderStep4;
}

function s37() {
  const { v14RailSrc, v203IndexHtml } = shared;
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
}

function s38a() {
  const { v14RailSrc } = shared;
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
}

function s46d() {
  const { v203Unreleased } = shared;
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
  assert.ok(v203Unreleased.includes('Port-hop cleanup by marker only (v20.5)'), 'Unreleased section must record the v20.5 port-hop cleanup item');
  assert.ok(v203Unreleased.includes('`aether del` ownership guards (v20.5)'), 'Unreleased section must record the v20.5 del ownership item');
  assert.ok(v203Unreleased.includes('Local ZIP deploys stay local (v20.5)'), 'Unreleased section must record the v20.5 local-ZIP item');
  assert.ok(v203Unreleased.includes('Preset switch resets feature config (v20.5)'), 'Unreleased section must record the v20.5 preset reset item');
  assert.ok(v203Unreleased.includes('`install.sh` error helpers defined first (v20.5)'), 'Unreleased section must record the v20.5 install.sh item');
  assert.ok(v203Unreleased.includes('subscription 429 response adds `retry_after_seconds: 60` (v20.5)'), 'Unreleased section must record the v20.5 friendlier 429 item');

}

function s48i() {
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
}

function s49c() {
  const v208UiSrc = fs.readFileSync(path.join(JS_DIR, 'ui.js'), 'utf8');
  assert.ok(v208UiSrc.includes('function connLineFor(p, cfg, st)'), 'the card bottom summary must be a pure connLineFor helper');
  assert.ok(v208UiSrc.includes('function refreshCardSummary(pid, cardEl)'), 'the card bottom summary refresh must be a shared refreshCardSummary helper');
  assert.ok(v208UiSrc.includes('refreshCardSummary(protoId,'), 'editing a Step-4 field must refresh that card summary in place');
  assert.ok(v208UiSrc.includes('refreshCardSummary(pid,'), 'the rand-port button must refresh that card summary in place');
  assert.ok(v208UiSrc.includes("if (p.cipher) extraNotes.push('加密方式：' + p.cipher)"), 'VMess cards must show their cipher in the notes');
  assert.ok(v208UiSrc.includes('sniDisabled'), 'the SNI input must be disabled for an Argo carrier');
  assert.ok(v208UiSrc.includes('SNI 使用 Argo 隧道域名'), 'the card must explain that a carrier uses the Argo domain as SNI');
  // Switching Argo from fixed back to temp must clear the fixed pair.
}

function s52a() {
  const { renderStep4 } = shared;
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

  shared.v2011AppSrc = v2011AppSrc;
  shared.v2011Css = v2011Css;
  shared.v2011Index = v2011Index;
}

function s52d() {
  const { v2011AppSrc, v2011Index, v2011Css } = shared;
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

}

function s57() {
  const { v209Index, v213UiSrc } = shared;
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
}

export const blocks = [[3, 1, s03], [9, 4, s09d], [11, 1, s11], [16, 1, s16], [17, 1, s17a], [21, 2, s21b], [21, 4, s21d], [25, 2, s25b], [37, 1, s37], [38, 1, s38a], [46, 4, s46d], [48, 9, s48i], [49, 3, s49c], [52, 1, s52a], [52, 4, s52d], [57, 1, s57]];
