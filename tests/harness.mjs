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


// Shared fixtures produced by earlier blocks and consumed by later ones.
// Topic files export blocks tagged by original § number; the runner
// executes them in original § order, and this object is the only
// cross-block state besides AC.state itself.
export const shared = {};

export { assert, fs, path, spawnSync, vm, ROOT, JS_DIR, AC, BASH, lintBashScript };
