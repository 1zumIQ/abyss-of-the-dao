import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import { runPromise } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, expect, it } from 'vitest';

import check from './check';

let root: string;
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'daoyuan-auth-')); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

const WRANGLER = 'apps/wiki/node_modules/.bin/wrangler';

/** Checks a repository whose provider tools are the given stand-in scripts; a tool left out is not installed. */
async function checkWith(tools: Readonly<{ gh?: string; wrangler?: string }>, environment: Readonly<Record<string, string>> = {}) {
  for (const [path, script] of [['bin/gh', tools.gh], [WRANGLER, tools.wrangler]] as const) {
    if (script === undefined) continue;
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), `#!/bin/sh\n${script}\n`);
    await chmod(join(root, path), 0o755);
  }
  const { context, steps } = await createTestCapabilityContext({}, {
    repositoryRoot: root,
    environment: { PATH: [join(root, 'bin'), '/bin'].join(delimiter), ...environment },
  });
  return { steps, result: await runPromise(check.run({}, context)) };
}

it('passes when every provider answers', async () => {
  const { result } = await checkWith({ gh: 'exit 0', wrangler: '[ "$*" = "whoami --json" ]' }, { SENTRY_AUTH_TOKEN: 'token' });
  expect(result).toEqual({ status: 'passed', data: { providers: { github: true, cloudflare: true, sentry: true } } });
});

it('blocks on a missing tool, a refused login and a missing token, without what the tools printed', async () => {
  const { result, steps } = await checkWith({ wrangler: 'echo "token sntrys_private"; echo "$HOME" >&2; exit 1' });
  expect(result).toMatchObject({
    status: 'blocked',
    data: {
      providers: { github: false, cloudflare: false, sentry: false },
      failures: {
        github: { reason: 'missing-executable' },
        cloudflare: { reason: 'exited', exitCode: 1 },
        sentry: { reason: 'not-configured' },
      },
    },
  });
  expect(steps.map(({ name, status }) => [name, status])).toEqual([['github', 'blocked'], ['cloudflare', 'blocked'], ['sentry', 'blocked']]);
  expect(JSON.stringify([result, steps])).not.toMatch(/sntrys_private|daoyuan-auth-/u);
});

it('fails when a tool ended without an answer', async () => {
  const { result } = await checkWith({ gh: 'exit 0', wrangler: 'kill -KILL $$' }, { SENTRY_AUTH_TOKEN: 'token' });
  expect(result).toMatchObject({ status: 'failed', data: { failures: { cloudflare: { reason: 'terminated', signal: 'SIGKILL' } } } });
});
