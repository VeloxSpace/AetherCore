// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
// Topic: docs-guards. Documentation, changelog, cache-stamp and repository hygiene guards.
// Split from the former monolithic tests/verify.mjs by topic; each
// block keeps its original § number and assertions verbatim, and the
// runner executes blocks in original § order. Run via tests/verify.mjs.
import { assert, fs, path, ROOT, JS_DIR, shared } from './harness.mjs';

function s01() {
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

}

function s08() {
  // 8. SPDX / Copyright headers & zero legacy-string hygiene check
  const spdxTargets = ['install.sh', 'server/aether-cli.sh', 'server/apply_cfg.py', 'tests/verify.mjs', 'tests/harness.mjs', 'tests/verify-protocols.mjs', 'tests/verify-subscriptions.mjs', 'tests/verify-cert.mjs', 'tests/verify-warp.mjs', 'tests/verify-argo.mjs', 'tests/verify-import.mjs', 'tests/verify-deploy.mjs', 'tests/verify-cli.mjs', 'tests/verify-ui.mjs', 'tests/verify-ui-dom.mjs', 'tests/verify-validation.mjs', 'tests/verify-docs-guards.mjs'];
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

}

function s09k() {
  for (const rel of ['web/index.html', 'README.md', 'CHANGELOG.md', 'SECURITY.md']) {
    const buf = fs.readFileSync(path.join(ROOT, rel));
    assert.ok(!buf.includes(0) && !buf.toString('utf8').includes('\uFFFD'), `UTF-8 integrity check failed for ${rel}`);
  }

}

function s12() {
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

}

function s13b() {
  const v6Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(v6Changelog.slice(v6Changelog.indexOf('## [Unreleased]'), v6Changelog.indexOf('## [1.4.4]')).includes('Service Start Retry & Wait'), 'Unreleased section must record the service start retry fix');


}

function s17f() {
  const v10Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(v10Changelog.slice(v10Changelog.indexOf('## [Unreleased]'), v10Changelog.indexOf('## [1.4.4]')).includes('Card Descriptions'), 'Unreleased section must record the v10 card/VMess/xhttp fix');
  assert.ok(v10Changelog.slice(v10Changelog.indexOf('## [Unreleased]'), v10Changelog.indexOf('## [1.4.4]')).includes('XHTTP-UDP Is UDP/H3 Again'), 'Unreleased section must record the v10 XHTTP-UDP revert');

}

function s18b() {
  const v12Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(v12Changelog.slice(v12Changelog.indexOf('## [Unreleased]'), v12Changelog.indexOf('## [1.4.4]')).includes('Port-Conflict Deadlock'), 'Unreleased section must record the v12 port-conflict deadlock fix');

  shared.v12Changelog = v12Changelog;
}

function s19a() {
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
  assert.ok(v13Index.includes('js/wizard.js?v=1.5.42'), 'wizard.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  assert.ok(v13Index.includes('js/validator.js?v=1.5.42'), 'validator.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  shared.v13Index = v13Index;
}

function s19c() {
  const { v12Changelog } = shared;
  assert.ok(v12Changelog.slice(v12Changelog.indexOf('## [Unreleased]'), v12Changelog.indexOf('## [1.4.4]')).includes('Step-4 Entry Never Blocks'), 'Unreleased section must record the v13 Step-4 / cache-buster fix');

}

function s21e() {
  const { v14Index } = shared;
  assert.ok(!v14Index.includes('?v=1.5.8'), 'No asset may still reference the stale ?v=1.5.8 cache-buster');
  assert.ok(v14Index.includes('js/wizard.js?v=1.5.42'), 'wizard.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  assert.ok(v14Index.includes('js/validator.js?v=1.5.42'), 'validator.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  assert.ok(v14Index.includes('js/theme.js?v=1.5.42'), 'theme.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  assert.ok(v14Index.includes('js/rail.js?v=1.5.42'), 'rail.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  assert.ok(v14Index.includes('js/generators/cmdline.js?v=1.5.42'), 'cmdline.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  assert.ok(v14Index.includes('js/ui.js?v=1.5.42'), 'ui.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  const v14Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(v14Changelog.slice(v14Changelog.indexOf('## [Unreleased]'), v14Changelog.indexOf('## [1.4.4]')).includes('Step-1 Validation Blocks Next (v14)'), 'Unreleased section must record the v14 Step-1 fix');

}

function s25c() {
  // (d) Cache-buster moves with the script change; changelog records it.
  const v18Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
  assert.ok(!v18Index.includes('?v=1.5.11'), 'No asset may still reference the stale ?v=1.5.11 cache-buster');
  assert.ok(v18Index.includes('js/generators/cmdline.js?v=1.5.42'), 'cmdline.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  assert.ok(v18Index.includes('js/ui.js?v=1.5.42'), 'ui.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  const v18Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(v18Changelog.slice(v18Changelog.indexOf('## [Unreleased]'), v18Changelog.indexOf('## [1.4.4]')).includes('反向导入不再清空已填内容 (v18)'), 'Unreleased section must record the v18 import fix');
  assert.ok(v18Changelog.slice(v18Changelog.indexOf('## [Unreleased]'), v18Changelog.indexOf('## [1.4.4]')).includes('第 4 步只读生效行补齐四项、SNI 不再显示占位符 (v18)'), 'Unreleased section must record the v18 Step-4 fix');

}

function s25f() {
  const v19Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
  assert.ok(!v19Index.includes('?v=1.5.12'), 'No asset may still reference the stale ?v=1.5.12 cache-buster');
  assert.ok(v19Index.includes('js/generators/bash.js?v=1.5.42'), 'bash.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  assert.ok(v19Index.includes('js/protocols/xray/cdn.js?v=1.5.42'), 'cdn.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  assert.ok(v19Index.includes('js/protocols/singbox/edge.js?v=1.5.42'), 'edge.js must be referenced with the bumped ?v=1.5.42 cache-buster');
  const v19Changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(v19Changelog.slice(v19Changelog.indexOf('## [Unreleased]'), v19Changelog.indexOf('## [1.4.4]')).includes('Reality 密钥自检+持久化 (v19)'), 'Unreleased section must record the v19 Reality fix');
  assert.ok(v19Changelog.slice(v19Changelog.indexOf('## [Unreleased]'), v19Changelog.indexOf('## [1.4.4]')).includes('VMess allowInsecure 改布尔值 (v19)'), 'Unreleased section must record the v19 VMess fix');
  assert.ok(v19Changelog.slice(v19Changelog.indexOf('## [Unreleased]'), v19Changelog.indexOf('## [1.4.4]')).includes('XHTTP 链接加 vcn (v19)'), 'Unreleased section must record the v19 XHTTP vcn fix');

}

function s48k() {
  const { v203Unreleased } = shared;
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
  const v207VerifySrc = fs.readFileSync(path.join(ROOT, 'tests/harness.mjs'), 'utf8');
  assert.ok(v207VerifySrc.includes('AETHER_BASH'), 'the test suite must honour an AETHER_BASH override');
  assert.ok(v207VerifySrc.includes('resolveBash'), 'the test suite must resolve bash (Git Bash / WSL) instead of assuming plain bash');
  const v207Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
  assert.ok(v207Index.includes('?v=1.5.42'), 'wizard cache stamp must be ?v=1.5.42');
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

}

function s49e() {
  const { v203Unreleased } = shared;
  const v208Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
  assert.ok(v208Index.includes('?v=1.5.42'), 'wizard cache stamp must be ?v=1.5.42');
  assert.ok(!v208Index.includes('?v=1.5.23'), 'no stale ?v=1.5.23 reference may remain');
  assert.ok(v203Unreleased.includes('VLESS Reality 流控下拉框去掉“无”，Vision 写死 (v20.8)'), 'Unreleased section must record the v20.8 flow item');
  assert.ok(v203Unreleased.includes('第 4 步卡片底部摘要改端口后立即更新 (v20.8)'), 'Unreleased section must record the v20.8 summary item');
  assert.ok(v203Unreleased.includes('VMess 卡片显示加密方式，Argo 承载时 SNI 框禁用 (v20.8)'), 'Unreleased section must record the v20.8 VMess item');
  assert.ok(v203Unreleased.includes('切 Argo 回临时隧道时固定域名/Token 不再残留 (v20.8)'), 'Unreleased section must record the v20.8 Argo item');

}

function s50b() {
  const { v203Unreleased } = shared;
  const v209Index = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
  assert.ok(v209Index.includes('?v=1.5.42'), 'wizard cache stamp must be ?v=1.5.42');
  assert.ok(!v209Index.includes('?v=1.5.24'), 'no stale ?v=1.5.24 reference may remain');
  assert.ok(v203Unreleased.includes('aether warp 热切换不再因校验临时文件缺 .json 后缀失败 (v20.9)'), 'Unreleased section must record the v20.9 warp-switch item');
  assert.ok(v203Unreleased.includes('部署完先验 WARP 出口再报完成 (v20.9)'), 'Unreleased section must record the v20.9 WARP-readiness item');

  shared.v209Index = v209Index;
}

function s51b() {
  const { v209Index } = shared;
  assert.ok(!v209Index.includes('?v=1.5.25'), 'no stale ?v=1.5.25 reference may remain');

}

function s52e() {
  const { v203Unreleased, v2011Index } = shared;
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
  assert.ok(v2011Index.includes('?v=1.5.42'), 'the cache stamp must be ?v=1.5.42 after the v20.11-fix3 change');

}

function s55c() {
  const { v203Unreleased, v209Index } = shared;
  assert.ok(v209Index.includes('?v=1.5.42'), 'wizard cache stamp must be ?v=1.5.42');
  assert.ok(!v209Index.includes('?v=1.5.26'), 'no stale ?v=1.5.26 reference may remain');
  assert.ok(v203Unreleased.includes('WARP 双核凭据隔离，热切换不再同钥抢握手 (v20.12)'), 'Unreleased section must record the v20.12 split-credential item');
  assert.ok(v203Unreleased.includes('热切换失败自愈：重启不行就重签独立凭据 (v20.12)'), 'Unreleased section must record the v20.12 self-heal item');
  assert.ok(v203Unreleased.includes('aether warp off 彻底关看门狗，status 双口探针 (v20.12)'), 'Unreleased section must record the v20.12 watchdog/status item');
  assert.ok(v203Unreleased.includes('ACME 证书归档，切自签不再烧 Let\'s Encrypt 名额 (v20.12)'), 'Unreleased section must record the v20.12 ACME archive item');
}

function s56e() {
  const { v209Index } = shared;
  // (1) Mihomo labels renamed, no bare "Clash Meta" left in UI sources.
  for (const [label, src] of [['index.html', v209Index],
      ['wizard.js', fs.readFileSync(path.join(JS_DIR, 'wizard.js'), 'utf8')],
      ['clash.js', fs.readFileSync(path.join(JS_DIR, 'generators/clash.js'), 'utf8')]]) {
    assert.ok(src.includes('Clash Meta / Mihomo'), `${label} must say Clash Meta / Mihomo`);
    assert.ok(!src.split('Clash Meta / Mihomo').join('').includes('Clash Meta'), `${label} must not keep a bare Clash Meta label`);
  }
}

function s61c() {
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
}

function s62b() {
  const { v203Unreleased, v209Index } = shared;
  // Bookkeeping: stamp and changelog.
  assert.ok(v209Index.includes('?v=1.5.42'), 'wizard cache stamp must be ?v=1.5.42');
  assert.ok(!v209Index.includes('?v=1.5.36'), 'no stale ?v=1.5.36 reference may remain');
  assert.ok(v203Unreleased.includes('aether del 补清 Swap 与 BBR/TFO sysctl 残留 (v20.17)'), 'Unreleased section must record the v20.17 del-cleanup item');
  assert.ok(v203Unreleased.includes('三处小边角：Socks5 回环导出、AC_SUB 强校验、Mihomo 文案补齐 (v20.16)'), 'Unreleased section must record the v20.16 edge-fixes item');
  assert.ok(v203Unreleased.includes('归档恢复续签补全：先把 .conf.removed 挪回来 (v20.15)'), 'Unreleased section must record the v20.15 conf-restore item');
  assert.ok(v203Unreleased.includes('证书三处缺口：--remove 去闸门、归档恢复重注册续签、异域名走归档 (v20.14)'), 'Unreleased section must record the v20.14 cert-gaps item');
  assert.ok(v203Unreleased.includes('反向导入三道闸门，别人的指令导不进来 (v20.13)'), 'Unreleased section must record the v20.13 import-gates item');
  assert.ok(v203Unreleased.includes('Socks5 留着但加防呆护栏 (v20.13)'), 'Unreleased section must record the v20.13 socks5 item');
  assert.ok(v203Unreleased.includes('切自签/手动证书时停掉 acme.sh 续签 (v20.13)'), 'Unreleased section must record the v20.13 acme-remove item');
  assert.ok(v203Unreleased.includes('场景预设可取消、Naive 提示改字 (v20.13)'), 'Unreleased section must record the v20.13 UI follow-up item');
}

function s64() {
  // 64. Docs page sync guard: docs/index.html is generated from
  // docs/GUIDE.md; if the guide gains a section or key wording changes
  // without regenerating the page, CI must fail instead of drifting.
  const guideMd = fs.readFileSync(path.join(ROOT, 'docs/GUIDE.md'), 'utf8');
  const guidePage = fs.readFileSync(path.join(ROOT, 'docs/index.html'), 'utf8');
  const headings = [...guideMd.matchAll(/^## (.+)$/gm)].map((m) => m[1].replace(/`/g, ''));
  assert.equal(headings.length, 8, 'GUIDE.md must keep its 8 top-level sections');
  for (const heading of headings) {
    assert.ok(guidePage.includes(heading), `docs/index.html is missing GUIDE.md section: ${heading}`);
  }
  for (const phrase of ['自动过滤', 'Clash Meta / Mihomo', 'aethercore-hop', '部署命令即配置存档', '来源闸门', 'Socks5 连不上']) {
    assert.ok(guidePage.includes(phrase), `docs/index.html is missing key phrase: ${phrase}`);
  }
  assert.ok(guidePage.includes('href="../web/index.html"'), 'docs page must link back to the console');
  assert.ok(!/src="https?:|href="https?:\/\/[^"]*\.(css|js)"/.test(guidePage),
    'docs page must stay self-contained (no external scripts or stylesheets)');
}

function s67() {
  // 67. Step 5 deliverable vs preview clarity & desktop/docs UI polish (v20.23).
  const idxHtml = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
  assert.ok(!idxHtml.includes('?v=1.5.41'), 'no stale ?v=1.5.41 cache-buster may remain');
  assert.equal((idxHtml.match(/class="preview-notice"/g) || []).length, 4, 'all 4 Step 5 preview panels must display a preview-notice banner');
  for (const label of ['节点链接 (预览)', 'Clash Meta / Mihomo (预览)', 'Sing-box (预览)', '聚合订阅 (预览)']) {
    assert.ok(idxHtml.includes(label), `Step 5 tab must clearly mark preview: ${label}`);
  }
  const docsHtml = fs.readFileSync(path.join(ROOT, 'docs/index.html'), 'utf8');
  assert.ok(docsHtml.includes('type="text" id="doc-search"'), 'docs search input must use type="text" to avoid duplicate native clear buttons');
  assert.ok(docsHtml.includes('.doc-card td code{white-space:nowrap}'), 'docs table inline codes must stay unbroken');
}

export const blocks = [[1, 1, s01], [8, 1, s08], [9, 11, s09k], [12, 1, s12], [13, 2, s13b], [17, 6, s17f], [18, 2, s18b], [19, 1, s19a], [19, 3, s19c], [21, 5, s21e], [25, 3, s25c], [25, 6, s25f], [48, 11, s48k], [49, 5, s49e], [50, 2, s50b], [51, 2, s51b], [52, 5, s52e], [55, 3, s55c], [56, 5, s56e], [61, 3, s61c], [62, 2, s62b], [64, 1, s64], [67, 1, s67]];
