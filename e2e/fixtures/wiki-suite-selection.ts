import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';

import { wikiSuites } from './wiki-suites';

const e2eDirectory = resolve(import.meta.dirname, '..');
const playwright = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
const execute = promisify(execFile);

/** Ask Playwright itself so line, grep and project filters keep their semantics. */
const selectedTests = Effect.fn('wiki.selectedTests')(function* (suite: string, arguments_: readonly string[]) {
  // Run the pinned CLI directly so interruption reaches the listing process.
  const { stdout } = yield* Effect.tryPromise({
    try: (signal) => execute(process.execPath, [
      playwright, 'test', '--config', '../playwright.config.ts',
      '--project=chromium-mobile', '--project=chromium-mobile-performance', ...arguments_,
      '--list', '--reporter=list', '--pass-with-no-tests',
    ], {
      cwd: e2eDirectory,
      env: { ...process.env, DAOYUAN_E2E_SUITE: suite, DAOYUAN_E2E_OWN_SERVERS: 'true' },
      signal,
    }),
    catch: (cause) => new Error(`Could not list the ${suite} Wiki suite`, { cause }),
  });
  const total = /^Total: (\d+) tests? in /mu.exec(stdout);
  if (!total) return yield* Effect.fail(new Error(`Missing test count for the ${suite} Wiki suite:\n${stdout}`));
  return Number(total[1]);
});

/**
 * The Wiki suites in which Playwright arguments select at least one test:
 * every suite without arguments, none when a filter matches nothing.
 */
export async function wikiSuitesSelecting(arguments_: readonly string[]): Promise<string[]> {
  const suites = Object.keys(wikiSuites);
  if (arguments_.length === 0) return suites;
  // Each listing loads a TypeScript compiler. Bound memory even as suites grow.
  const counts = await runPromise(Effect.forEach(suites, (suite) => selectedTests(suite, arguments_), { concurrency: 2 }));
  return suites.filter((_, index) => counts[index]! > 0);
}
