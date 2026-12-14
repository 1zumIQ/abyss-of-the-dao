import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { wikiSuitesSelecting } from './fixtures/wiki-suite-selection';

/**
 * `pnpm test:e2e:wiki-apps [Playwright arguments]`: the Wiki suites as their
 * cached Turbo tasks, one after another. Arguments reach Playwright in each
 * suite where they select a test; the other suites do not run, so a focused
 * run does not fail on the suites it filters out. Arguments that select no
 * test in any suite fail, as Playwright does.
 */
const arguments_ = process.argv.slice(2);
if (arguments_[0] === '--') arguments_.shift();
const selected = await wikiSuitesSelecting(arguments_);
if (selected.length === 0) {
  console.error(`No Wiki suite has a test these arguments select: ${arguments_.join(' ')}`);
  process.exit(1);
}
const run = spawnSync('pnpm', [
  'exec', 'turbo', 'run', ...selected.map((suite) => `test:wiki-${suite}`),
  '--filter=@daoyuan/e2e', '--concurrency=1', '--output-logs=new-only',
  ...(arguments_.length > 0 ? ['--', ...arguments_] : []),
], { cwd: resolve(import.meta.dirname, '..'), stdio: 'inherit' });
process.exit(run.status ?? 1);
