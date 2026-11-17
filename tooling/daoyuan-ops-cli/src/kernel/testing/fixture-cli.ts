import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { emitEnvelope } from '../envelope';
import { command } from '../registry';
import { runCli } from '../supervisor';
import { fixtureContract } from './fixture-operation';

/**
 * A `daoyuan` process over the supervisor fixture, so tests can signal a
 * real supervisor. The fixture's own deadline is lengthened to outlast the signal.
 */
const repositoryRoot = fileURLToPath(new URL('../../../../..', import.meta.url)).replace(/\/$/u, '');
const fixtureModule = fileURLToPath(new URL('./fixture-operation.ts', import.meta.url));
const outcome = await runCli(process.argv.slice(2), {
  registry: [command(['test', 'fixture'], { ...fixtureContract, execution: 'envelope', timeoutMs: 60_000 })],
  repositoryRoot,
  environment: process.env,
  stdin: Readable.from([]),
  moduleOf: () => fixtureModule,
});
if ('streamed' in outcome) throw new Error('unexpected streamed run');
process.exit(emitEnvelope(outcome));
