import { spawn } from 'node:child_process';

import type { OperationResult } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';

import * as z from 'zod';

import { defineOperation, defineOperationContract, inCli } from '../operation';
import { relayStopSignals } from '../stop-signals';

/**
 * Prints when SIGTERM stops it. It says it is waiting only after its handler is
 * installed, and keeps the handler, because a group SIGTERM arrives more than once.
 */
const RELAY_CHILD = "process.on('SIGTERM', () => { process.stdout.write('child stopping\\n'); process.exit(0); }); process.stdout.write('child waiting\\n'); setInterval(() => {}, 1_000);";

/** Streaming-command behaviors the supervisor must pass through, selected by `--mode`. */
export const fixtureStreamContract = defineOperationContract({
  id: 'test.stream',
  summary: 'Streaming supervisor fixture',
  input: z.strictObject({
    mode: z.enum(['print', 'fail', 'wait', 'relay']),
  }),
  mutating: false,
  runsIn: inCli(),
  execution: 'stream',
});

export default defineOperation(fixtureStreamContract, (input) => Effect.tryPromise({ try: async (): Promise<OperationResult> => {
  switch (input.mode) {
    case 'print':
      process.stdout.write('stream stdout line\n');
      process.stderr.write('stream stderr line\n');
      return { status: 'passed' };
    case 'fail':
      throw new Error('stream failed');
    case 'wait': {
      const interrupted = new Promise<void>((resolvePromise) => {
        process.once('SIGINT', () => resolvePromise());
      });
      process.stdout.write('waiting\n');
      await interrupted;
      process.stdout.write('stopping\n');
      return { status: 'passed' };
    }
    case 'relay': {
      // A long-running child, as `dev start` runs the launcher.
      const child = spawn(process.execPath, ['-e', RELAY_CHILD], { stdio: 'inherit' });
      const release = relayStopSignals(child);
      try {
        await new Promise<void>((resolvePromise) => child.once('exit', () => resolvePromise()));
      } finally {
        release();
      }
      return { status: 'passed' };
    }
  }
}, catch: (cause) => cause }));
