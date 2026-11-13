import { z } from 'zod';

import { defineOperation, defineOperationContract, inCli } from '../operation';

/** Streaming-command behaviors the supervisor must pass through, selected by `--mode`. */
export const fixtureStreamContract = defineOperationContract({
  id: 'test.stream',
  summary: 'Streaming supervisor fixture',
  input: z.strictObject({
    mode: z.enum(['print', 'fail', 'wait']),
  }),
  mutating: false,
  runsIn: inCli(),
  execution: 'stream',
});

export default defineOperation(fixtureStreamContract, async (input) => {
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
  }
});
