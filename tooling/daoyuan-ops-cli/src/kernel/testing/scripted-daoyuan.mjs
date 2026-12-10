#!/usr/bin/env node
// A stand-in `daoyuan` for composite tests. SCRIPTED_DAOYUAN is a JSON list
// of { prefix, status, data?, reason?, artifactPath?, hang?, clobber? }: the first
// entry whose prefix starts the argv answers. Each call appends its argv to
// SCRIPTED_DAOYUAN_CALLS and writes a finished run under DAOYUAN_RUNS_DIR;
// `clobber` names a file the call overwrites with invalid JSON, as a broken
// concurrent writer would.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const line = args.join(' ');
appendFileSync(process.env.SCRIPTED_DAOYUAN_CALLS, `${line}\n`);
const answer = JSON.parse(process.env.SCRIPTED_DAOYUAN).find((entry) => line.startsWith(entry.prefix))
  ?? { status: 'failed', reason: `unscripted: ${line}` };
if (answer.hang) await new Promise(() => setInterval(() => undefined, 1_000));
if (answer.clobber) writeFileSync(answer.clobber, '{');
const runId = `run-${Math.random().toString(16).slice(2, 10)}`;
const directory = join(process.env.DAOYUAN_RUNS_DIR, runId);
mkdirSync(directory, { recursive: true });
const envelope = {
  command: `daoyuan ${args.filter((arg) => !arg.startsWith('-')).slice(0, 3).join(' ')}`,
  status: answer.status,
  runId,
  startedAt: new Date().toISOString(),
  durationMs: 5,
  steps: [],
  ...(answer.reason ? { reason: answer.reason, debugCommand: `daoyuan debug ${args[0]}` } : {}),
  outcomePath: join(directory, 'outcome.json'),
  ...(answer.artifactPath ? { artifactPath: answer.artifactPath } : {}),
  ...(answer.data === undefined ? {} : { data: answer.data }),
};
writeFileSync(join(directory, 'run.json'), JSON.stringify({ id: runId, command: line }));
writeFileSync(join(directory, 'outcome.json'), JSON.stringify({
  version: 1, runId, command: line, operation: args.join('.'), state: 'finished', pid: process.pid,
  startedAt: envelope.startedAt, updatedAt: envelope.startedAt, steps: [], envelope,
}));
process.stdout.write(`${JSON.stringify(envelope)}\n`);
process.exit(answer.status === 'passed' ? 0 : 1);
