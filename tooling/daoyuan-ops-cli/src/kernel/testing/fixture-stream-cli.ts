import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { emitEnvelope } from '../envelope';
import { command } from '../registry';
import { exitStreamed, runCli } from '../supervisor';
import { fixtureStreamContract } from './fixture-stream';

/**
 * A `daoyuan` process over the streaming fixture, so tests can read its
 * terminal output and signal its process group like a terminal does.
 */
const repositoryRoot = fileURLToPath(new URL('../../../../..', import.meta.url)).replace(/\/$/u, '');
const fixtureModule = fileURLToPath(new URL('./fixture-stream.ts', import.meta.url));
const outcome = await runCli(process.argv.slice(2), {
  registry: [command(['test', 'stream'], fixtureStreamContract)],
  repositoryRoot,
  environment: process.env,
  stdin: Readable.from([]),
  moduleOf: () => fixtureModule,
});
if ('streamed' in outcome) exitStreamed(outcome);
process.exit(emitEnvelope(outcome));
