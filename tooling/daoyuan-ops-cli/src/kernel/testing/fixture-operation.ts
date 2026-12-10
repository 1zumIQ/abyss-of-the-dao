import { spawnSync } from 'node:child_process';
import { existsSync, unwatchFile, watchFile } from 'node:fs';

import { blocked } from '@daoyuan/cli/operation';
import { z } from 'zod';

import { defineOperation, defineOperationContract, inCli } from '../operation';

/** Operation behaviors the supervisor must contain, selected by `--mode`. */
export const fixtureContract = defineOperationContract({
  id: 'test.fixture',
  summary: 'Supervisor fixture',
  input: z.strictObject({
    mode: z.enum(['noisy', 'blocked', 'exit', 'hang', 'exit-code', 'composite', 'step-hang', 'step-release']),
    secretValue: z.string().optional(),
  }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 500,
});

export default defineOperation(fixtureContract, async (input, context) => {
  switch (input.mode) {
    case 'noisy':
      console.log('console noise Bearer secret-token-value');
      process.stdout.write('raw stdout noise\n');
      spawnSync('echo', ['inherited child noise'], { stdio: 'inherit' });
      return { status: 'passed', data: { workspace: context.workspaceRoot } };
    case 'blocked':
      throw blocked('Provider login is missing', { missing: ['CLOUDFLARE_API_TOKEN'] });
    case 'exit':
      process.exit(7);
    case 'hang':
      await new Promise(() => setInterval(() => undefined, 1_000));
      return { status: 'passed' };
    case 'exit-code':
      process.exitCode = 4;
      return { status: 'passed' };
    case 'composite':
      await context.steps.run('first', async () => undefined);
      await context.steps.run('second', async () => {
        throw new Error('second step broke');
      }, { debug: { operation: 'test.fixture', input: { mode: 'blocked' } } });
      return { status: 'passed' };
    case 'step-hang':
      await context.steps.run('first', async () => undefined);
      await context.steps.run('waiting', () => {
        context.log.info('Waiting for the next package Bearer secret-token-value');
        return new Promise(() => setInterval(() => undefined, 1_000));
      });
      return { status: 'passed' };
    case 'step-release':
      // Waits until the test creates the file DAOYUAN_FIXTURE_RELEASE names, then passes.
      await context.steps.run('waiting', () => new Promise<void>((resolvePromise) => {
        const release = context.environment.DAOYUAN_FIXTURE_RELEASE!;
        const released = () => {
          if (!existsSync(release)) return;
          unwatchFile(release, released);
          resolvePromise();
        };
        // A status watch, not a file-system event stream: macOS starts a stream
        // late and never reports a file created before it started.
        watchFile(release, { interval: 20 }, released);
        // The supervisor records the step as started before this runs, so the file may already exist.
        released();
      }));
      return { status: 'passed' };
  }
});
