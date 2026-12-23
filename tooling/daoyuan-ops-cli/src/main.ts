import { fileURLToPath } from 'node:url';

import * as Effect from 'effect/Effect';

import { cliDefectStack, formatCliFailure } from '@daoyuan/cli/failure';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { runPromise } from '@daoyuan/effect-kit/run';

import { commands } from './domains';
import { emitEnvelope, type Envelope } from './kernel/envelope';
import { cli, exitStreamed, type StreamedRun } from './kernel/supervisor';

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/u, '');
const startedAt = new Date();

const outcome: Envelope | StreamedRun = await runPromise(failWithRecordedDefects(cli(process.argv.slice(2), {
  registry: commands,
  repositoryRoot,
  environment: process.env,
  stdin: process.stdin,
})).pipe(
  // The CLI itself failed (e.g. an unwritable run directory); still emit one envelope.
  Effect.catch((error) => Effect.sync((): Envelope => {
    const stack = cliDefectStack(error);
    if (stack !== null) process.stderr.write(`[error] ${stack}\n`);
    const reason = formatCliFailure(error, 'The daoyuan CLI failed');
    return {
      command: ['daoyuan', ...process.argv.slice(2).filter((token) => !token.startsWith('-'))].join(' '),
      status: 'failed',
      startedAt: startedAt.toISOString(),
      durationMs: Date.now() - startedAt.getTime(),
      steps: [{ name: 'start-run', status: 'failed', durationMs: 0, detail: reason }],
      failedStep: 'start-run',
      reason,
    };
  })),
));
// A streaming command wrote to the terminal itself; it ends without an envelope.
if ('streamed' in outcome) exitStreamed(outcome);
process.exit(emitEnvelope(outcome));
