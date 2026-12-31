import { spawnSync } from 'node:child_process';
import { existsSync, unwatchFile, watchFile } from 'node:fs';

import * as Effect from 'effect/Effect';

import { blocked } from '@daoyuan/cli/operation';
import * as z from 'zod';

import { defineOperation, defineOperationContract, inCli } from '../operation';
import { step } from '../step';

/** Operation behaviors the supervisor must contain, selected by `--mode`. */
export const fixtureContract = defineOperationContract({
  id: 'test.fixture',
  summary: 'Supervisor fixture',
  input: z.strictObject({
    mode: z.enum(['noisy', 'blocked', 'bug', 'exit', 'killed', 'hang', 'exit-code', 'composite', 'step-hang', 'step-release']),
    secretValue: z.string().optional(),
  }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 500,
});

/** A Promise that never settles and keeps the worker's event loop alive. */
function forever(): Promise<never> {
  return new Promise(() => setInterval(() => undefined, 1_000));
}

export default defineOperation(fixtureContract, Effect.fn('ops-cli.test.fixture')(function* (input, context) {
  switch (input.mode) {
    case 'noisy':
      console.log('console noise Bearer secret-token-value');
      process.stdout.write('raw stdout noise\n');
      spawnSync('echo', ['inherited child noise'], { stdio: 'inherit' });
      return { status: 'passed', data: { workspace: context.workspaceRoot, loaderTsconfig: context.environment.TSX_TSCONFIG_PATH ?? null } };
    case 'blocked':
      return yield* Effect.fail(blocked('Provider login is missing', { missing: ['CLOUDFLARE_API_TOKEN'] }));
    case 'bug':
      throw new TypeError('fixture bug');
    case 'killed':
      process.kill(process.pid, 'SIGKILL');
      return yield* Effect.promise(forever);
    case 'exit':
      return process.exit(7);
    case 'hang':
      return yield* Effect.promise(forever);
    case 'exit-code':
      process.exitCode = 4;
      return { status: 'passed' };
    case 'composite':
      yield* step(context, 'first', Effect.void);
      yield* step(context, 'second', Effect.fail(new Error('second step broke')), {
        debug: { operation: 'test.fixture', input: { mode: 'blocked' } },
      });
      return { status: 'passed' };
    case 'step-hang':
      yield* step(context, 'first', Effect.void);
      yield* step(context, 'waiting', Effect.suspend(() => {
        context.log.info('Waiting for the next package Bearer secret-token-value');
        return Effect.promise(forever);
      }));
      return { status: 'passed' };
    case 'step-release':
      // Waits until the test creates the file DAOYUAN_FIXTURE_RELEASE names, then passes.
      yield* step(context, 'waiting', Effect.promise(() => new Promise<void>((resolvePromise) => {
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
      })));
      return { status: 'passed' };
  }
}));
