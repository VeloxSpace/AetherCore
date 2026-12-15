// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
// Topic: cli. The aether command-line tool, ops lists and uninstall (del).
// Split from the former monolithic tests/verify.mjs by topic; each
// block keeps its original § number and assertions verbatim, and the
// runner executes blocks in original § order. Run via tests/verify.mjs.
import { assert, fs, path, spawnSync, vm, ROOT, JS_DIR, AC, BASH, shared } from './harness.mjs';

function s10c() {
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
}

function s20() {
  const { v12Changelog, v13Index } = shared;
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
  assert.ok(v12Changelog.slice(v12Changelog.indexOf('## [Unreleased]'), v12Changelog.indexOf('## [1.4.4]')).includes('Ops-command lists completed (v13)'), 'Unreleased section must record the v13 ops-list / del fix');

}

function s35() {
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
  assert.ok(v203CmdChangelog.slice(v203CmdChangelog.indexOf('## [Unreleased]'), v203CmdChangelog.indexOf('## [1.4.4]')).includes('Deploy command saved server-side (v20.3)'), 'Unreleased section must record the v20.3 aether cmd item');

  shared.v203IndexHtml = v203IndexHtml;
  shared.v203AetherCli = v203AetherCli;
}

function s36() {
  const { v203IndexHtml } = shared;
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
}

function s44b() {
  // §44 (v20.4, cont): `aether cmd` with no stored command must point at the
  // live shell history, not the history file — bash only flushes the file on
  // exit, so the file holds the pre-exit deployment while the newest command
  // is still only in memory. The old hint (`grep AC_CFG ~/.bash_history`)
  // is exactly what pulled the stale command on 2026-12-12 03:02 Taipei.
  const v204Cli = fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8');
  assert.ok(v204Cli.includes('history | grep AC_CFG | grep -v grep | tail -1'), 'aether cmd hint must read the live history, newest line only');
  assert.ok(!v204Cli.includes('grep AC_CFG ~/.bash_history'), 'aether cmd hint must not point at the history file any more');

}

function s46b() {
  const { certSource } = shared;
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
}

function s48a() {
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
}

function s59b() {
  const { v203Unreleased, v214KernelSh, v214ArgoSh } = shared;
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
  assert.ok(v203Unreleased.includes('Ownership markers removed, thorough uninstall (v20.14)'), 'Unreleased section must record the v20.14 marker-removal item');
}

function s62a() {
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
    "sed -i '/net.core.default_qdisc/d; /net.ipv4.tcp_congestion_control/d; /net.ipv4.tcp_fastopen/d; /net.core.rmem_max/d; /net.core.wmem_max/d; /vm.swappiness/d' /etc/sysctl.conf 2>/dev/null || true",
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
}

function s63a() {
  // §63 (v20.19): no `producer | grep -q` under pipefail in the CLI.
  // grep -q exits on first match, the producer takes SIGPIPE, and
  // pipefail flips the pipeline status at random — status dropped
  // lines and restart silently skipped services yet returned 0
  // (VPS-proven 2026-12-15). Unit existence goes through the
  // pipe-free unit_exists() LoadState check; del captures crontab
  // output into a variable before matching.
  const v219Cli = fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8');
  const v219Code = v219Cli.split('\n').filter((ln) => !ln.trim().startsWith('#')).join('\n');
  assert.ok(!v219Code.includes('list-unit-files'), 'aether-cli.sh must not pipe list-unit-files into grep (SIGPIPE under pipefail)');
  assert.ok(!v219Code.includes('| grep -q'), 'aether-cli.sh must contain no `| grep -q` pipeline (SIGPIPE under pipefail)');
  assert.ok(v219Cli.includes('unit_exists() {')
    && v219Cli.includes('systemctl show -p LoadState --value "$1"')
    && v219Cli.includes('[ "$load_state" != "not-found" ]'),
    'unit_exists must check LoadState without a pipe');
  assert.equal((v219Code.match(/unit_exists "\$s" \|\| continue/g) || []).length, 2,
    'update health check and restart must both gate on unit_exists');
  assert.ok(v219Code.includes('if unit_exists "$svc"; then'), 'status must gate on unit_exists');
  assert.ok(v219Code.includes('cron_lines=$(crontab -l 2>/dev/null || true)')
    && v219Code.includes('case "$cron_lines" in'),
    'del must capture crontab output before matching acme.sh');
  if (BASH) {
    const chk = spawnSync(BASH.cmd, BASH.args, { input: v219Cli, encoding: 'utf8' });
    assert.equal(chk.status, 0, `aether-cli.sh: bash -n failed: ${chk.stderr}`);
  }
}

function s66a() {
  // §66 (v20.22): del must delete the vm.swappiness line from
  // sysctl.conf too — runtime sysctl -w 60 alone was undone by the
  // sysctl -p reload reapplying the persisted 10 (VPS-proven
  // 2026-12-16 with a real /swapfile).
  const v222Cli = fs.readFileSync(path.join(ROOT, 'server/aether-cli.sh'), 'utf8');
  const v222Del = v222Cli.slice(v222Cli.indexOf('del|uninstall)'), v222Cli.indexOf('[OK] AetherCore 已完整卸载'));
  assert.ok(v222Del.includes('/vm.swappiness/d'), 'del sysctl.conf cleanup must delete the vm.swappiness line');
  assert.ok(v222Del.indexOf('/vm.swappiness/d') < v222Del.indexOf('\n    sysctl -p'),
    'swappiness line must be deleted before sysctl -p reloads sysctl.conf');
}

export const blocks = [[10, 3, s10c], [20, 1, s20], [35, 1, s35], [36, 1, s36], [44, 2, s44b], [46, 2, s46b], [48, 1, s48a], [59, 2, s59b], [62, 1, s62a], [63, 1, s63a], [66, 1, s66a]];
