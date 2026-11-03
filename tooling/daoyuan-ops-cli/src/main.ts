import { fileURLToPath } from 'node:url';

import { commands } from './commands';
import { emitEnvelope } from './envelope';
import { runCli } from './supervisor';

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url));

const envelope = await runCli(process.argv.slice(2), {
  registry: commands,
  repositoryRoot: repositoryRoot.replace(/\/$/u, ''),
  environment: process.env,
  stdin: process.stdin,
});
process.exitCode = emitEnvelope(envelope);
