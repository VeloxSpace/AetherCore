// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
// Thin runner for the topic-split regression suite. Each topic file
// exports its blocks tagged [section, sub-block, fn]; blocks run in
// original § order exactly as in the former monolithic verify.mjs, so
// cross-section fixtures and AC.state see the identical sequence.
// Shared setup and fixtures live in tests/harness.mjs.
import { blocks as ProtocolsBlocks } from './verify-protocols.mjs';
import { blocks as SubscriptionsBlocks } from './verify-subscriptions.mjs';
import { blocks as CertBlocks } from './verify-cert.mjs';
import { blocks as WarpBlocks } from './verify-warp.mjs';
import { blocks as ArgoBlocks } from './verify-argo.mjs';
import { blocks as ImportBlocks } from './verify-import.mjs';
import { blocks as DeployBlocks } from './verify-deploy.mjs';
import { blocks as CliBlocks } from './verify-cli.mjs';
import { blocks as UiBlocks } from './verify-ui.mjs';
import { blocks as UiDomBlocks } from './verify-ui-dom.mjs';
import { blocks as ValidationBlocks } from './verify-validation.mjs';
import { blocks as DocsGuardsBlocks } from './verify-docs-guards.mjs';

const all = [ProtocolsBlocks, SubscriptionsBlocks, CertBlocks, WarpBlocks, ArgoBlocks, ImportBlocks, DeployBlocks, CliBlocks, UiBlocks, UiDomBlocks, ValidationBlocks, DocsGuardsBlocks].flat();
all.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
for (let i = 1; i < all.length; i++) {
  if (all[i][0] === all[i - 1][0] && all[i][1] === all[i - 1][1]) {
    throw new Error(`duplicate test block §${all[i][0]}.${all[i][1]}`);
  }
}
for (const [, , run] of all) run();

console.log('AETHERCORE ALL TESTS PASSED (vx+ax upgrades, zero-emoji UI, 18 protocols, 11 WARP apps, ML-KEM-768, sslip.io, SPDX)');
