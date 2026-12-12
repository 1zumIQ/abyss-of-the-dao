import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

import { wikiSuites } from './wiki-suites';

const e2eDirectory = resolve(import.meta.dirname, '..');

/** The number of tests Playwright selects in a suite with these arguments, from its own listing. */
function selectedTests(suite: string, arguments_: readonly string[]): Promise<number> {
  const listing = spawn('pnpm', [
    'exec', 'playwright', 'test', '--config', '../playwright.config.ts',
    '--project=chromium-mobile', '--project=chromium-mobile-performance', ...arguments_, '--list',
  ], {
    cwd: e2eDirectory,
    env: { ...process.env, DAOYUAN_E2E_SUITE: suite, DAOYUAN_E2E_OWN_SERVERS: 'true' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  listing.stdout.setEncoding('utf8').on('data', (chunk: string) => { output += chunk; });
  listing.stderr.setEncoding('utf8').on('data', (chunk: string) => { output += chunk; });
  return new Promise((resolveCount, reject) => {
    listing.once('error', reject);
    listing.once('close', () => {
      const total = /^Total: (\d+) tests? in /mu.exec(output);
      if (total) resolveCount(Number(total[1]));
      else reject(new Error(`Could not list the ${suite} Wiki suite:\n${output}`));
    });
  });
}

/**
 * The Wiki suites in which Playwright arguments select at least one test:
 * every suite without arguments, none when a filter matches nothing.
 */
export async function wikiSuitesSelecting(arguments_: readonly string[]): Promise<string[]> {
  const suites = Object.keys(wikiSuites);
  if (arguments_.length === 0) return suites;
  const counts = await Promise.all(suites.map((suite) => selectedTests(suite, arguments_)));
  return suites.filter((_, index) => counts[index]! > 0);
}
