/**
 * `pnpm lint:baseline [--add] [workspace…]`: prunes the lint ratchet
 * baselines (lint-baseline.json in each workspace). By default it only lowers
 * or removes entries, so it is safe to run after any change, including on a
 * merged tree whose baselined files were fixed or deleted elsewhere. `--add`
 * records the current counts exactly, adding and raising entries: use it only
 * to adopt a new ratchet rule or a deliberate exception, and say why in the
 * commit. Workspaces are directories such as `packages/auth`; all by default.
 */
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

import { updateBaselines } from './command.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { add: { type: 'boolean', default: false } },
});
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const results = updateBaselines({
  repoRoot,
  mode: values.add ? 'add' : 'prune',
  ...(positionals.length > 0 ? { workspaces: positionals.map((dir) => dir.replace(/\/+$/u, '')) } : {}),
});
let changed = 0;
for (const { workspace, changes, total } of results) {
  for (const { rule, file, before, after } of changes) {
    changed++;
    console.log(`${workspace}: ${rule} ${file} ${String(before)} → ${String(after)}`);
  }
  console.log(`${workspace}: ${String(total)} baselined violation${total === 1 ? '' : 's'}`);
}
console.log(changed === 0 ? 'Baselines are current.' : `Updated ${String(changed)} baseline entr${changed === 1 ? 'y' : 'ies'}.`);
