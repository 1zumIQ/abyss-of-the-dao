import { fileURLToPath } from 'node:url';

import { formatCliFailure } from '@daoyuan/cli/failure';

import { commands } from './domains';
import { emitEnvelope, type Envelope } from './kernel/envelope';
import { exitStreamed, runCli, type StreamedRun } from './kernel/supervisor';

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/u, '');
const startedAt = new Date();

let outcome: Envelope | StreamedRun;
try {
  outcome = await runCli(process.argv.slice(2), {
    registry: commands,
    repositoryRoot,
    environment: process.env,
    stdin: process.stdin,
  });
} catch (error) {
  // The CLI itself failed (e.g. an unwritable run directory); still emit one envelope.
  const reason = formatCliFailure(error, 'The daoyuan CLI failed');
  outcome = {
    command: ['daoyuan', ...process.argv.slice(2).filter((token) => !token.startsWith('-'))].join(' '),
    status: 'failed',
    startedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    steps: [{ name: 'start-run', status: 'failed', durationMs: 0, detail: reason }],
    failedStep: 'start-run',
    reason,
  };
}
// A streaming command wrote to the terminal itself; it ends without an envelope.
if ('streamed' in outcome) exitStreamed(outcome);
process.exit(emitEnvelope(outcome));
